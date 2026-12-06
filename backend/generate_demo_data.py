"""Generate labeled, synthetic subscription records for a 30-day churn horizon."""

import argparse
import csv
import math
import os
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from random import Random
from tempfile import NamedTemporaryFile
from typing import Literal, TypedDict

DEFAULT_SNAPSHOT = date(2026, 12, 1)
DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "local-data" / "demo-customers.csv"
COLUMNS = (
    "customer_id", "signup_date", "plan", "monthly_revenue", "tenure_months",
    "logins_last_30d", "support_tickets_last_90d", "avg_session_minutes",
    "late_payments", "discount_active", "nps_score", "contract_type", "churned",
)


@dataclass(frozen=True)
class Plan:
    name: str
    monthly_price: int
    typical_logins: int
    typical_session: int
    annual_share: float


class SyntheticCustomer(TypedDict):
    customer_id: str
    signup_date: str
    plan: str
    monthly_revenue: str
    tenure_months: int
    logins_last_30d: int
    support_tickets_last_90d: int
    avg_session_minutes: str
    late_payments: int
    discount_active: bool
    nps_score: int
    contract_type: Literal["monthly", "annual"]
    churned: int


PLANS = (
    Plan("Basic", 499, 12, 9, 0.24),
    Plan("Pro", 1499, 22, 16, 0.48),
    Plan("Enterprise", 5999, 36, 23, 0.83),
)


def poisson(random: Random, mean: float) -> int:
    """Sample a count with the supplied event rate."""
    threshold = math.exp(-mean)
    count = 0
    draw = random.random()
    while draw > threshold:
        count += 1
        draw *= random.random()
    return count


def full_months(signup: date, snapshot: date) -> int:
    months = (snapshot.year - signup.year) * 12 + snapshot.month - signup.month
    return months - int(snapshot.day < signup.day)


def generate_customer(random: Random, index: int, snapshot: date) -> SyntheticCustomer:
    plan = random.choices(PLANS, weights=(0.53, 0.35, 0.12), k=1)[0]
    age_days = min((snapshot - date.min).days, 2922, int(random.gammavariate(1.55, 480)))
    signup = snapshot - timedelta(days=age_days)
    tenure = full_months(signup, snapshot)
    annual = random.random() < plan.annual_share
    discount = random.random() < (0.31 if tenure < 6 else 0.15)

    monthly_revenue = plan.monthly_price * random.uniform(0.9, 1.15)
    if annual:
        monthly_revenue *= 0.85
    if discount:
        monthly_revenue *= random.uniform(0.7, 0.9)

    engagement = random.betavariate(2.3, 1.9)
    service_friction = random.gammavariate(1.35, 0.6)
    login_window = min(30, age_days + 1)
    support_window = min(90, age_days + 1)
    login_rate = plan.typical_logins * (0.10 + 1.33 * engagement**1.65)
    logins = poisson(random, login_rate * login_window / 30)
    tickets = poisson(random, (0.35 + 1.15 * service_friction + 0.45 * engagement) * support_window / 90)
    session = max(1, min(120, random.gauss(plan.typical_session * (0.55 + engagement), 3.0))) if logins else 0

    invoices = 1 if annual else min(12, tenure + 1)
    payment_strain = random.betavariate(1.5, 3.5)
    late_probability = 0.012 + 0.25 * payment_strain**1.6
    late_payments = sum(random.random() < late_probability for _ in range(invoices))
    satisfaction = 6.5 + 3.0 * (engagement - 0.5) - 0.65 * service_friction - 0.27 * late_payments
    nps = max(0, min(10, round(random.gauss(satisfaction, 1.55))))

    # Normalize recent usage for customers with fewer than 30 days of history.
    logins_per_month = logins * 30 / login_window
    low_usage = max(0.0, (9 - logins_per_month) / 9)
    annual_renewal = annual and tenure % 12 == 11
    log_odds = -4.45 + 1.45 * low_usage + 0.23 * min(tickets, 8)
    log_odds += 0.60 * min(late_payments, 4) + 0.22 * max(0, 7 - nps)
    log_odds += 0.95 * (not annual) + 0.65 * annual_renewal + 0.38 * (tenure < 3)
    log_odds -= 0.27 * discount
    log_odds += random.gauss(0, 0.35)
    probability = 1 / (1 + math.exp(-log_odds))

    return {
        "customer_id": f"CUST-{index:05d}",
        "signup_date": signup.isoformat(),
        "plan": plan.name,
        "monthly_revenue": f"{monthly_revenue:.2f}",
        "tenure_months": tenure,
        "logins_last_30d": logins,
        "support_tickets_last_90d": tickets,
        "avg_session_minutes": f"{session:.1f}",
        "late_payments": late_payments,
        "discount_active": discount,
        "nps_score": nps,
        "contract_type": "annual" if annual else "monthly",
        "churned": int(random.random() < probability),
    }


def write_csv(output: Path, rows: int, seed: int, snapshot: date) -> int:
    random = Random(seed)
    churned = 0
    output.parent.mkdir(parents=True, exist_ok=True)
    handle = NamedTemporaryFile(mode="w", encoding="utf-8", newline="", dir=output.parent, delete=False)
    temporary = Path(handle.name)
    try:
        with handle:
            writer = csv.DictWriter(handle, fieldnames=COLUMNS)
            writer.writeheader()
            for index in range(1, rows + 1):
                customer = generate_customer(random, index, snapshot)
                writer.writerow(customer)
                churned += customer["churned"]
        os.replace(temporary, output)
    finally:
        temporary.unlink(missing_ok=True)
    return churned


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rows", type=int, default=5000, help="number of customers (default: 5000)")
    parser.add_argument("--seed", type=int, default=42, help="random seed (default: 42)")
    parser.add_argument("--as-of", type=date.fromisoformat, default=DEFAULT_SNAPSHOT, help="snapshot date in YYYY-MM-DD format")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="destination CSV path")
    args = parser.parse_args()
    if args.rows < 1:
        parser.error("--rows must be positive")
    try:
        churned = write_csv(args.output, args.rows, args.seed, args.as_of)
    except OSError as error:
        parser.exit(1, f"Could not write the CSV: {error}\n")
    print(f"Wrote {args.rows:,} customers to {args.output.resolve()}")
    print(f"{churned:,} churned ({churned / args.rows:.1%}) in the simulated next 30 days.")


if __name__ == "__main__":
    main()
