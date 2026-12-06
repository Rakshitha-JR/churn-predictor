"""Aggregate observed outcomes, tenure cohorts, and estimated risk for the dashboard."""

import math

import numpy as np
import pandas as pd

TENURE_BANDS = ((0, 6, "0–5"), (6, 12, "6–11"), (12, 24, "12–23"),
                (24, 36, "24–35"), (36, 60, "36–59"), (60, math.inf, "60+"))
MAX_PLANS = 10


def churn_groups(outcomes: pd.Series, labels: pd.Series) -> list[dict[str, str | int | float]]:
    summary = outcomes.groupby(labels).agg(["size", "sum"]).sort_values("size", ascending=False, kind="stable")
    return [{"label": str(label), "count": int(size), "churned": int(churned), "rate": float(churned / size)}
            for label, size, churned in summary.itertuples()]


def dashboard_stats(customers: pd.DataFrame) -> dict[str, object]:
    labeled = customers.loc[customers["outcome"].notna()]
    churned = int(labeled["outcome"].sum())
    plans = churn_groups(labeled["outcome"], labeled["plan"].replace("", "No plan"))
    contracts = churn_groups(labeled["outcome"], labeled["contract_type"]) if "contract_type" in labeled else []
    known_tenure = customers["tenure_months"].dropna()
    cohorts = []
    for start, stop, name in TENURE_BANDS:
        tenure = labeled["tenure_months"]
        outcomes = labeled.loc[tenure.ge(start) & tenure.lt(stop), "outcome"]
        cohorts.append({"label": name, "count": len(outcomes),
                        "rate": float(1 - outcomes.mean()) if len(outcomes) else None})
    histogram, _ = np.histogram(customers["probability"], bins=np.linspace(0, 1, 11))
    return {
        "labeled_count": len(labeled), "churned": churned, "churn_rate": churned / len(labeled) if len(labeled) else None,
        "average_tenure": float(known_tenure.mean()) if len(known_tenure) else None,
        "known_tenure_count": len(known_tenure),
        "risk_scores": [{"label": f"{index * 10}–{(index + 1) * 10}%", "count": int(value)}
                        for index, value in enumerate(histogram)],
        "churn_by_plan": plans[:MAX_PLANS], "plan_group_count": len(plans), "churn_by_contract": contracts,
        "retention_by_tenure": cohorts,
    }
