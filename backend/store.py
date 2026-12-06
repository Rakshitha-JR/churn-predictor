"""Local persistence for the current portfolio and trained model."""

import os
from dataclasses import dataclass, replace
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import RLock
from uuid import uuid4

import joblib
import pandas as pd

from .domain import DEMO_SIZE, MIN_OUTCOMES, Import, ImportIssue, ProfileKind, RiskThresholds, demo_records, sample_records, with_demo_outcomes
from .model import ALGORITHM_NAMES, Model, restore_feature_importance, score_portfolio, train_model

ROOT = Path(__file__).resolve().parent.parent


def training_summary(model: Model) -> str:
    return (f"{ALGORITHM_NAMES[model.algorithm]} selected by {model.cv_folds}-fold cross-validation and saved. "
            f"Evaluated on {model.test_count:,} held-out customers.")


def with_thresholds(model: Model, thresholds: RiskThresholds) -> Model:
    if model.risk_thresholds == thresholds:
        return model
    return replace(model, version=uuid4().hex, risk_thresholds=thresholds)


@dataclass
class Workspace:
    name: str
    demo: bool
    model: Model
    customers: pd.DataFrame
    issues: list[ImportIssue]
    message: str
    candidate: Model | None = None


class Store:
    def __init__(self, directory: Path) -> None:
        self._path = directory / "workspace.joblib"
        self._lock = RLock()
        self._workspace: Workspace | None = None
        self._fallback: dict[ProfileKind, Model] = {}

    def get(self) -> Workspace:
        with self._lock:
            if self._workspace is None:
                if self._path.exists():
                    self._workspace = joblib.load(self._path)
                    workspace = self._workspace
                    if workspace.demo and workspace.customers["outcome"].isna().all():
                        workspace = self._commit(replace(workspace, customers=with_demo_outcomes(workspace.customers)))
                    if workspace.demo and workspace.model.source == "demo" and workspace.model.pipeline is None:
                        return self.activate(self._demo_model(workspace.model.kind))
                    if "drivers" not in workspace.customers:
                        workspace = self._commit(replace(workspace, customers=score_portfolio(workspace.customers, workspace.model)))
                    if workspace.model.feature_importance is None:
                        model = restore_feature_importance(workspace.model, workspace.customers)
                        self._commit(replace(workspace, model=model))
                else:
                    return self.load_demo()
            return self._workspace

    def _commit(self, workspace: Workspace) -> Workspace:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=self._path.parent, suffix=".joblib", delete=False) as handle:
            temporary = Path(handle.name)
        try:
            joblib.dump(workspace, temporary, compress=3)
            os.replace(temporary, self._path)
        finally:
            temporary.unlink(missing_ok=True)
        self._workspace = workspace
        return workspace

    def _demo_model(self, kind: ProfileKind = "activity") -> Model:
        if kind not in self._fallback:
            size = DEMO_SIZE if kind == "activity" else 5000
            self._fallback[kind] = train_model(sample_records(kind, size, 631, labeled=True), "demo", kind)
        return self._fallback[kind]

    def load_demo(self) -> Workspace:
        with self._lock:
            self._fallback.pop("activity", None)
            model = self._demo_model()
            if self._workspace is not None:
                model = with_thresholds(model, self._workspace.model.risk_thresholds)
            scored = score_portfolio(with_demo_outcomes(demo_records(DEMO_SIZE, 9301)), model)
            return self._commit(Workspace(
                "Demo workspace", True, model, scored, [],
                training_summary(model),
            ))

    def import_portfolio(self, imported: Import, name: str) -> Workspace:
        with self._lock:
            current = self.get()
            if imported.trainable:
                model = train_model(imported.records, "portfolio", imported.kind)
                message = training_summary(model)
            else:
                use_current = current.model.kind == imported.kind and current.model.source != "portfolio"
                model = current.model if use_current else self._demo_model(imported.kind)
                source = "active" if use_current else "matching demo-trained"
                message = f"Scored with the {source} model. Automatic training requires at least {MIN_OUTCOMES} Yes and {MIN_OUTCOMES} No outcomes."
            model = with_thresholds(model, current.model.risk_thresholds)
            return self._commit(Workspace(
                name, False, model, score_portfolio(imported.records, model), imported.issues, message,
            ))

    def activate(self, model: Model, expected_workspace: Workspace | None = None) -> Workspace:
        with self._lock:
            workspace = self.get()
            if expected_workspace is not None and workspace is not expected_workspace:
                raise ValueError("The portfolio or active model changed during training. Start training again for this workspace.")
            if workspace.model.kind != model.kind:
                raise ValueError("Choose a model trained with the current portfolio's fields.")
            model = with_thresholds(model, workspace.model.risk_thresholds)
            model = restore_feature_importance(model, workspace.customers)
            message = training_summary(model) if model.comparison else "The active model was updated and the portfolio was rescored."
            return self._commit(Workspace(
                workspace.name, workspace.demo, model, score_portfolio(workspace.customers, model),
                workspace.issues, message, workspace.candidate,
            ))

    def update_risk_thresholds(self, thresholds: RiskThresholds) -> Workspace:
        with self._lock:
            workspace = self.get()
            model = with_thresholds(workspace.model, thresholds)
            if model is workspace.model:
                return workspace
            return self._commit(replace(workspace, model=model, customers=score_portfolio(workspace.customers, model)))

    def activate_candidate(self) -> Workspace:
        with self._lock:
            candidate = self.get().candidate
            if candidate is None:
                raise ValueError("Train a model before activating it.")
            return self.activate(candidate)

    def use_demo_model(self) -> Workspace:
        with self._lock:
            return self.activate(self._demo_model(self.get().model.kind))


store = Store(Path(os.environ.get("CHURNLENS_DATA_DIR", ROOT / "local-data")))
