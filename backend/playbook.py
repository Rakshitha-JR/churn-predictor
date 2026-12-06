"""Segment at-risk customers using recorded inputs and summarize expected loss."""

from collections.abc import Callable
from dataclasses import dataclass

import pandas as pd


@dataclass(frozen=True)
class Rule:
    key: str
    label: str
    description: str
    action: str
    matches: Callable[[pd.DataFrame], pd.Series]


def observed(frame: pd.DataFrame, field: str) -> pd.Series:
    return frame[field] if field in frame else pd.Series(index=frame.index, dtype=float)


RULES = (
    Rule("monthly-low-logins", "Monthly subscribers with low logins",
         "Monthly contract and 3 or fewer logins in the last 30 days.",
         "Offer an annual plan discount and book an onboarding call.",
         lambda frame: observed(frame, "contract_type").eq("monthly") & observed(frame, "logins_last_30d").le(3)),
    Rule("support-demand", "Frequent support requests",
         "At least 3 support tickets in 90 days or 2 recent support requests.",
         "Review their tickets, resolve open issues, and follow up with a status update.",
         lambda frame: observed(frame, "support_tickets_last_90d").ge(3) | observed(frame, "support_tickets").ge(2)),
    Rule("payment-friction", "Payment friction",
         "At least one recorded late payment or a payment status of Paid late or Overdue.",
         "Contact the billing owner and offer help updating their payment method.",
         lambda frame: observed(frame, "late_payments").ge(1)
         | observed(frame, "payment_status").isin(["Paid late", "Overdue"])),
    Rule("low-engagement", "Low engagement",
         "3 or fewer logins in 30 days, at least 30 days inactive, or usage fell by half or more.",
         "Reach out with a short walkthrough of the features they signed up to use.",
         lambda frame: (observed(frame, "logins_last_30d").le(3)
                        | observed(frame, "days_since_activity").ge(30)
                        | observed(frame, "usage_trend").isin(["Down by half or more", "Stopped using"]))),
    Rule("low-satisfaction", "Low satisfaction",
         "Satisfaction score of 6 or below on the 0–10 scale.",
         "Ask what is missing from their experience and agree on one issue to address first.",
         lambda frame: observed(frame, "nps_score").le(6)),
    Rule("early-tenure", "New subscribers",
         "3 months of tenure or less.",
         "Schedule an onboarding check-in and help them finish their next setup step.",
         lambda frame: observed(frame, "tenure_months").le(3)),
    Rule("general-outreach", "Other at-risk customers",
         "Medium or High risk without a match to an earlier rule.",
         "Review their top risk drivers and use them to tailor a check-in.",
         lambda frame: pd.Series(True, index=frame.index)),
)


def segment_memberships(customers: pd.DataFrame) -> pd.Series:
    at_risk = customers.loc[customers["risk"].isin(["moderate", "high"])]
    memberships = pd.Series(index=at_risk.index, dtype="string")
    for rule in RULES:
        memberships.loc[memberships.isna() & rule.matches(at_risk)] = rule.key
    return memberships.reindex(customers.index)


def playbook_stats(customers: pd.DataFrame) -> dict[str, object]:
    memberships = segment_memberships(customers)
    groups = customers.assign(segment=memberships, high=customers["risk"].eq("high")).groupby("segment").agg(
        count=("risk", "size"), high_count=("high", "sum"), revenue_at_risk=("revenue", "sum"),
    )
    segments = []
    for rule in RULES:
        if rule.key in groups.index:
            group = groups.loc[rule.key]
            segments.append({
                "key": rule.key, "label": rule.label, "description": rule.description, "action": rule.action,
                "count": int(group["count"]), "high_count": int(group["high_count"]),
                "revenue_at_risk": float(group["revenue_at_risk"]),
            })
    return {
        "segments": segments,
        "count": sum(segment["count"] for segment in segments),
        "revenue_at_risk": sum(segment["revenue_at_risk"] for segment in segments),
    }
