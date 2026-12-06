"""CSV inspection, field suggestions, and mapped validation."""

import csv
import io
import re
from collections.abc import Iterator

from pydantic import ValidationError

from .domain import CUSTOMERS, FEATURE_SETS, LABELS, Import, ImportIssue, ProfileKind, csv_headers, frame_for

REQUIRED = {"customer_id", "monthly_fee"}
MISSING = {"", "na", "n/a", "null", "nan", "none", "—"}
ALIASES = {
    "customer_id": ("customerid", "account_id", "subscription_id", "client_id", "id"),
    "plan": ("plan_name", "subscription_plan", "tier"),
    "monthly_fee": ("monthly_revenue", "monthly_charges", "monthly_charge", "monthly_amount", "mrr", "monthly_price"),
    "tenure_months": ("tenure", "months_active", "months_subscribed"),
    "signup_date": ("subscription_start", "start_date", "date_joined"),
    "days_since_activity": ("days_since_last_activity", "days_since_last_login"),
    "support_tickets": ("recent_support_requests", "recent_support_tickets"),
    "logins_last_30d": ("logins_30d", "monthly_logins", "last_30_days_logins"),
    "support_tickets_last_90d": ("tickets_90d", "support_tickets_90d"),
    "avg_session_minutes": ("average_session_minutes", "session_minutes"),
    "late_payments": ("late_payment_count", "late_invoices"),
    "discount_active": ("has_discount", "active_discount"),
    "nps_score": ("nps", "nps_rating"),
    "contract_type": ("billing_term", "contract_term"),
    "outcome": ("churn", "churned", "churned_next_month", "churn_label", "churn_flag"),
}


def normalize(value: str) -> str:
    return re.sub(r"[^\w]+|_", "", value.casefold())


OUTCOME_HEADERS = {
    normalize(name) for name in (
        "outcome", *ALIASES["outcome"], csv_headers("activity")["outcome"], "target", "label",
        "churn_date", "churned_at", "churn_reason", "cancellation_date", "cancelled_at", "canceled_at",
        "termination_date", "terminated_at", "closed_at", "refund_after_churn", "days_since_churn",
        "churn_probability", "churn_score", "churn risk (%)", "risk level", "estimated revenue loss INR",
    )
}
POST_OUTCOME_PREFIXES = ("postchurn", "afterchurn", "postcancellation", "aftercancellation")


def suggested_mapping(headers: list[str], kind: ProfileKind) -> dict[str, int]:
    normalized = [normalize(header) for header in headers]
    matches = {}
    used = set()
    for key, label in csv_headers(kind).items():
        canonical = {normalize(key), normalize(label)}
        aliases = {normalize(alias) for alias in ALIASES.get(key, ())}
        candidates = [index for index, name in enumerate(normalized) if name in canonical]
        if not candidates:
            candidates = [index for index, name in enumerate(normalized) if name in aliases]
        if len(candidates) == 1 and candidates[0] not in used:
            matches[key] = candidates[0]
            used.add(candidates[0])
    return matches


def detect_kind(headers: list[str]) -> ProfileKind:
    activity = suggested_mapping(headers, "activity").keys()
    engagement = suggested_mapping(headers, "engagement").keys()
    return "engagement" if len(engagement - activity) > len(activity - engagement) else "activity"


def read_csv(body: bytes) -> Iterator[tuple[int, list[str]]]:
    try:
        text = body.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError("Save your customer file as CSV UTF-8.") from error
    if "\0" in text:
        raise ValueError("The file contains binary data. Choose a CSV saved as UTF-8.")
    reader = csv.reader(io.StringIO(text, newline=""), strict=True)
    try:
        while True:
            row_number = reader.line_num + 1
            raw = next(reader, None)
            if raw is None:
                return
            if any(cell.strip() for cell in raw):
                yield row_number, raw
    except csv.Error as error:
        raise ValueError(f"Could not read CSV line {row_number}. Check quotation marks and field sizes.") from error


def read_header(records: Iterator[tuple[int, list[str]]]) -> list[str]:
    _, raw = next(records, (0, []))
    if not raw:
        raise ValueError("The CSV is empty. Add a header row and at least one customer.")
    if len(raw) < 2:
        raise ValueError("Use a comma-separated CSV with a header and at least two columns.")
    if len(raw) > 200:
        raise ValueError("Use a CSV with at most 200 columns.")
    return [header.strip() for header in raw]


def preview_csv(body: bytes) -> dict[str, object]:
    records = read_csv(body)
    headers = read_header(records)
    preview, total, short_rows, extra_rows = [], 0, 0, 0
    for row_number, row in records:
        total += 1
        short_rows += len(row) < len(headers)
        extra_rows += len(row) > len(headers)
        if len(preview) < 6:
            preview.append({"row": row_number, "cells": [cell.strip()[:160] for cell in row[:len(headers)]]})
    if not total:
        raise ValueError("Add at least one customer below the CSV header.")
    return {
        "headers": [header[:160] for header in headers], "rows": preview, "row_count": total,
        "short_rows": short_rows, "extra_rows": extra_rows, "kind": detect_kind(headers),
        "schemas": {
            kind: {
                "fields": [{"key": key, "label": label, "required": key in REQUIRED}
                           for key, label in csv_headers(kind).items()],
                "suggested": suggested_mapping(headers, kind),
            } for kind in FEATURE_SETS
        },
    }


def mapped_columns(headers: list[str], kind: ProfileKind, mapping: dict[str, int] | None,
                   require_outcome: bool, use_outcome: bool) -> dict[str, int]:
    fields = csv_headers(kind)
    columns = suggested_mapping(headers, kind) if mapping is None else dict(mapping)
    if not use_outcome:
        columns.pop("outcome", None)
    if any(key not in fields or index < 0 or index >= len(headers) for key, index in columns.items()):
        raise ValueError("The mapping contains an unknown field or column. Select columns from this CSV.")
    if len(set(columns.values())) != len(columns):
        raise ValueError("Map each CSV column to only one field.")
    for key, index in columns.items():
        name = normalize(headers[index])
        if key in FEATURE_SETS[kind] and (name in OUTCOME_HEADERS or name.startswith(POST_OUTCOME_PREFIXES)):
            raise ValueError(f"Column {headers[index]!r} cannot be used for {fields[key]}. Use a value known before churn.")
    required = REQUIRED | ({"outcome"} if require_outcome else set())
    missing = [label for key, label in fields.items() if key in required and key not in columns]
    if missing:
        raise ValueError(f"Map the required fields: {', '.join(missing)}.")
    return columns


def clean_value(key: str, value: str, kind: ProfileKind) -> str | None:
    if not value or (key not in {"customer_id", "plan"} and value.casefold() in MISSING):
        return None
    if key == "monthly_fee":
        value = value.removeprefix("₹").strip()
        if "," in value:
            if not re.fullmatch(r"\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?", value):
                raise ValueError("Enter a valid monthly bill in INR.")
            value = value.replace(",", "")
    if key == "discount_active" and value.casefold() in LABELS:
        return str(bool(LABELS[value.casefold()]))
    if key == "contract_type":
        value = value.casefold()
    if key in FEATURE_SETS[kind]:
        label, choices = FEATURE_SETS[kind][key]
        if choices:
            canonical = next((choice for choice in choices if choice.casefold() == value.casefold()), None)
            if canonical is None:
                raise ValueError(f"{label} must be one of {', '.join(choices)}.")
            return canonical
    return value


def csv_input(body: bytes, require_outcome: bool = False, use_outcome: bool = True,
              kind: ProfileKind | None = None, mapping: dict[str, int] | None = None) -> Import:
    source = read_csv(body)
    headers = read_header(source)
    kind = kind or detect_kind(headers)
    fields = csv_headers(kind)
    columns = mapped_columns(headers, kind, mapping, require_outcome, use_outcome)
    records: list[dict[str, object]] = []
    issues: list[ImportIssue] = []
    seen: set[str] = set()
    for row_number, raw in source:
        values = {key: raw[index].strip() if index < len(raw) else "" for key, index in columns.items()}
        identifier = values["customer_id"]
        try:
            if len(raw) > len(headers):
                raise ValueError(f"Expected {len(headers)} columns, found {len(raw)}. Check for extra commas.")
            if not identifier:
                raise ValueError("Enter a customer ID.")
            if identifier.casefold() in seen:
                raise ValueError("Use a unique customer ID for each customer.")
            answer = values.pop("outcome", "").casefold()
            outcome = LABELS.get(answer)
            if require_outcome and outcome is None:
                raise ValueError("Enter Yes or No for Churned next month.")
            profile = {key: clean_value(key, value, kind) for key, value in values.items()}
            if profile["monthly_fee"] is None:
                raise ValueError("Enter monthly revenue in INR.")
            if profile.get("plan") is None:
                profile.pop("plan", None)
            validated = CUSTOMERS[kind].model_validate(profile).model_dump(mode="json")
            seen.add(identifier.casefold())
            records.append({**validated, "outcome": outcome, "source_row": row_number})
            if answer not in MISSING and outcome is None:
                issues.append({"row": row_number, "customer_id": identifier, "skipped": False,
                               "message": "Enter Yes or No for Churned next month. This customer was scored without that outcome."})
        except ValidationError as error:
            field = str(error.errors()[0]["loc"][0])
            issues.append({"row": row_number, "customer_id": identifier, "message": f"{fields[field]} has an invalid value."})
        except ValueError as error:
            issues.append({"row": row_number, "customer_id": identifier, "message": str(error)})
    return Import(frame_for(records, kind), issues, kind)
