"""Customer schemas, CSV validation, and reproducible demo records."""

import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from random import Random
from typing import Literal, NotRequired, Self, TypedDict

import pandas as pd
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .generate_demo_data import DEFAULT_SNAPSHOT, generate_customer

USAGE = ("Same or increased", "Down by less than half", "Down by half or more", "Stopped using")
PAYMENT = ("Up to date", "Paid late", "Overdue")
CONTRACT_TYPES = ("monthly", "annual")
FEATURES = {
    "tenure_months": ("Months as a customer", ()),
    "monthly_fee": ("Monthly bill INR", ()),
    "days_since_activity": ("Days since last activity", ()),
    "usage_trend": ("Recent usage", USAGE),
    "support_tickets": ("Recent support requests", ()),
    "payment_status": ("Payment status", PAYMENT),
}
ENGAGEMENT_FEATURES = {
    "tenure_months": FEATURES["tenure_months"],
    "monthly_fee": FEATURES["monthly_fee"],
    "logins_last_30d": ("Logins in the last 30 days", ()),
    "support_tickets_last_90d": ("Support tickets in the last 90 days", ()),
    "avg_session_minutes": ("Average session minutes", ()),
    "late_payments": ("Late payments", ()),
    "discount_active": ("Discount active", ("False", "True")),
    "nps_score": ("NPS response", ()),
    "contract_type": ("Contract type", CONTRACT_TYPES),
}
ProfileKind = Literal["activity", "engagement"]
FEATURE_SETS = {"activity": FEATURES, "engagement": ENGAGEMENT_FEATURES}


def csv_headers(kind: ProfileKind) -> dict[str, str]:
    metadata = {"signup_date": "Signup date"} if kind == "engagement" else {}
    return {"customer_id": "Customer ID", "plan": "Plan", **metadata,
            **{key: label for key, (label, _) in FEATURE_SETS[kind].items()},
            "contract_type": "Contract type", "outcome": "Churned next month"}


LABELS = {"yes": 1, "true": 1, "1": 1, "no": 0, "false": 0, "0": 0}
DEMO_SIZE = 50_000
MAX_VALUE = 2**53 - 1
MIN_OUTCOMES = 3


class CustomerAccount(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    customer_id: str = Field(default="", max_length=256)
    plan: str = Field(default="", max_length=256)
    tenure_months: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    monthly_fee: float = Field(ge=0, le=MAX_VALUE, allow_inf_nan=False)
    contract_type: Literal["monthly", "annual"] | None = None


class Customer(CustomerAccount):
    days_since_activity: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    usage_trend: Literal["Same or increased", "Down by less than half", "Down by half or more", "Stopped using"] | None = None
    support_tickets: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    payment_status: Literal["Up to date", "Paid late", "Overdue"] | None = None


class EngagementCustomer(CustomerAccount):
    signup_date: date | None = None
    logins_last_30d: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    support_tickets_last_90d: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    avg_session_minutes: float | None = Field(default=None, ge=0, le=MAX_VALUE, allow_inf_nan=False)
    late_payments: int | None = Field(default=None, ge=0, le=MAX_VALUE)
    discount_active: Literal["False", "True"] | None = None
    nps_score: int | None = Field(default=None, ge=0, le=10)


CUSTOMERS = {"activity": Customer, "engagement": EngagementCustomer}


class Scenario(BaseModel):
    original: dict[str, object] = Field(description="Baseline profile using the active model's fields.")
    changed: dict[str, object] = Field(description="Full profile including the edits to score.")
    model_version: str = Field(description="Model version returned with the baseline score.")


class RiskThresholds(BaseModel):
    model_config = ConfigDict(frozen=True)

    low: float = Field(default=.06, ge=0, le=1)
    high: float = Field(default=.15, ge=0, le=1)

    @model_validator(mode="after")
    def ordered(self) -> Self:
        if self.low >= self.high:
            raise ValueError("Medium risk must start below the high-risk threshold.")
        return self


DEFAULT_RISK_THRESHOLDS = RiskThresholds()


class ImportIssue(TypedDict):
    row: int
    customer_id: str
    message: str
    skipped: NotRequired[bool]


@dataclass
class Import:
    records: pd.DataFrame
    issues: list[ImportIssue]
    kind: ProfileKind = "activity"

    @property
    def trainable(self) -> bool:
        labels = self.records["outcome"]
        return bool(labels.eq(0).sum() >= MIN_OUTCOMES and labels.eq(1).sum() >= MIN_OUTCOMES)


def frame_for(records: list[dict[str, object]], kind: ProfileKind = "activity") -> pd.DataFrame:
    return pd.DataFrame.from_records(records, columns=[*csv_headers(kind), "source_row"])


def generator(seed: int) -> Callable[[], float]:
    def random() -> float:
        nonlocal seed
        seed = (1664525 * seed + 1013904223) % (2**32)
        return seed / (2**32)
    return random


def demo_records(size: int, seed: int, labeled: bool = False) -> pd.DataFrame:
    random = generator(seed)
    records = []
    for index in range(1, size + 1):
        tier = random()
        plan, fee = ("Basic", 299) if tier < .49 else ("Standard", 599) if tier < .83 else ("Premium", 999)
        usage = random()
        trend = 0 if usage < .58 else 1 if usage < .82 else 2 if usage < .95 else 3
        first, last = ((0, 9), (1, 16), (5, 29), (30, 77))[trend]
        payment = random()
        status = 0 if payment < .86 else 1 if payment < .96 else 2
        tenure = 1 + int(random() * 72)
        bill = fee + 25 * (int(random() * 5) - 2)
        days = first + int(random() * (last - first + 1))
        tickets = 0 if random() < .68 else 1 + int(random() * 5)
        outcome = None
        if labeled:
            logit = -5.12 + .047 * days + .46 * trend + (0, .68, 1.48)[status] + .23 * tickets
            logit += (.56 if tenure < 7 else 0) + (.18 if bill >= 900 else 0)
            outcome = int(random() < 1 / (1 + math.exp(-logit)))
        prefix = "HISTORY" if labeled else "CUST"
        records.append({
            "customer_id": f"{prefix}-{index:05d}", "plan": plan, "tenure_months": tenure,
            "monthly_fee": bill, "days_since_activity": days, "usage_trend": USAGE[trend],
            "support_tickets": tickets, "payment_status": PAYMENT[status], "outcome": outcome,
            "source_row": None,
        })
    return frame_for(records)


def sample_records(kind: ProfileKind, size: int, seed: int, labeled: bool = False) -> pd.DataFrame:
    if kind == "activity":
        return demo_records(size, seed, labeled)
    random = Random(seed)
    records = []
    for index in range(1, size + 1):
        row = generate_customer(random, index, DEFAULT_SNAPSHOT)
        profile = EngagementCustomer.model_validate({
            **row, "monthly_fee": row["monthly_revenue"], "discount_active": str(row["discount_active"]),
        }).model_dump(mode="json")
        records.append({**profile, "outcome": row["churned"] if labeled else None, "source_row": None})
    return frame_for(records, kind)


def with_demo_outcomes(frame: pd.DataFrame) -> pd.DataFrame:
    """Attach simulated contract terms and observed outcomes to the demo snapshot."""
    random = generator(6162)
    annual_share = {"Basic": .25, "Standard": .48, "Premium": .75}
    contracts, outcomes = [], []
    profiles = frame.sort_values("customer_id")
    for plan, tenure, fee, days, usage, tickets, payment in profiles[[
        "plan", "tenure_months", "monthly_fee", "days_since_activity", "usage_trend", "support_tickets", "payment_status",
    ]].itertuples(index=False, name=None):
        annual = random() < annual_share[plan]
        logit = -5.12 + .047 * days + .46 * USAGE.index(usage) + (0, .68, 1.48)[PAYMENT.index(payment)] + .23 * tickets
        logit += (.56 if tenure < 7 else 0) + (.18 if fee >= 900 else 0) - (.70 if annual else 0)
        contracts.append("annual" if annual else "monthly")
        outcomes.append(int(random() < 1 / (1 + math.exp(-logit))))
    return frame.assign(contract_type=pd.Series(contracts, index=profiles.index),
                        outcome=pd.Series(outcomes, index=profiles.index))


def demo_history() -> list[dict[str, str | int | float]]:
    months = [("Jun", 1284, 1395), ("Jul", 1470, 1402), ("Aug", 1198, 1524),
              ("Sep", 1621, 1531), ("Oct", 1530, 1658), ("Nov", 1380, 1586)]
    active = DEMO_SIZE - sum(added - lost for _, lost, added in months)
    results = []
    for month, lost, added in months:
        results.append({"month": month, "rate": lost / active, "lost": lost, "added": added})
        active += added - lost
    return results


SAMPLE = Customer(customer_id="EXAMPLE-1042", plan="Standard", tenure_months=8, monthly_fee=599,
                  days_since_activity=34, usage_trend="Stopped using", support_tickets=2,
                  payment_status="Paid late")
