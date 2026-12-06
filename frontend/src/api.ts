export type Risk = "low" | "moderate" | "high";
export type RiskThresholds = { low: number; high: number };
export type ProfileKind = "activity" | "engagement";

export interface Profile {
  customer_id: string;
  plan: string;
  monthly_fee: number;
  signup_date?: string | null;
  [key: string]: string | number | null | undefined;
}

export type Feature = {
  key: string;
  label: string;
  choices: string[];
  step: number;
  max: number | null;
  required: boolean;
  training_max: number | null;
  typical: number | string;
};

export interface Factor {
  key: Feature["key"];
  label: string;
  value: string | number;
  impact: number;
  estimated: boolean;
}

export type ExplanationMethod = "coefficients" | "feature_replacement" | "tree_path";
export const explanationMethods: Record<ExplanationMethod, string> = {
  coefficients: "Logistic Regression coefficients measure each input’s effect compared with its typical training value.",
  feature_replacement: "Each driver compares the score with the score after replacing that input with its typical training value.",
  tree_path: "Each driver reflects how a split along this customer’s decision-tree path changes the score.",
};

export interface Score {
  probability: number;
  risk: Risk;
  factors: Factor[];
  outside_range: string[];
  revenue: number;
  action: string;
  model_version: string;
  estimated_inputs: string[];
  top_drivers: Factor[];
  explanation: string;
  explanation_method: ExplanationMethod;
}

export interface CustomerRow {
  customer_id: string;
  plan: string;
  days_since_activity?: number | null;
  probability: number;
  risk: Risk;
  monthly_fee: number;
  revenue: number;
  driver: string;
  drivers: string[];
  action: string;
}

export type CustomerSortKey = "customer_id" | "plan" | "probability" | "risk" | "monthly_fee" | "revenue";
export type CustomerSort = { key: CustomerSortKey; direction: "asc" | "desc" };

export interface Issue {
  row: number;
  customer_id: string;
  message: string;
}

export type Algorithm = "decision_tree" | "logistic_regression" | "gradient_boosting";

export interface HoldoutMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  auc: number;
  baseline_accuracy: number;
}

export type ModelResult = {
  algorithm: Exclude<Algorithm, "decision_tree">;
  cv_auc: number;
  cv_auc_std: number;
  metrics: HoldoutMetrics & { f1: number; confusion_matrix: [[number, number], [number, number]]; roc_curve: [number, number][] };
};

export type ImportanceReport = {
  method: "heldout_permutation" | "portfolio_effect";
  rows: number;
  features: { key: string; label: string; value: number; std: number | null }[];
};

export interface Model {
  source: string;
  version: string;
  training_count: number;
  test_count: number;
  training_churn_rate: number;
  threshold: number;
  low_cutoff: number;
  risk_thresholds: RiskThresholds;
  kind: ProfileKind;
  algorithm: Algorithm;
  cv_folds: number | null;
  comparison: ModelResult[] | null;
  feature_importance: ImportanceReport | null;
  explanation_method: ExplanationMethod;
  metrics: HoldoutMetrics;
}

export interface Workspace {
  name: string;
  demo: boolean;
  count: number;
  average_risk: number;
  revenue: number;
  distribution: Record<Risk, number>;
  history: { month: string; rate: number; lost: number; added: number }[];
  plans: { plan: string; customers: number; share: number }[];
  model: Model;
  candidate: Model | null;
  message: string;
  issues: Issue[];
  issue_count: number;
  skipped_count: number;
  estimated_count: number;
  features: Feature[];
  dashboard: DashboardStats;
  playbook: PlaybookSummary;
}

export interface PlaybookSegment {
  key: string;
  label: string;
  description: string;
  action: string;
  count: number;
  high_count: number;
  revenue_at_risk: number;
}

export interface PlaybookSummary {
  segments: PlaybookSegment[];
  count: number;
  revenue_at_risk: number;
}

export type ChurnGroup = { label: string; count: number; churned: number; rate: number };
export interface DashboardStats {
  labeled_count: number;
  churned: number;
  churn_rate: number | null;
  average_tenure: number | null;
  known_tenure_count: number;
  risk_scores: { label: string; count: number }[];
  churn_by_plan: ChurnGroup[];
  plan_group_count: number;
  churn_by_contract: ChurnGroup[];
  retention_by_tenure: { label: string; count: number; rate: number | null }[];
}

export type ColumnMapping = Record<string, number>;
export type UploadPreview = {
  headers: string[];
  rows: { row: number; cells: string[] }[];
  row_count: number;
  short_rows: number;
  extra_rows: number;
  kind: ProfileKind;
  schemas: Record<ProfileKind, { fields: { key: string; label: string; required: boolean }[]; suggested: ColumnMapping }>;
};
export type UploadQuality = {
  count: number;
  issue_count: number;
  issues: Issue[];
  skipped_count: number;
  estimated_count: number;
  labeled_count: number;
  trainable: boolean;
};

export type Assessment = { profile: Profile; score: Score };
export type Comparison = { before: Score; after: Score; delta: number };
export type Customers = { total: number; rows: CustomerRow[] };
export type Batch = { scored: number; issue_count: number; issues: Issue[]; rows: (CustomerRow & Profile)[]; model_version: string };

function errorDetail(payload: unknown): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const { detail } = payload;
    if (typeof detail === "string" && detail) return detail;
    if (Array.isArray(detail)) {
      const messages = detail.flatMap((issue: unknown) => {
        if (!issue || typeof issue !== "object" || !("msg" in issue) || typeof issue.msg !== "string") return [];
        const field: unknown = "loc" in issue && Array.isArray(issue.loc) ? issue.loc.at(-1) : undefined;
        return [typeof field === "string" ? `${field} · ${issue.msg}` : issue.msg];
      });
      if (messages.length) return messages.join(" ");
    }
  }
  return "Churnlens could not complete the request.";
}

export async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch("/api" + path, init);
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => undefined);
    throw new Error(errorDetail(payload));
  }
  return response;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const payload: unknown = await (await request(path, init)).json();
  // Successful payloads use the FastAPI response contract associated with the route.
  return payload as T;
}

export function json(data: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}

export function fileUpload(file: Blob): RequestInit {
  return { method: "POST", headers: { "Content-Type": "text/csv" }, body: file };
}

export const errorMessage = (error: unknown) => error instanceof Error ? error.message : "Churnlens could not complete the request.";
export const count = new Intl.NumberFormat("en-IN").format;
export const percent = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 }).format;
export const precise = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 2 }).format;
export const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format;
export const wholeCurrency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format;
export const bands: Risk[] = ["high", "moderate", "low"];
export const riskLabels = { high: "High risk", moderate: "Medium risk", low: "Low risk" };
export const modelNames: Record<string, string> = { demo: "Demo-trained model", portfolio: "Portfolio-trained model", practice: "Practice model", upload: "Uploaded-data model" };
export const algorithmNames: Record<Algorithm, string> = {
  decision_tree: "Decision tree", logistic_regression: "Logistic Regression", gradient_boosting: "Gradient Boosting",
};
