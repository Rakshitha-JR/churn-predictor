import json
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote

import joblib
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend import main
from backend.model import Model, score_portfolio
from backend.store import Store, Workspace


@pytest.fixture
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, engagement_model: Model,
           engagement_records: pd.DataFrame) -> Iterator[TestClient]:
    profiles = engagement_records.copy()
    profiles.loc[profiles.index[0], "customer_id"] = "Test/001?"
    scored = score_portfolio(profiles, engagement_model)
    joblib.dump(Workspace("Test customers", False, engagement_model, scored, [], "Ready"), tmp_path / "workspace.joblib")
    monkeypatch.setattr(main, "store", Store(tmp_path))
    with TestClient(main.app) as connection:
        yield connection


def test_reporting_and_customer_prediction(client: TestClient) -> None:
    assert client.get("/api/health").json() == {"status": "ok"}
    workspace = client.get("/api/workspace").json()
    summary = client.get("/api/dashboard/summary").json()
    assert summary["count"] == workspace["count"] == 600
    assert summary["distribution"] == workspace["distribution"]
    assert client.get("/api/playbook").json() == workspace["playbook"]
    assert client.get("/api/metrics").json() == workspace["model"]

    listed = client.get("/api/customers", params={"search": "test/", "page_size": 1})
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["rows"][0]["customer_id"] == "Test/001?"
    assert client.get("/api/customers/missing").status_code == 404
    detail = client.get("/api/customers/" + quote("Test/001?", safe="")).json()
    assert detail["score"]["probability"] == pytest.approx(listed.json()["rows"][0]["probability"])
    profile = detail["profile"]
    changed = {**profile, "logins_last_30d": 2, "contract_type": "annual"}
    prediction = client.post("/api/predict", json=changed)
    assert prediction.status_code == 200
    version = detail["score"]["model_version"]
    scenario = client.post("/api/scenario", json={"original": profile, "changed": changed, "model_version": version})
    assert scenario.status_code == 200
    assert scenario.json()["after"] == prediction.json()
    assert client.post("/api/predict", json={"monthly_fee": -1}).status_code == 422
    assert client.post("/api/scenario", json={"original": profile, "changed": changed, "model_version": "stale"}).status_code == 409


@pytest.mark.parametrize("header", ["churned", "cancelled_at", "Post churn revenue", "Churn risk (%)"])
def test_upload_rejects_outcome_columns_mapped_as_inputs(client: TestClient, header: str) -> None:
    mapping = json.dumps({"customer_id": 0, "monthly_fee": 1, "logins_last_30d": 2})
    response = client.post(
        "/api/upload", params={"kind": "engagement", "mapping": mapping},
        headers={"Content-Type": "text/csv"}, content=f"customer_id,monthly_revenue,{header}\nA,299,1\n",
    )
    assert response.status_code == 422
    assert "known before churn" in response.json()["detail"]
    assert client.get("/api/workspace").json()["count"] == 600


def test_upload_and_training_update_the_active_model(client: TestClient, demo_csv: Path) -> None:
    content = demo_csv.read_bytes()
    response = client.post("/api/upload/preview", content=content, headers={"Content-Type": "text/csv"})
    assert response.status_code == 200
    assert response.json()["row_count"] == 600
    uploaded = client.post("/api/upload", content=content, headers={"Content-Type": "text/csv"})
    assert uploaded.status_code == 200
    assert uploaded.json()["model"]["kind"] == "engagement"
    trained = client.post("/api/train")
    assert trained.status_code == 200
    metrics = client.get("/api/metrics").json()
    assert metrics["version"] == trained.json()["model"]["version"]
    assert metrics["version"] != uploaded.json()["model"]["version"]
    assert metrics["training_count"] + metrics["test_count"] == 600


def test_openapi_documents_csv_and_typed_responses(client: TestClient) -> None:
    assert client.get("/docs").status_code == 200
    paths = client.get("/openapi.json").json()["paths"]
    for path in ("/api/upload", "/api/upload/preview", "/api/upload/validate", "/api/batch"):
        body = paths[path]["post"]["requestBody"]
        assert body["required"]
        assert body["content"]["text/csv"]["schema"] == {"type": "string", "format": "binary"}
    assert not paths["/api/train"]["post"]["requestBody"]["required"]
    for path, model in (
        ("/api/customers/{customer_id}", "Assessment"),
        ("/api/metrics", "ModelReport"),
        ("/api/dashboard/summary", "DashboardSummary"),
        ("/api/playbook", "PlaybookReport"),
    ):
        response = paths[path]["get"]["responses"]["200"]
        assert response["content"]["application/json"]["schema"]["$ref"] == f"#/components/schemas/{model}"
