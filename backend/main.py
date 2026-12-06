"""Local HTTP API and production frontend."""

import csv
import io
import json
from collections.abc import AsyncIterator, Iterable, Iterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal, cast

import pandas as pd
from fastapi import Body, FastAPI, HTTPException, Path, Query, Request
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, StrictInt, TypeAdapter, ValidationError
from starlette.concurrency import run_in_threadpool

from .api_models import (
    Assessment, CustomerResults, DashboardSummary, ErrorMessage, ModelReport, PlaybookReport,
    Prediction, ProfileFeature, ScenarioComparison, WorkspaceReport,
)
from .dashboard import dashboard_stats
from .domain import (
    CUSTOMERS, FEATURE_SETS, SAMPLE, Customer, CustomerAccount, EngagementCustomer, Import, ImportIssue,
    ProfileKind, RiskThresholds, Scenario, csv_headers, demo_history, sample_records,
)
from .model import DRIVER_LIMIT, RISK_NAMES, Model, score_customer, score_portfolio, train_model
from .playbook import playbook_stats, segment_memberships
from .store import ROOT, Workspace, store
from .uploads import csv_input, preview_csv

MAX_UPLOAD = 20 * 1024 * 1024
OUTPUT_COLUMNS = ["probability", "risk", "revenue", "driver", "action", "drivers"]
OUTPUT_HEADERS = ["Churn risk (%)", "Risk level", "Estimated revenue loss INR", "Main risk driver", "Retention action",
                  "Risk driver 2", "Risk driver 3"]
RISK_ORDER = {"low": 0, "moderate": 1, "high": 2}
MAPPING = TypeAdapter(dict[str, StrictInt])
CSV_BODY = {"text/csv": {"schema": {"type": "string", "format": "binary"}}}
CSV_UPLOAD = {"requestBody": {"required": True, "content": CSV_BODY}}
UPLOAD_ERRORS = {413: {"description": "CSV exceeds 20 MB.", "model": ErrorMessage}}
CSV_DOWNLOAD = {200: {"description": "CSV download.", "content": CSV_BODY}}
PROFILE_EXAMPLES = {
    "activity": {"summary": "Customer activity", "value": SAMPLE.model_dump(exclude_none=True)},
    "engagement": {
        "summary": "Subscription engagement",
        "value": {
            "customer_id": "CUST-00001", "plan": "Pro", "monthly_fee": 1499, "tenure_months": 8,
            "contract_type": "monthly", "logins_last_30d": 2, "support_tickets_last_90d": 4,
            "avg_session_minutes": 7, "late_payments": 1, "discount_active": "False", "nps_score": 4,
        },
    },
}


class CustomerQuery(BaseModel):
    search: str = Field(default="", max_length=256, description="Case-insensitive substring of a customer ID.")
    risk: str = Field(default="", max_length=16, description="Use low, medium, or high. The API also accepts moderate for Medium.")
    plan: str | None = Field(default=None, max_length=256)
    contract_type: Literal["monthly", "annual"] | None = None
    segment: str | None = Field(default=None, max_length=64, description="Segment key returned by GET /api/playbook.")
    sort: Literal["customer_id", "plan", "probability", "risk", "monthly_fee", "revenue"] = "probability"
    direction: Literal["asc", "desc"] = "desc"


class CustomerPage(CustomerQuery):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=10, ge=1, le=100)


def filtered_customers(frame: pd.DataFrame, query: CustomerQuery) -> pd.DataFrame:
    if query.segment is not None:
        frame = frame[segment_memberships(frame).eq(query.segment).fillna(False)]
    search = query.search.strip().casefold()
    if search:
        frame = frame[frame["customer_id"].str.casefold().str.contains(search, regex=False)]
    if query.risk:
        frame = frame[frame["risk"].eq("moderate" if query.risk == "medium" else query.risk)]
    if query.plan is not None:
        frame = frame[frame["plan"].eq(query.plan)]
    if query.contract_type is not None:
        frame = frame[frame["contract_type"].eq(query.contract_type)] if "contract_type" in frame else frame.iloc[:0]
    if query.sort == "probability" and query.direction == "desc":
        return frame  # Scoring stores rows in descending risk order with a customer ID tiebreaker.
    columns = [query.sort]
    ascending = [query.direction == "asc"]
    if query.sort != "customer_id":
        columns.append("customer_id")
        ascending.append(True)
    return frame.sort_values(columns, ascending=ascending,
                             key=lambda column: column.map(RISK_ORDER) if column.name == "risk" else column)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    await run_in_threadpool(store.get)
    yield


app = FastAPI(
    title="Churnlens API",
    version="1.0.0",
    description="Import subscription data, train churn models, assess customers, and plan retention outreach.",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
)

app.mount("/docs/assets", StaticFiles(directory=ROOT / "backend" / "docs_static"), name="docs-assets")


@app.get("/docs", response_class=HTMLResponse, include_in_schema=False)
def api_docs() -> HTMLResponse:
    return get_swagger_ui_html(
        openapi_url=app.openapi_url,
        title="Churnlens API documentation",
        swagger_js_url="/docs/assets/swagger-ui-bundle.js",
        swagger_css_url="/docs/assets/swagger-ui.css",
        swagger_favicon_url="/favicon.png",
        swagger_ui_parameters={"validatorUrl": None},
    )


def records(frame: pd.DataFrame) -> list[dict[str, object]]:
    return cast(list[dict[str, object]], json.loads(frame.to_json(orient="records", double_precision=15)))


def feature_schema(model: Model) -> list[dict[str, object]]:
    typical_values = model.fill_values()
    return [{"key": key, "label": label, "choices": options,
             "step": 0.01 if key in {"monthly_fee", "avg_session_minutes"} else 1,
             "max": 10 if key == "nps_score" else None, "required": key == "monthly_fee",
             "training_max": None if options else float(model.upper[index]), "typical": typical_values[key]}
            for index, (key, (label, options)) in enumerate(FEATURE_SETS[model.kind].items())]


def upload_quality(customers: pd.DataFrame, issues: list[ImportIssue], kind: ProfileKind) -> dict[str, object]:
    return {"count": len(customers), "issue_count": len(issues), "issues": issues[:20],
            "skipped_count": sum(issue.get("skipped", True) for issue in issues),
            "estimated_count": int(customers[list(FEATURE_SETS[kind])].isna().any(axis=1).sum())}


def portfolio_totals(workspace: Workspace) -> dict[str, object]:
    customers = workspace.customers
    return {
        "count": len(customers),
        "average_risk": float(customers["probability"].mean()),
        "revenue": float(customers["revenue"].sum()),
        "distribution": {risk: int(customers["risk"].eq(risk).sum()) for risk in RISK_ORDER},
    }


def metadata(workspace: Workspace) -> dict[str, object]:
    customers = workspace.customers
    plans = customers.assign(high=customers["risk"].eq("high")).groupby("plan").agg(
        customers=("risk", "size"), high=("high", "sum"),
    )
    plans["share"] = plans["high"] / plans["customers"]
    return {
        "name": workspace.name, "demo": workspace.demo, "message": workspace.message,
        **portfolio_totals(workspace),
        **upload_quality(customers, workspace.issues, workspace.model.kind),
        "model": workspace.model.details(), "candidate": workspace.candidate.details() if workspace.candidate else None,
        "history": demo_history() if workspace.demo else [],
        "plans": records(plans.sort_values("customers", ascending=False).reset_index()),
        "features": feature_schema(workspace.model),
        "dashboard": dashboard_stats(customers),
        "playbook": playbook_stats(customers),
    }


async def read_upload(request: Request) -> bytes:
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_UPLOAD:
            raise HTTPException(413, "Choose a CSV file up to 20 MB.")
        data.extend(chunk)
    return bytes(data)


def parse_upload(body: bytes, *, allow_empty: bool = False, require_outcome: bool = False,
                 use_outcome: bool = True, kind: ProfileKind | None = None,
                 mapping: dict[str, int] | None = None) -> Import:
    try:
        result = csv_input(body, require_outcome=require_outcome, use_outcome=use_outcome, kind=kind, mapping=mapping)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    if result.records.empty and not allow_empty:
        detail = result.issues[0]["message"] if result.issues else "Add at least one valid customer."
        raise HTTPException(422, detail)
    return result


def mapping_from_query(mapping: str | None) -> dict[str, int] | None:
    if mapping is None:
        return None
    try:
        return MAPPING.validate_json(mapping)
    except ValidationError as error:
        raise HTTPException(422, "Send the column mapping as field names and column indexes.") from error


def csv_response(filename: str, header: Iterable[str], rows: Iterable[Iterable[object]]) -> Response:
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(header)
    for row in rows:
        writer.writerow([
            "'" + value if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@"))
            else value for value in row
        ])
    return Response("\ufeff" + stream.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def input_rows(frame: pd.DataFrame, kind: ProfileKind) -> Iterator[list[object]]:
    columns = list(csv_headers(kind))
    selected = frame.reindex(columns=columns)
    for *profile, outcome in selected.astype(object).where(selected.notna(), None).itertuples(index=False, name=None):
        yield [*profile, "Yes" if outcome == 1 else "No" if outcome == 0 else ""]


def scored_rows(frame: pd.DataFrame, kind: ProfileKind) -> Iterator[list[object]]:
    for values, outcome in zip(frame[OUTPUT_COLUMNS].itertuples(index=False, name=None), input_rows(frame, kind)):
        score, risk, revenue, driver, action, drivers = values
        extra_drivers = (list(drivers) + [""] * DRIVER_LIMIT)[1:DRIVER_LIMIT]
        yield [*outcome, round(score * 100, 2), RISK_NAMES[risk], round(revenue, 2), driver, action, *extra_drivers]


@app.get("/api/health", tags=["Workspace"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/workspace", tags=["Workspace"], response_model=WorkspaceReport, response_model_exclude_unset=True)
def overview() -> dict[str, object]:
    return metadata(store.get())


@app.get("/api/dashboard/summary", tags=["Reporting"], response_model=DashboardSummary)
def dashboard_summary() -> dict[str, object]:
    """Return churn and tenure aggregates, risk tiers, and expected monthly revenue loss."""
    workspace = store.get()
    return {
        **portfolio_totals(workspace),
        **dashboard_stats(workspace.customers),
        "risk_thresholds": workspace.model.risk_thresholds,
    }


@app.get("/api/playbook", tags=["Reporting"], response_model=PlaybookReport)
def retention_playbook() -> dict[str, object]:
    """Return rule-based segments, outreach actions, and expected monthly revenue loss by segment."""
    return playbook_stats(store.get().customers)


@app.get("/api/metrics", tags=["Models"], response_model=ModelReport, response_model_exclude_unset=True)
def model_metrics() -> dict[str, object]:
    """Return the active model's holdout metrics, cross-validation comparison, and feature importance."""
    return store.get().model.details()


@app.put("/api/risk-thresholds", tags=["Reporting"])
def risk_thresholds(thresholds: RiskThresholds) -> dict[str, object]:
    return metadata(store.update_risk_thresholds(thresholds))


@app.post("/api/demo", tags=["Workspace"])
def load_demo() -> dict[str, object]:
    return metadata(store.load_demo())


@app.post("/api/portfolio", include_in_schema=False)
@app.post("/api/upload", tags=["Workspace"], response_model=WorkspaceReport, response_model_exclude_unset=True,
          responses=UPLOAD_ERRORS, openapi_extra=CSV_UPLOAD)
async def load_portfolio(request: Request, name: str = Query("Customer portfolio", max_length=255),
                         kind: ProfileKind | None = None, mapping: str | None = Query(
                             None, max_length=4000, description="JSON object mapping field names to zero-based CSV column indexes."
                         )) -> dict[str, object]:
    """Replace the active portfolio with the uploaded CSV and train a model if enough outcomes are available."""
    body = await read_upload(request)
    imported = await run_in_threadpool(parse_upload, body, kind=kind, mapping=mapping_from_query(mapping))
    return await run_in_threadpool(lambda: metadata(store.import_portfolio(imported, name)))


@app.post("/api/upload/preview", tags=["Workspace"], responses=UPLOAD_ERRORS, openapi_extra=CSV_UPLOAD)
async def inspect_upload(request: Request) -> dict[str, object]:
    try:
        return await run_in_threadpool(preview_csv, await read_upload(request))
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@app.post("/api/upload/validate", tags=["Workspace"], responses=UPLOAD_ERRORS, openapi_extra=CSV_UPLOAD)
async def validate_upload(request: Request, kind: ProfileKind, mapping: str = Query(max_length=4000)) -> dict[str, object]:
    body = await read_upload(request)
    imported = await run_in_threadpool(parse_upload, body, allow_empty=True, kind=kind,
                                       mapping=mapping_from_query(mapping))
    return {**upload_quality(imported.records, imported.issues, imported.kind),
            "labeled_count": int(imported.records["outcome"].notna().sum()), "trainable": bool(imported.trainable)}


@app.get("/api/customers", tags=["Customers"], response_model=CustomerResults, response_model_exclude_unset=True)
def customers(query: Annotated[CustomerPage, Query()]) -> dict[str, object]:
    """List scored customers with pagination, filters, and sort order."""
    frame = filtered_customers(store.get().customers, query)
    start = (query.page - 1) * query.page_size
    columns = ["customer_id", "plan", "monthly_fee", *OUTPUT_COLUMNS]
    if "days_since_activity" in frame:
        columns.append("days_since_activity")
    return {"total": len(frame), "rows": records(frame.iloc[start:start + query.page_size][columns])}


@app.get("/api/customer", include_in_schema=False)
def customer(customer_id: str) -> dict[str, object]:
    workspace = store.get()
    profile_class = CUSTOMERS[workspace.model.kind]
    rows = workspace.customers.loc[workspace.customers["customer_id"].eq(customer_id)].reindex(columns=profile_class.model_fields)
    if rows.empty:
        raise HTTPException(404, "Customer not found.")
    profile = profile_class.model_validate(records(rows)[0])
    return {"profile": profile, "score": score_customer(profile, workspace.model)}


@app.get("/api/customers/{customer_id:path}", tags=["Customers"], response_model=Assessment,
         responses={404: {"description": "Customer ID was not found.", "model": ErrorMessage}})
def customer_detail(customer_id: Annotated[str, Path(min_length=1, max_length=256)]) -> dict[str, object]:
    """Get a customer's recorded profile, churn score, and risk drivers."""
    return customer(customer_id)


@app.get("/api/sample", tags=["Customers"])
def sample() -> Customer | EngagementCustomer:
    kind = store.get().model.kind
    if kind == "activity":
        return SAMPLE
    return CUSTOMERS[kind].model_validate(records(sample_records(kind, 1, 668))[0])


def validate_profile(profile: dict[str, object], kind: ProfileKind) -> CustomerAccount:
    try:
        return CUSTOMERS[kind].model_validate(profile)
    except ValidationError as error:
        label = csv_headers(kind).get(error.errors()[0]["loc"][0], "Customer profile")
        raise HTTPException(422, f"{label} has an invalid value.") from error


@app.post("/api/predict", tags=["Customers"], response_model=Prediction)
def predict(profile: Annotated[dict[str, object], Body(openapi_examples=PROFILE_EXAMPLES)]) -> dict[str, object]:
    """Score a profile with the active model. Use GET /api/schema for the active input fields."""
    model = store.get().model
    return score_customer(validate_profile(profile, model.kind), model)


@app.post("/api/scenario", tags=["Customers"], response_model=ScenarioComparison,
          responses={409: {"description": "The scoring model has changed.", "model": ErrorMessage}})
def scenario(pair: Scenario) -> dict[str, object]:
    """Compare an original and edited profile using the same model version."""
    model = store.get().model
    if pair.model_version != model.version:
        raise HTTPException(409, "The active model changed. Rescore the original profile to compare a scenario.")
    before = score_customer(validate_profile(pair.original, model.kind), model)
    after = score_customer(validate_profile(pair.changed, model.kind), model)
    return {"before": before, "after": after, "delta": after["probability"] - before["probability"]}


@app.post("/api/train", tags=["Models"], response_model=WorkspaceReport, response_model_exclude_unset=True,
          responses={**UPLOAD_ERRORS, 409: {"description": "The workspace changed during training.", "model": ErrorMessage}},
          openapi_extra={"requestBody": {"required": False, "content": CSV_BODY}})
async def train(request: Request, demo: bool = False) -> dict[str, object]:
    """Train and select a model using the current portfolio, a labeled CSV, or a practice dataset."""
    workspace = store.get()
    kind = workspace.model.kind
    if demo:
        cohort = await run_in_threadpool(sample_records, kind, 240, 29, True)
        source = "practice"
    else:
        payload = await read_upload(request)
        if payload or request.headers.get("content-type", "").lower().startswith("text/csv"):
            cohort = (await run_in_threadpool(parse_upload, payload, kind=kind, require_outcome=True)).records
            source = "upload"
        else:
            cohort = workspace.customers
            source = "portfolio"
    try:
        model = await run_in_threadpool(train_model, cohort, source, kind)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    try:
        return await run_in_threadpool(lambda: metadata(store.activate(model, expected_workspace=workspace)))
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.post("/api/model/activate", tags=["Models"])
def activate_candidate() -> dict[str, object]:
    try:
        return metadata(store.activate_candidate())
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@app.post("/api/model/demo", tags=["Models"])
def use_demo_model() -> dict[str, object]:
    return metadata(store.use_demo_model())


@app.get("/api/portfolio.csv", tags=["Customers"], response_class=Response, responses=CSV_DOWNLOAD)
def portfolio_csv(query: Annotated[CustomerQuery, Query()]) -> Response:
    workspace = store.get()
    kind = workspace.model.kind
    return csv_response("churnlens-customer-scores.csv", [*csv_headers(kind).values(), *OUTPUT_HEADERS],
                        scored_rows(filtered_customers(workspace.customers, query), kind))


@app.get("/api/template.csv", tags=["Workspace"], response_class=Response, responses=CSV_DOWNLOAD)
def template(training: bool = False) -> Response:
    kind = store.get().model.kind
    if training:
        frame = sample_records(kind, 240, 29, True)
    else:
        frame = sample_records(kind, 3, 9301)
    return csv_response("churnlens-training.csv" if training else "churnlens-template.csv",
                        csv_headers(kind).values(), input_rows(frame, kind))


def batch_result(body: bytes, full: bool, version: str | None) -> Response | dict[str, object]:
    workspace = store.get()
    model = workspace.model
    if version and version != model.version:
        raise HTTPException(409, "The active model changed. Score the batch again to export matching results.")
    imported = parse_upload(body, use_outcome=False, kind=model.kind)
    scored = score_portfolio(imported.records, model)
    if full:
        headers = csv_headers(model.kind)
        by_row = dict(zip(scored["source_row"], scored_rows(scored, model.kind)))
        corrections = {entry["row"]: entry for entry in imported.issues}
        rows = ([row, *by_row[row], ""] if row in by_row else
                [row, corrections[row]["customer_id"], *([""] * (len(headers) + len(OUTPUT_HEADERS) - 1)),
                 corrections[row]["message"]]
                for row in [*by_row, *corrections])
        return csv_response("churnlens-batch-scores.csv", ["Source row", *headers.values(), *OUTPUT_HEADERS, "Issue"], rows)
    return {"scored": len(scored), "issue_count": len(imported.issues), "issues": imported.issues[:20],
            "rows": records(scored.head(100)), "model_version": model.version}


@app.post("/api/batch", tags=["Customers"], responses={**CSV_DOWNLOAD, **UPLOAD_ERRORS}, openapi_extra=CSV_UPLOAD, response_model=None)
async def batch(request: Request, csv: bool = False, version: str | None = None) -> Response | dict[str, object]:
    return await run_in_threadpool(batch_result, await read_upload(request), csv, version)


@app.get("/api/schema", tags=["Models"], response_model=list[ProfileFeature])
def schema() -> list[dict[str, object]]:
    """List the active input fields, supported values, and usual values used for missing inputs."""
    return feature_schema(store.get().model)


FRONTEND = ROOT / "frontend"
BUILD = FRONTEND / "dist"
if (BUILD / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=BUILD / "assets"), name="frontend-assets")


@app.get("/", include_in_schema=False)
def frontend() -> FileResponse:
    if not (BUILD / "index.html").exists():
        raise HTTPException(503, "Build the frontend with npm run build or open the Vite development server.")
    return FileResponse(BUILD / "index.html")


@app.get("/favicon.png", include_in_schema=False)
def favicon() -> FileResponse:
    return FileResponse(FRONTEND / "public" / "favicon.png", media_type="image/png")
