"""Public API response schemas for scoring, reporting, and workspace updates."""

from typing import Literal

from pydantic import BaseModel, Field

from .domain import Customer, EngagementCustomer, ProfileKind, RiskThresholds

Risk = Literal["low", "moderate", "high"]
TrainedAlgorithm = Literal["logistic_regression", "gradient_boosting"]
ExplanationMethod = Literal["coefficients", "feature_replacement", "tree_path"]


class ErrorMessage(BaseModel):
    detail: str


class RiskFactor(BaseModel):
    key: str
    label: str
    value: str | int | float
    impact: float
    estimated: bool


class Prediction(BaseModel):
    probability: float = Field(ge=0, le=1, description="Estimated probability of churn in the next 30 days.")
    risk: Risk
    revenue: float = Field(description="Expected monthly revenue loss in INR.")
    factors: list[RiskFactor]
    outside_range: list[str]
    action: str
    model_version: str
    estimated_inputs: list[str]
    top_drivers: list[RiskFactor]
    explanation: str
    explanation_method: ExplanationMethod


class Assessment(BaseModel):
    profile: Customer | EngagementCustomer
    score: Prediction


class ScenarioComparison(BaseModel):
    before: Prediction
    after: Prediction
    delta: float = Field(description="Scenario probability minus baseline probability, on a 0 to 1 probability scale.")


class CustomerRow(BaseModel):
    customer_id: str
    plan: str
    days_since_activity: int | None = None
    probability: float
    risk: Risk
    monthly_fee: float
    revenue: float
    driver: str
    drivers: list[str]
    action: str


class CustomerResults(BaseModel):
    total: int
    rows: list[CustomerRow]


class HoldoutMetrics(BaseModel):
    accuracy: float
    auc: float
    precision: float
    recall: float
    baseline_accuracy: float
    f1: float | None = None
    confusion_matrix: tuple[tuple[int, int], tuple[int, int]] | None = None
    roc_curve: list[tuple[float, float]] | None = None


class ModelResult(BaseModel):
    algorithm: TrainedAlgorithm
    cv_auc: float
    cv_auc_std: float
    metrics: HoldoutMetrics


class FeatureImportance(BaseModel):
    key: str
    label: str
    value: float
    std: float | None


class ImportanceReport(BaseModel):
    method: Literal["heldout_permutation", "portfolio_effect"]
    rows: int
    features: list[FeatureImportance]


class ModelReport(BaseModel):
    source: str
    version: str
    algorithm: TrainedAlgorithm | Literal["decision_tree"]
    kind: ProfileKind
    training_count: int
    test_count: int
    training_churn_rate: float
    threshold: float = Field(description="Fixed classification threshold used for holdout metrics.")
    low_cutoff: float
    risk_thresholds: RiskThresholds
    cv_folds: int | None
    metrics: HoldoutMetrics
    comparison: list[ModelResult] | None
    feature_importance: ImportanceReport | None
    explanation_method: ExplanationMethod


class RiskDistribution(BaseModel):
    low: int
    moderate: int
    high: int


class PortfolioTotals(BaseModel):
    count: int
    average_risk: float
    revenue: float = Field(description="Expected monthly revenue loss in INR across the portfolio.")
    distribution: RiskDistribution


class LabeledCount(BaseModel):
    label: str
    count: int


class ChurnGroup(LabeledCount):
    churned: int
    rate: float


class TenureCohort(LabeledCount):
    rate: float | None


class DashboardStats(BaseModel):
    labeled_count: int
    churned: int
    churn_rate: float | None
    average_tenure: float | None
    known_tenure_count: int
    risk_scores: list[LabeledCount]
    churn_by_plan: list[ChurnGroup]
    plan_group_count: int
    churn_by_contract: list[ChurnGroup]
    retention_by_tenure: list[TenureCohort]


class DashboardSummary(PortfolioTotals, DashboardStats):
    risk_thresholds: RiskThresholds


class PlaybookSegment(BaseModel):
    key: str
    label: str
    description: str
    action: str
    count: int
    high_count: int
    revenue_at_risk: float


class PlaybookReport(BaseModel):
    count: int
    segments: list[PlaybookSegment]
    revenue_at_risk: float = Field(description="Expected monthly revenue loss in INR for Medium- and High-risk customers.")


class PlanSummary(BaseModel):
    plan: str
    customers: int
    high: int
    share: float


class MonthSummary(BaseModel):
    month: str
    rate: float
    lost: int
    added: int


class ImportIssue(BaseModel):
    row: int
    customer_id: str
    message: str
    skipped: bool = True


class ProfileFeature(BaseModel):
    key: str
    label: str
    choices: list[str]
    step: float
    max: int | None
    required: bool
    training_max: float | None
    typical: str | int | float


class WorkspaceReport(PortfolioTotals):
    name: str
    demo: bool
    message: str
    issue_count: int
    issues: list[ImportIssue]
    skipped_count: int
    estimated_count: int
    model: ModelReport
    candidate: ModelReport | None
    history: list[MonthSummary]
    plans: list[PlanSummary]
    features: list[ProfileFeature]
    dashboard: DashboardStats
    playbook: PlaybookReport
