"""Train a churn model on the OpenML release of the MLC++ telecom dataset."""

import argparse
import json
import math
from pathlib import Path

import numpy as np
from scipy.io import arff
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.metrics import accuracy_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split


ROOT = Path(__file__).resolve().parent
SEED = 42
THRESHOLD = 0.5
FEATURES = (
    ("international_plan", "International plan", "plan"),
    ("voice_mail_plan", "Voicemail plan", "plan"),
    ("number_customer_service_calls", "Customer service calls", "count"),
    ("total_intl_calls", "International calls", "count"),
    ("total_day_charge", "Daytime call charges", "charge"),
    ("total_eve_charge", "Evening call charges", "charge"),
    ("total_night_charge", "Nighttime call charges", "charge"),
    ("total_intl_charge", "International call charges", "charge"),
)
DOMESTIC_CHARGES = ("total_day_charge", "total_eve_charge", "total_night_charge")
PLAN_OPTIONS = ("No", "Yes")


def read_profiles(source):
    raw, _ = arff.loadarff(source)
    missing = {"class", *(key for key, _, _ in FEATURES)}.difference(raw.dtype.names)
    if missing:
        raise ValueError(f"Missing columns: {', '.join(sorted(missing))}")
    columns = {}
    for key, _, kind in FEATURES:
        values = raw[key].astype(float)
        if not np.isfinite(values).all() or (values < 0).any():
            raise ValueError(f"{key} must contain finite, nonnegative numbers")
        if kind == "plan" and not np.isin(values, (0, 1)).all():
            raise ValueError(f"{key} must contain 0 or 1")
        if kind == "count" and not np.equal(values, np.floor(values)).all():
            raise ValueError(f"{key} must contain whole numbers")
        columns[key] = values
    target = raw["class"].astype(float)
    if set(target) != {0, 1}:
        raise ValueError("The class column must contain both 0 and 1")
    domestic_charge = sum(columns[key] for key in DOMESTIC_CHARGES)
    return np.column_stack([*columns.values(), domestic_charge]), target.astype(int)


def export_tree(tree):
    # Average each subtree's leaf outputs over its training samples.
    # The difference between a parent and child attributes the split's effect.
    values = tree.value[:, 0, 0].copy()
    nodes = [None] * tree.node_count
    for index in reversed(range(tree.node_count)):
        left = int(tree.children_left[index])
        right = int(tree.children_right[index])
        if left == -1:
            nodes[index] = {"value": float(values[index])}
            continue
        counts = tree.weighted_n_node_samples
        values[index] = (values[left] * counts[left] + values[right] * counts[right]) / counts[index]
        nodes[index] = {
            "value": float(values[index]),
            "feature": int(tree.feature[index]),
            "threshold": float(tree.threshold[index]),
            "left": left,
            "right": right,
        }
    return nodes


def train_model(source):
    profiles, target = read_profiles(source)
    train, test, train_labels, test_labels = train_test_split(
        profiles, target, test_size=0.2, stratify=target, random_state=SEED,
    )
    estimator = GradientBoostingClassifier(
        n_estimators=100, max_depth=4, min_samples_leaf=8, random_state=SEED,
    )
    estimator.fit(train, train_labels)
    probabilities = estimator.predict_proba(test)[:, 1]
    predictions = probabilities >= THRESHOLD
    features = []
    for index, (key, label, kind) in enumerate(FEATURES):
        feature = {"key": key, "label": label, "kind": kind}
        if kind == "plan":
            feature["options"] = list(PLAN_OPTIONS)
        else:
            feature["min"] = float(np.min(train[:, index]))
            feature["max"] = float(np.max(train[:, index]))
        features.append(feature)

    training_scores = estimator.predict_proba(train)[:, 1]
    sample_row = train[np.argmin(np.abs(training_scores - 0.85))]
    sample = {
        key: PLAN_OPTIONS[int(value)] if kind == "plan" else float(value)
        for (key, _, kind), value in zip(FEATURES, sample_row)
    }
    prior_stay, prior_churn = estimator.init_.class_prior_
    model = {
        "features": features,
        "domesticChargeInputs": list(DOMESTIC_CHARGES),
        "domesticChargeLabel": "Domestic call charges",
        "sample": sample,
        "intercept": math.log(prior_churn / prior_stay),
        "learningRate": estimator.learning_rate,
        "threshold": THRESHOLD,
        "lowRiskCutoff": 0.3,
        "counts": {"total": len(profiles), "train": len(train), "test": len(test)},
        "trainingChurnRate": float(np.mean(train_labels)),
        "metrics": {
            "auc": roc_auc_score(test_labels, probabilities),
            "accuracy": accuracy_score(test_labels, predictions),
            "precision": precision_score(test_labels, predictions, zero_division=0),
            "recall": recall_score(test_labels, predictions),
            "alwaysStayAccuracy": float(np.mean(test_labels == 0)),
        },
    }
    return model, [export_tree(estimator.tree_) for estimator in estimator.estimators_[:, 0]]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "mlc-churn.arff")
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "model-data.js")
    args = parser.parse_args()
    try:
        model, trees = train_model(args.data)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Training failed: {error}\n")
    model_json = json.dumps(model, indent=2, allow_nan=False)
    tree_json = ",\n".join("  " + json.dumps(tree, separators=(",", ":"), allow_nan=False) for tree in trees)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        f"globalThis.churnModel = {model_json};\n"
        f"globalThis.churnModel.trees = [\n{tree_json}\n];\n",
        encoding="utf-8",
    )
    print(json.dumps({"counts": model["counts"], "metrics": model["metrics"]}, indent=2))


if __name__ == "__main__":
    main()
