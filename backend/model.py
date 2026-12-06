"""Cross-validated churn training, holdout evaluation, and local explanations."""

from collections.abc import Callable
from dataclasses import dataclass, replace
from threading import Lock
from typing import NotRequired, Self, TypedDict
from uuid import uuid4

import numpy as np
import pandas as pd
from numpy.typing import NDArray
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score, roc_curve
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier
from threadpoolctl import threadpool_limits

from .domain import DEFAULT_RISK_THRESHOLDS, DEMO_SIZE, FEATURE_SETS, MIN_OUTCOMES, CustomerAccount, ProfileKind, RiskThresholds, sample_records

EVALUATION_THRESHOLD = .15
RISK_NAMES = {"low": "Low risk", "moderate": "Medium risk", "high": "High risk"}
DRIVER_LIMIT = 3
MIN_IMPACT = 1e-9
ALGORITHM_NAMES = {"decision_tree": "Decision tree", "logistic_regression": "Logistic Regression",
                   "gradient_boosting": "Gradient Boosting"}
TRAINING_LOCK = Lock()
IMPORTANCE_REPEATS = 5
IMPORTANCE_SAMPLE_LIMIT = 2000
ACTIONS = {
    "days_since_activity": "Send a reactivation check-in and ask what is keeping them from returning.",
    "usage_trend": "Review their usage and offer a walkthrough focused on their main workflow.",
    "support_tickets": "Review their recent tickets, resolve open issues, and follow up with an update.",
    "payment_status": "Check for billing issues and share a secure way to update the payment method.",
    "monthly_fee": "Ask whether the current plan fits their needs and review available tiers together.",
    "tenure_months": "Check whether the subscription still meets their goals and offer a guided review.",
    "logins_last_30d": "Review recent engagement and offer a walkthrough of their main workflow.",
    "support_tickets_last_90d": "Review their recent tickets and follow up on unresolved requests.",
    "avg_session_minutes": "Ask where customers get stuck and offer help with their usual workflow.",
    "late_payments": "Check for billing issues and share a secure way to update payment details.",
    "discount_active": "Confirm the renewal price and review any discounts that fit their plan.",
    "nps_score": "Follow up on the survey response and ask what would improve their experience.",
    "contract_type": "Check in before renewal and review contract options that fit their needs.",
}
MONITOR = "Keep regular check-ins and monitor changes in usage or billing."
CHECK_IN = "Review their account history and contact them to understand what they need."
DEFAULT_VALUES = {"tenure_months": 36.0, "monthly_fee": 599.0, "days_since_activity": 6.0,
                  "logins_last_30d": 12.0, "avg_session_minutes": 10.0, "nps_score": 6.0}

FloatArray = NDArray[np.float64]
IntArray = NDArray[np.int_]
FeatureValue = str | int | float


class Evaluation(TypedDict):
    accuracy: float
    auc: float
    precision: float
    recall: float
    baseline_accuracy: float
    f1: NotRequired[float]
    confusion_matrix: NotRequired[list[list[int]]]
    roc_curve: NotRequired[list[list[float]]]


class Comparison(TypedDict):
    algorithm: str
    cv_auc: float
    cv_auc_std: float
    metrics: Evaluation


class Factor(TypedDict):
    key: str
    label: str
    value: FeatureValue
    impact: float
    estimated: bool


def default_values(kind: ProfileKind) -> dict[str, FeatureValue]:
    return {key: choices[0] if choices else DEFAULT_VALUES.get(key, 0.0)
            for key, (_, choices) in FEATURE_SETS[kind].items()}


def fit_values(frame: pd.DataFrame, kind: ProfileKind) -> dict[str, FeatureValue]:
    values = default_values(kind)
    for key, (_, choices) in FEATURE_SETS[kind].items():
        observed = frame[key].dropna()
        if not observed.empty:
            values[key] = observed.mode().iloc[0] if choices else float(observed.median())
    return values


def features(frame: pd.DataFrame, kind: ProfileKind, values: dict[str, FeatureValue]) -> FloatArray:
    columns = []
    for key, (_, choices) in FEATURE_SETS[kind].items():
        if choices:
            encoded = {choice: index for index, choice in enumerate(choices)}
            columns.append(frame[key].map(encoded).fillna(encoded[str(values[key])]))
        else:
            columns.append(frame[key].astype(float).fillna(values[key]))
    return np.column_stack(columns)


class FrameEncoder(TransformerMixin, BaseEstimator):
    def __init__(self, kind: ProfileKind) -> None:
        self.kind = kind

    def fit(self, frame: pd.DataFrame, y: IntArray | None = None) -> Self:
        self.fill_values_ = fit_values(frame, self.kind)
        return self

    def transform(self, frame: pd.DataFrame) -> FloatArray:
        encoded = features(frame, self.kind, self.fill_values_)
        return np.column_stack([
            encoded[:, index, None] == np.arange(len(choices)) if choices else encoded[:, index]
            for index, (_, choices) in enumerate(FEATURE_SETS[self.kind].values())
        ])


def correct_weighted_probability(probability: FloatArray, weight_ratio: float) -> FloatArray:
    """Remove the class-prior shift induced by weighting during fitting."""
    if weight_ratio == 1.0:
        return probability
    return probability / (probability + (1.0 - probability) * weight_ratio)


class ClassWeightedPipeline(Pipeline):
    def fit(self, X: pd.DataFrame, y: IntArray | None = None, **params: object) -> Self:
        if y is None or not np.any(y == 0) or not np.any(y == 1):
            raise ValueError("Weighted training needs both churn outcomes.")
        # Every fit, including each CV fold, derives its own class weights.
        self.positive_weight_ratio_ = float(np.sqrt(np.count_nonzero(y == 0) / np.count_nonzero(y == 1)))
        weights = np.where(y == 1, self.positive_weight_ratio_, 1.0)
        return super().fit(X, y, **params, classifier__sample_weight=weights / weights.mean())

    def predict_proba(self, X: pd.DataFrame, **params: object) -> FloatArray:
        positive = correct_weighted_probability(super().predict_proba(X, **params)[:, 1], self.positive_weight_ratio_)
        return np.column_stack((1.0 - positive, positive))


@dataclass
class Model:
    source: str
    version: str
    estimator: DecisionTreeClassifier | None
    probabilities: FloatArray | None
    contributions: FloatArray | None
    lower: FloatArray
    upper: FloatArray
    metrics: Evaluation
    training_count: int
    test_count: int
    training_churn_rate: float
    kind: ProfileKind = "activity"
    imputation: dict[str, FeatureValue] | None = None
    pipeline: Pipeline | None = None
    algorithm: str = "decision_tree"
    comparison: list[Comparison] | None = None
    cv_folds: int | None = None
    risk_thresholds: RiskThresholds = DEFAULT_RISK_THRESHOLDS
    feature_importance: dict[str, object] | None = None

    def fill_values(self) -> dict[str, FeatureValue]:
        return self.imputation if self.imputation is not None else default_values(self.kind)

    @property
    def explanation_method(self) -> str:
        if self.pipeline is None:
            return "tree_path"
        return "coefficients" if self.algorithm == "logistic_regression" else "feature_replacement"

    def details(self) -> dict[str, object]:
        return {"source": self.source, "version": self.version, "metrics": self.metrics,
                "training_count": self.training_count, "test_count": self.test_count,
                "training_churn_rate": self.training_churn_rate, "threshold": EVALUATION_THRESHOLD,
                "low_cutoff": self.risk_thresholds.low, "risk_thresholds": self.risk_thresholds.model_dump(),
                "kind": self.kind, "algorithm": self.algorithm,
                "comparison": self.comparison, "cv_folds": self.cv_folds, "explanation_method": self.explanation_method,
                "feature_importance": self.feature_importance}


def holdout_metrics(labels: IntArray, scores: FloatArray) -> Evaluation:
    predicted = scores >= EVALUATION_THRESHOLD
    fpr, tpr, _ = roc_curve(labels, scores)
    points = np.column_stack((fpr, tpr))
    if len(points) > 500:
        points = points[np.linspace(0, len(points) - 1, 500, dtype=int)]
    return {
        "accuracy": accuracy_score(labels, predicted),
        "auc": roc_auc_score(labels, scores),
        "precision": precision_score(labels, predicted, zero_division=0),
        "recall": recall_score(labels, predicted, zero_division=0),
        "f1": f1_score(labels, predicted, zero_division=0),
        "baseline_accuracy": float(1 - labels.mean()),
        "confusion_matrix": confusion_matrix(labels, predicted, labels=[0, 1]).tolist(),
        "roc_curve": points.tolist(),
    }


def stratified_holdout(records: pd.DataFrame, kind: ProfileKind) -> tuple[pd.DataFrame, IntArray, pd.DataFrame, IntArray]:
    labeled = records.dropna(subset=["outcome"])
    labels = labeled["outcome"].to_numpy(dtype=int)
    random = np.random.default_rng(42)
    train_rows, test_rows = [], []
    for label in (0, 1):
        group = random.permutation(np.flatnonzero(labels == label))
        if len(group) < MIN_OUTCOMES:
            raise ValueError(f"Provide at least {MIN_OUTCOMES} valid Yes and {MIN_OUTCOMES} valid No outcomes for cross-validation and testing.")
        test_size = max(1, round(len(group) * .2))
        test_rows.extend(group[:test_size])
        train_rows.extend(group[test_size:])

    inputs = labeled.loc[:, list(FEATURE_SETS[kind])]
    return inputs.iloc[train_rows], labels[train_rows], inputs.iloc[test_rows], labels[test_rows]


def importance_report(kind: ProfileKind, method: str, rows: int, values: FloatArray,
                      deviations: FloatArray | None = None) -> dict[str, object]:
    fields = FEATURE_SETS[kind]
    entries = [{"key": key, "label": label, "value": float(values[index]),
                "std": float(deviations[index]) if deviations is not None else None}
               for index, (key, (label, _)) in enumerate(fields.items())]
    return {"method": method, "rows": rows, "features": sorted(entries, key=lambda entry: entry["value"], reverse=True)}


def heldout_importance(pipeline: Pipeline, kind: ProfileKind, test_x: pd.DataFrame, test_y: IntArray) -> dict[str, object]:
    # Shuffling an original column keeps the encoded levels of a categorical feature together.
    original_fields = test_x[list(FEATURE_SETS[kind])]
    result = permutation_importance(pipeline, original_fields, test_y, scoring="roc_auc",
                                    n_repeats=IMPORTANCE_REPEATS, random_state=42)
    return importance_report(kind, "heldout_permutation", len(test_y), result.importances_mean, result.importances_std)


def train_model(records: pd.DataFrame, source: str, kind: ProfileKind = "activity") -> Model:
    train_x, train_y, test_x, test_y = stratified_holdout(records, kind)
    folds = min(5, int(np.bincount(train_y).min()))
    cv = StratifiedKFold(n_splits=folds, shuffle=True, random_state=42)
    pipelines = {
        "logistic_regression": ClassWeightedPipeline([
            ("encode", FrameEncoder(kind)),
            ("scale", StandardScaler()),
            ("classifier", LogisticRegression(max_iter=1000)),
        ]),
        "gradient_boosting": ClassWeightedPipeline([
            ("encode", FrameEncoder(kind)),
            ("classifier", GradientBoostingClassifier(
                n_estimators=80, learning_rate=.07, max_depth=2, min_samples_leaf=2, random_state=42)),
        ]),
    }
    with TRAINING_LOCK, threadpool_limits(limits=1, user_api="blas"):
        validation = {key: cross_val_score(pipeline, train_x, train_y, cv=cv, scoring="roc_auc", error_score="raise")
                      for key, pipeline in pipelines.items()}
        selected = max(pipelines, key=lambda key: validation[key].mean())
        comparison: list[Comparison] = []
        for key, pipeline in pipelines.items():
            pipeline.fit(train_x, train_y)
            metrics = holdout_metrics(test_y, pipeline.predict_proba(test_x)[:, 1])
            comparison.append({"algorithm": key, "cv_auc": float(validation[key].mean()),
                               "cv_auc_std": float(validation[key].std()), "metrics": metrics})
        importance = heldout_importance(pipelines[selected], kind, test_x, test_y)
    winner = pipelines[selected]
    imputation = winner[0].fill_values_
    observed = features(train_x, kind, imputation)
    return Model(source=source, version=uuid4().hex, estimator=None, probabilities=None, contributions=None,
                 lower=observed.min(axis=0), upper=observed.max(axis=0),
                 metrics=next(entry["metrics"] for entry in comparison if entry["algorithm"] == selected),
                 training_count=len(train_x), test_count=len(test_x), training_churn_rate=float(train_y.mean()),
                 kind=kind, imputation=imputation, pipeline=winner, algorithm=selected, comparison=comparison, cv_folds=folds,
                 feature_importance=importance)


def score_inputs(records: pd.DataFrame, model: Model) -> tuple[FloatArray, FloatArray]:
    if model.pipeline is None:
        # Workspaces saved with the previous decision tree can still be opened and scored.
        assert model.estimator is not None and model.probabilities is not None and model.contributions is not None
        leaves = model.estimator.apply(features(records, model.kind, model.fill_values()))
        return model.probabilities[leaves], model.contributions[leaves]

    # Compare each input with its typical training value while holding the other inputs fixed.
    columns = FEATURE_SETS[model.kind]
    preprocessing, estimator = model.pipeline[:-1], model.pipeline[-1]
    encoded = preprocessing.transform(records)
    baseline = preprocessing.transform(pd.DataFrame([model.fill_values()]))[0]
    weight_ratio = model.pipeline.positive_weight_ratio_ if isinstance(model.pipeline, ClassWeightedPipeline) else 1.0
    probabilities = correct_weighted_probability(estimator.predict_proba(encoded)[:, 1], weight_ratio)
    impacts = np.empty((len(records), len(columns)))
    coefficients = estimator.coef_[0] if model.algorithm == "logistic_regression" else None
    log_odds = estimator.decision_function(encoded) - np.log(weight_ratio) if coefficients is not None else None
    adjusted = encoded.copy() if coefficients is None else None
    start = 0
    for index, (_, choices) in enumerate(columns.values()):
        end = start + max(1, len(choices))
        group = slice(start, end)
        if coefficients is not None:
            driver = ((encoded[:, group] - baseline[group]) * coefficients[group]).sum(axis=1)
            # Subtract the feature's coefficient contribution and convert the remaining log-odds back to probability.
            without_driver = np.exp(-np.logaddexp(0, driver - log_odds))
        else:
            adjusted[:, group] = baseline[group]
            without_driver = correct_weighted_probability(estimator.predict_proba(adjusted)[:, 1], weight_ratio)
            adjusted[:, group] = encoded[:, group]
        impacts[:, index] = probabilities - without_driver
        start = end
    return probabilities, impacts


def restore_feature_importance(model: Model, customers: pd.DataFrame) -> Model:
    if model.feature_importance is not None:
        return model
    if model.pipeline is not None:
        cohort = None
        if model.source == "demo":
            size = DEMO_SIZE if model.kind == "activity" else 5000
            cohort = sample_records(model.kind, size, 631, labeled=True)
        elif model.source == "practice":
            cohort = sample_records(model.kind, 240, 29, labeled=True)
        elif model.source == "portfolio" and "source_row" in customers and customers["source_row"].notna().all():
            cohort = customers.sort_values("source_row")
        if cohort is not None:
            try:
                train_x, _, test_x, test_y = stratified_holdout(cohort, model.kind)
            except ValueError:
                pass  # Older cohorts may have been admitted with fewer labeled outcomes.
            else:
                if len(train_x) == model.training_count and len(test_x) == model.test_count:
                    with TRAINING_LOCK, threadpool_limits(limits=1, user_api="blas"):
                        scores = model.pipeline.predict_proba(test_x)[:, 1]
                        if np.isclose(roc_auc_score(test_y, scores), model.metrics["auc"], rtol=0, atol=1e-10):
                            return replace(model, feature_importance=heldout_importance(model.pipeline, model.kind, test_x, test_y))

    # Some earlier saved models have no recoverable test rows. Summarize their prediction effects on the current portfolio.
    sample = customers.sample(n=min(len(customers), IMPORTANCE_SAMPLE_LIMIT), random_state=42)
    _, impacts = score_inputs(sample, model)
    report = importance_report(model.kind, "portfolio_effect", len(sample), np.abs(impacts).mean(axis=0))
    return replace(model, feature_importance=report)


def risk_band(probability: float, thresholds: RiskThresholds) -> str:
    return "high" if probability >= thresholds.high else "moderate" if probability >= thresholds.low else "low"


def risk_factor_summary(label: str, key: str, value: FeatureValue) -> str:
    if key == "monthly_fee":
        value = f"₹{float(value):,.2f}"
    elif isinstance(value, (int, float, np.number)):
        value = number_text(float(value))
    return f"{label} · {value}"


def number_text(value: float) -> str:
    return f"{value:,.2f}".rstrip("0").rstrip(".")


def quantity(value: float, item: str) -> str:
    return f"{number_text(value)} {item}{'' if value == 1 else 's'}"


DRIVER_PHRASES: dict[str, Callable[[FeatureValue], str]] = {
    "days_since_activity": lambda value: f"{quantity(float(value), 'day')} since the customer last used the service",
    "usage_trend": lambda value: {
        "Same or increased": "usage that stayed the same or increased",
        "Down by less than half": "usage that fell by less than half",
        "Down by half or more": "usage that fell by half or more",
        "Stopped using": "the customer no longer using the service",
    }[str(value)],
    "support_tickets": lambda value: f"{quantity(float(value), 'recent support request')}",
    "payment_status": lambda value: f"a payment status of {str(value).lower()}",
    "monthly_fee": lambda value: f"a monthly bill of ₹{float(value):,.2f}",
    "tenure_months": lambda value: f"{quantity(float(value), 'month')} as a customer",
    "logins_last_30d": lambda value: f"{quantity(float(value), 'login')} in the last 30 days",
    "support_tickets_last_90d": lambda value: f"{quantity(float(value), 'support ticket')} in the last 90 days",
    "avg_session_minutes": lambda value: f"sessions averaging {quantity(float(value), 'minute')}",
    "late_payments": lambda value: f"{quantity(float(value), 'late payment')}",
    "discount_active": lambda value: "an active discount" if value == "True" else "no active discount",
    "nps_score": lambda value: f"a survey response of {number_text(float(value))} out of 10",
    "contract_type": lambda value: f"{'an' if value == 'annual' else 'a'} {value} contract",
}


def explain_risk(risk: str, factors: list[Factor]) -> str:
    rating = f"The model rates this customer as {RISK_NAMES[risk].lower()}."
    if not factors:
        return f"{rating} No individual input materially raised the score compared with its typical value."
    phrases = []
    for factor in factors:
        phrase = DRIVER_PHRASES[factor["key"]](factor["value"])
        phrases.append(f"{phrase} (estimated)" if factor["estimated"] else phrase)
    if len(phrases) == 1:
        return f"{rating} The strongest factor raising the score is {phrases[0]}."
    joined = " and ".join(phrases) if len(phrases) == 2 else f"{', '.join(phrases[:-1])}, and {phrases[-1]}"
    return f"{rating} The strongest factors raising the score are {joined}."


def score_customer(profile: CustomerAccount, model: Model) -> dict[str, object]:
    values = profile.model_dump()
    imputation = model.fill_values()
    probabilities, impacts = score_inputs(pd.DataFrame([values]), model)
    probability = float(probabilities[0])
    risk = risk_band(probability, model.risk_thresholds)
    factors: list[Factor] = []
    outside_range = []
    estimated_inputs = []
    for index, (key, (label, options)) in enumerate(FEATURE_SETS[model.kind].items()):
        impact = float(impacts[0, index])
        estimated = values[key] is None
        if estimated:
            estimated_inputs.append(label)
        if abs(impact) > MIN_IMPACT:
            factors.append({"key": key, "label": label, "impact": impact,
                            "value": imputation[key] if estimated else values[key], "estimated": estimated})
        if not estimated and not options and not model.lower[index] <= values[key] <= model.upper[index]:
            outside_range.append(label)
    factors.sort(key=lambda factor: abs(factor["impact"]), reverse=True)
    top = [factor for factor in factors if factor["impact"] > 0][:DRIVER_LIMIT]
    main = top[0]["key"] if top else None
    return {
        "probability": probability, "risk": risk, "factors": factors, "outside_range": outside_range,
        "revenue": profile.monthly_fee * probability, "action": MONITOR if risk == "low" else ACTIONS.get(main, CHECK_IN),
        "model_version": model.version, "estimated_inputs": estimated_inputs,
        "top_drivers": top, "explanation": explain_risk(risk, top), "explanation_method": model.explanation_method,
    }


def score_portfolio(records: pd.DataFrame, model: Model) -> pd.DataFrame:
    fields = FEATURE_SETS[model.kind]
    keys = list(fields)
    imputation = model.fill_values()
    probabilities, impacts = score_inputs(records, model)
    risks = [risk_band(score, model.risk_thresholds) for score in probabilities]
    results = records.copy()
    results["probability"] = probabilities
    results["risk"] = risks
    results["revenue"] = results["monthly_fee"] * probabilities
    ranked = np.argsort(-impacts, axis=1, kind="stable")[:, :DRIVER_LIMIT]
    main_drivers, driver_lists, actions = [], [], []
    for ranking, row_impacts, risk, profile in zip(ranked, impacts, risks, records[keys].itertuples(index=False, name=None)):
        descriptions = []
        for index in ranking:
            if row_impacts[index] <= MIN_IMPACT:
                break
            key = keys[index]
            estimated = pd.isna(profile[index])
            value = imputation[key] if estimated else profile[index]
            descriptions.append(risk_factor_summary(fields[key][0], key, value) + (" (estimated)" if estimated else ""))
        main = keys[ranking[0]] if descriptions else None
        main_drivers.append(descriptions[0] if descriptions else "")
        driver_lists.append(tuple(descriptions))
        actions.append(MONITOR if risk == "low" else ACTIONS.get(main, CHECK_IN))
    results["driver"] = main_drivers
    results["drivers"] = driver_lists
    results["action"] = actions
    return results.sort_values(["probability", "customer_id"], ascending=[False, True]).reset_index(drop=True)
