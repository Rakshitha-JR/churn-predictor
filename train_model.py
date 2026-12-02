"""Train and export the logistic regression used by the browser app."""

import argparse
import csv
import json
import math
import random
from collections import Counter
from itertools import groupby
from operator import mul
from pathlib import Path
from statistics import fmean, pstdev


ROOT = Path(__file__).resolve().parent
THRESHOLD = 0.5
FEATURES = (
    ("tenure", "Tenure", ()),
    ("MonthlyCharges", "Monthly charges", ()),
    ("Contract", "Contract type", ("Month-to-month", "One year", "Two year")),
    (
        "PaymentMethod",
        "Payment method",
        ("Electronic check", "Mailed check", "Bank transfer (automatic)", "Credit card (automatic)"),
    ),
    ("InternetService", "Internet service", ("DSL", "Fiber optic", "No")),
    ("TechSupport", "Tech support", ("No", "Yes", "No internet service")),
    ("OnlineSecurity", "Online security", ("No", "Yes", "No internet service")),
    ("PaperlessBilling", "Paperless billing", ("No", "Yes")),
)


def read_profiles(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        reader = csv.DictReader(source)
        required = {"Churn", *(key for key, _, _ in FEATURES)}
        missing = required.difference(reader.fieldnames or [])
        if missing:
            raise ValueError(f"Missing columns: {', '.join(sorted(missing))}")

        profiles = []
        for line, row in enumerate(reader, start=2):
            try:
                label = row["Churn"].strip()
                if label not in ("Yes", "No"):
                    raise ValueError("Churn must be Yes or No")
                values = []
                for key, _, categories in FEATURES:
                    raw = row[key].strip()
                    if categories:
                        if raw not in categories:
                            raise ValueError(f"Unknown {key} value: {raw!r}")
                        values.append(raw)
                    else:
                        value = float(raw)
                        if not math.isfinite(value) or value < 0:
                            raise ValueError(f"{key} must be a finite, nonnegative number")
                        values.append(value)
            except (AttributeError, ValueError) as error:
                raise ValueError(f"Row {line}: {error}") from error
            profiles.append((values, int(label == "Yes")))
    return profiles


def split_profiles(profiles):
    rng = random.Random(42)
    train, test = [], []
    for label in (0, 1):
        group = [row for row in profiles if row[1] == label]
        if len(group) < 2:
            raise ValueError("Training requires at least two records for each churn label")
        rng.shuffle(group)
        test_count = max(1, round(len(group) * 0.2))
        test.extend(group[:test_count])
        train.extend(group[test_count:])
    return train, test


def fit_encoder(train):
    features = []
    for index, (key, label, categories) in enumerate(FEATURES):
        values = [profile[index] for profile, _ in train]
        if categories:
            counts = Counter(values)
            features.append({
                "key": key,
                "label": label,
                "categories": list(categories),
                "means": [counts[category] / len(values) for category in categories],
            })
        else:
            features.append({
                "key": key,
                "label": label,
                "mean": fmean(values),
                "scale": pstdev(values) or 1,
                "min": min(values),
                "max": max(values),
            })
    return features


def encode(profile, features):
    encoded = []
    for value, feature in zip(profile, features):
        if "categories" in feature:
            encoded.extend(int(value == category) for category in feature["categories"])
        else:
            encoded.append((value - feature["mean"]) / feature["scale"])
    return encoded


def sigmoid(logit):
    if logit < 0:
        exponential = math.exp(logit)
        return exponential / (1 + exponential)
    return 1 / (1 + math.exp(-logit))


def fit_logistic_regression(rows, labels):
    """Minimize mean cross-entropy plus an L2 penalty with batch gradient descent."""
    columns = tuple(zip(*rows))
    weights = [0.0] * len(columns)
    intercept = 0.0
    step = 1.0
    penalty = 0.002
    count = len(labels)
    for _ in range(500):
        residuals = [
            sigmoid(intercept + sum(map(mul, row, weights))) - label
            for row, label in zip(rows, labels)
        ]
        intercept -= step * sum(residuals) / count
        weights = [
            weight - step * (sum(map(mul, column, residuals)) / count + penalty * weight)
            for weight, column in zip(weights, columns)
        ]
    return intercept, weights


def evaluate(scored):
    negatives = true_positive = true_negative = predicted_positive = positives = 0
    positive_wins = 0.0
    for probability, group in groupby(sorted(scored), key=lambda pair: pair[0]):
        labels = [label for _, label in group]
        group_positive = sum(labels)
        group_negative = len(labels) - group_positive
        positive_wins += group_positive * (negatives + group_negative / 2)
        negatives += group_negative
        positives += group_positive
        if probability >= THRESHOLD:
            true_positive += group_positive
            predicted_positive += len(labels)
        else:
            true_negative += group_negative
    return {
        "auc": positive_wins / (positives * negatives),
        "accuracy": (true_positive + true_negative) / len(scored),
        "precision": true_positive / predicted_positive if predicted_positive else 0,
        "recall": true_positive / positives,
    }


def train_model(source):
    profiles = read_profiles(source)
    train, test = split_profiles(profiles)
    features = fit_encoder(train)
    train_rows = [encode(profile, features) for profile, _ in train]
    train_labels = [label for _, label in train]
    intercept, weights = fit_logistic_regression(train_rows, train_labels)
    scored = [
        (sigmoid(intercept + sum(map(mul, encode(profile, features), weights))), label)
        for profile, label in test
    ]

    offset = 0
    for feature in features:
        size = len(feature.get("categories", [])) or 1
        feature["weights"] = weights[offset:offset + size]
        offset += size

    return {
        "features": features,
        "intercept": intercept,
        "threshold": THRESHOLD,
        "lowRiskCutoff": 0.3,
        "counts": {"total": len(profiles), "train": len(train), "test": len(test)},
        "trainingChurnRate": fmean(train_labels),
        "metrics": evaluate(scored),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=ROOT / "ibm-telco.csv")
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "model-data.js")
    args = parser.parse_args()
    try:
        model = train_model(args.data)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Training failed: {error}\n")
    model_json = json.dumps(model, indent=2, allow_nan=False)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(f"globalThis.churnModel = {model_json};\n", encoding="utf-8")
    print(json.dumps({"counts": model["counts"], "metrics": model["metrics"]}, indent=2))


if __name__ == "__main__":
    main()
