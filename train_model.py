"""Train a prepaid SIM inactivity model on the South Asian telecom case study."""

import argparse
import csv
import json
import math
from itertools import islice
from pathlib import Path

import numpy as np
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.metrics import accuracy_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split


ROOT = Path(__file__).resolve().parent
SEED = 42
THRESHOLD = 0.5
SAMPLE_SIZE = 6500
PROFILE_MONTHS = (6, 7, 8)
TARGET_MONTH = 9
TREND_OPTIONS = ("Down ≥50%", "Down <50%", "Same or higher")
VOICE_COLUMNS = ("total_ic_mou", "total_og_mou")
DATA_COLUMNS = ("vol_2g_mb", "vol_3g_mb")
SOURCE_COLUMNS = (
    "aon",
    "loc_og_t2c_mou_8",
    *(f"total_rech_amt_{month}" for month in PROFILE_MONTHS),
    *(f"{column}_{month}" for column in VOICE_COLUMNS + DATA_COLUMNS
      for month in (*PROFILE_MONTHS, TARGET_MONTH)),
)
FEATURES = (
    ("tenure_months", "Time on this SIM", "months", ()),
    ("recharge_amount", "Recharge spend", "charge", ()),
    ("recharge_trend", "Recharge trend", "choice", ("No recharges", *TREND_OPTIONS)),
    ("voice_trend", "Voice call trend", "choice", ("No voice calls", *TREND_OPTIONS)),
    ("data_trend", "Mobile data trend", "choice", ("No data use", *TREND_OPTIONS)),
    ("support_call", "Called customer care", "choice", ("No", "Yes")),
)
SAMPLE_PROFILE = {
    "tenure_months": 18,
    "recharge_amount": 199,
    "recharge_trend": "Down ≥50%",
    "voice_trend": "Down ≥50%",
    "data_trend": "No data use",
    "support_call": "Yes",
}


def trend(previous, earlier, current):
    usual = (previous + earlier) / 2
    if current == 0:
        return 0
    if current <= usual / 2:
        return 1
    if current < usual:
        return 2
    return 3


def read_profiles(source, limit=SAMPLE_SIZE):
    profiles = []
    outcomes = []
    with source.open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        missing = set(SOURCE_COLUMNS).difference(reader.fieldnames or [])
        if missing:
            raise ValueError(f"Missing columns: {', '.join(sorted(missing))}")
        for line_number, row in enumerate(islice(reader, limit), start=2):
            try:
                metrics = {key: float(row[key].strip() or "0") for key in SOURCE_COLUMNS}
                if any(not math.isfinite(value) or value < 0 for value in metrics.values()):
                    raise ValueError("Expected finite, nonnegative activity values")
            except (AttributeError, ValueError) as error:
                raise ValueError(f"Invalid data on line {line_number}") from error
            recharge = [metrics[f"total_rech_amt_{month}"] for month in PROFILE_MONTHS]
            voice = [sum(metrics[f"{key}_{month}"] for key in VOICE_COLUMNS) for month in PROFILE_MONTHS]
            data = [sum(metrics[f"{key}_{month}"] for key in DATA_COLUMNS) for month in PROFILE_MONTHS]
            profiles.append([
                math.floor(metrics["aon"] / 30),
                recharge[-1],
                trend(*recharge),
                trend(*voice),
                trend(*data),
                int(metrics["loc_og_t2c_mou_8"] > 0),
            ])
            outcomes.append(int(all(
                metrics[f"{key}_{TARGET_MONTH}"] == 0 for key in VOICE_COLUMNS + DATA_COLUMNS
            )))
    if len(profiles) != limit or len(set(outcomes)) != 2:
        raise ValueError(f"Expected {limit:,} complete profiles with both outcomes")
    return np.asarray(profiles), np.asarray(outcomes)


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
    for index, (key, label, kind, options) in enumerate(FEATURES):
        feature = {"key": key, "label": label, "kind": kind}
        if options:
            feature["options"] = list(options)
        else:
            feature["min"] = float(np.min(train[:, index]))
            feature["max"] = float(np.max(train[:, index]))
        features.append(feature)

    prior_stay, prior_churn = estimator.init_.class_prior_
    model = {
        "features": features,
        "sample": SAMPLE_PROFILE,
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
    parser.add_argument("--data", type=Path, default=ROOT / "south-asia-telecom.csv")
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
