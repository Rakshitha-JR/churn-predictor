import csv
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from backend.domain import FEATURE_SETS
from backend.generate_demo_data import COLUMNS, DEFAULT_SNAPSHOT, write_csv
from backend.model import ClassWeightedPipeline, IntArray, fit_values, score_portfolio, stratified_holdout, train_model
from backend.playbook import playbook_stats, segment_memberships
from backend.uploads import csv_input


def test_generator_is_reproducible_and_supports_import(demo_csv: Path, tmp_path: Path) -> None:
    duplicate = tmp_path / "repeat.csv"
    churned = write_csv(duplicate, 600, 42, DEFAULT_SNAPSHOT)
    assert duplicate.read_bytes() == demo_csv.read_bytes()
    with demo_csv.open(encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        assert reader.fieldnames == list(COLUMNS)
        rows = list(reader)
    assert len(rows) == len({row["customer_id"] for row in rows}) == 600
    assert sum(int(row["churned"]) for row in rows) == churned
    assert all(row["signup_date"] < DEFAULT_SNAPSHOT.isoformat() for row in rows)
    assert {row["plan"] for row in rows} == {"Basic", "Pro", "Enterprise"}

    uploaded = csv_input(demo_csv.read_bytes())
    assert uploaded.kind == "engagement"
    assert uploaded.issues == []
    assert uploaded.trainable
    data = uploaded.records
    assert data.loc[data["logins_last_30d"] <= 3, "outcome"].mean() > data.loc[data["logins_last_30d"] >= 10, "outcome"].mean()
    assert data.loc[data["late_payments"] >= 1, "outcome"].mean() > data.loc[data["late_payments"] == 0, "outcome"].mean()


def test_training_keeps_holdout_separate_and_weights_each_fit(
    engagement_records: pd.DataFrame, monkeypatch: pytest.MonkeyPatch,
) -> None:
    body = engagement_records.assign(churned=engagement_records["outcome"], post_churn_value=engagement_records["outcome"])
    train_x, train_y, test_x, test_y = stratified_holdout(body, "engagement")
    assert train_x.index.intersection(test_x.index).empty
    assert list(train_x.columns) == list(test_x.columns) == list(FEATURE_SETS["engagement"])
    assert test_y.mean() == pytest.approx(train_y.mean(), abs=.02)
    fit = ClassWeightedPipeline.fit
    fit_sizes: list[int] = []

    def checked_fit(pipeline: ClassWeightedPipeline, X: pd.DataFrame, y: IntArray | None = None,
                    **params: object) -> ClassWeightedPipeline:
        assert y is not None
        assert list(X.columns) == list(FEATURE_SETS["engagement"])
        assert X.index.intersection(test_x.index).empty
        fit_sizes.append(len(y))
        result = fit(pipeline, X, y, **params)
        assert result.positive_weight_ratio_ == pytest.approx(np.sqrt(np.count_nonzero(y == 0) / np.count_nonzero(y == 1)))
        assert result.positive_weight_ratio_ > 1
        assert result.named_steps["encode"].fill_values_ == fit_values(X, "engagement")
        return result

    monkeypatch.setattr(ClassWeightedPipeline, "fit", checked_fit)
    model = train_model(body, "portfolio", "engagement")
    assert model.cv_folds is not None
    assert fit_sizes.count(len(train_y)) == 2
    assert len(fit_sizes) == 2 * (model.cv_folds + 1)
    assert model.training_count + model.test_count == 600
    assert model.comparison is not None and model.pipeline is not None
    assert {entry["algorithm"] for entry in model.comparison} == {"logistic_regression", "gradient_boosting"}
    assert model.algorithm == max(model.comparison, key=lambda entry: entry["cv_auc"])["algorithm"]
    for result in model.comparison:
        assert sum(map(sum, result["metrics"]["confusion_matrix"])) == model.test_count
        assert 0 <= result["metrics"]["auc"] <= 1

    scored = score_portfolio(body, model)
    assert len(scored) == 600
    assert scored["probability"].between(0, 1).all()
    assert scored["probability"].is_monotonic_decreasing
    assert scored["revenue"].eq(scored["monthly_fee"] * scored["probability"]).all()
    projected = model.pipeline.predict_proba(body)[:, 1]
    np.testing.assert_allclose(scored["probability"].to_numpy(), sorted(projected, reverse=True))
    raw = model.pipeline[-1].predict_proba(model.pipeline[:-1].transform(body))[:, 1]
    assert (projected < raw).all()
    np.testing.assert_allclose(projected, model.pipeline.predict_proba(body.assign(churned=0, post_churn_value=1))[:, 1])


def test_playbook_assigns_one_segment_per_at_risk_customer() -> None:
    frame = pd.DataFrame({
        "risk": ["high", "moderate", "low", "high"],
        "contract_type": ["monthly", "annual", "monthly", None],
        "logins_last_30d": [3, 10, 1, None],
        "support_tickets_last_90d": [4, 3, 3, None],
        "revenue": [150.0, 80.0, 5.0, 20.0],
    })
    assert segment_memberships(frame).dropna().tolist() == ["monthly-low-logins", "support-demand", "general-outreach"]
    report = playbook_stats(frame)
    assert report["count"] == 3
    assert report["revenue_at_risk"] == 250.0
