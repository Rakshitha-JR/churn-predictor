import { lazy, Suspense, useState } from "react";
import { algorithmNames, api, bands, count, errorMessage, explanationMethods, fileUpload, modelNames, percent, request, riskLabels,
  type Batch, type Model, type Profile, type Risk, type Workspace } from "./api";
import { CustomerTable, Icon, IssueList } from "./components";

const ModelEvaluation = lazy(async () => ({ default: (await import("./ModelEvaluation")).ModelEvaluation }));
const FeatureImportance = lazy(async () => ({ default: (await import("./FeatureImportance")).FeatureImportance }));

export function BatchView({ open }: { open: (profile: Profile) => void }) {
  const [report, setReport] = useState<Batch>();
  const [source, setSource] = useState<Blob>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"all" | Risk>("all");
  const [error, setError] = useState("");

  async function score(load: () => Promise<Blob>, label: string) {
    setBusy(true);
    setError("");
    try {
      const body = await load();
      setReport(await api<Batch>("/batch", fileUpload(body)));
      setSource(body);
      setName(label);
      setFilter("all");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    if (!source || !report) return;
    setBusy(true);
    setError("");
    try {
      const response = await request(`/batch?csv=true&version=${encodeURIComponent(report.model_version)}`, fileUpload(source));
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "churnlens-batch-scores.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  const rows = report?.rows.filter((row) => filter === "all" || row.risk === filter) ?? [];
  return <section aria-labelledby="batch-title">
    <header className="page-heading"><div><h1 id="batch-title">Batch scoring</h1><p>Score customer records from a CSV to find who to review first.</p></div></header>
    <section className="card batch-upload">
      <header className="card-header"><span className="section-icon"><Icon name="batch"/></span>
        <div><h2>Upload customer data</h2><p>Use the CSV template with one row per customer.</p></div></header>
      <div className="upload-controls">
        <label className="field">Customer CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void score(async () => file, file.name);
        }}/></label>
        <div className="upload-actions"><a className="button secondary" href="/api/template.csv">Download template</a>
          <button type="button" className="button clear-button" disabled={busy} onClick={() => void score(
            async () => (await request("/template.csv")).blob(), "Example profiles",
          )}>Try example data</button></div>
      </div>
      {busy && <p className="batch-status" role="status">Processing customer scores…</p>}
      {error && <p className="form-message" role="alert">{error}</p>}
    </section>
    {report && <section className="card batch-results">
      <header className="batch-results-header"><div><h2>Retention priority</h2><p>{name}</p></div>
        <div className="upload-actions"><button type="button" className="button clear-button" disabled={busy} onClick={() => {
          setReport(undefined); setSource(undefined); setError("");
        }}>Clear results</button>
          <button type="button" className="button primary" disabled={busy} onClick={() => void download()}>Download results</button></div>
      </header>
      <dl className="batch-totals"><div><dt>Customers scored</dt><dd>{count(report.scored)}</dd></div>
        <div><dt>Rows to fix</dt><dd>{count(report.issue_count)}</dd></div></dl>
      <div className="batch-controls">
        <label className="batch-filter">Risk level<select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
          <option value="all">All risk levels</option>{bands.map((risk) => <option key={risk} value={risk}>{riskLabels[risk]}</option>)}
        </select></label>
        <p>{report.scored > report.rows.length ? `Preview of the ${report.rows.length} highest scores. The download contains all rows.` : `${count(rows.length)} matching customers`}</p>
      </div>
      <CustomerTable batch rows={rows} open={(id) => {
        const row = report.rows.find((entry) => entry.customer_id === id);
        if (row) open(row);
      }}/>
      <IssueList issues={report.issues} total={report.issue_count}/>
    </section>}
  </section>;
}

export function TrainView({ workspace, update }: { workspace: Workspace; update: (next: Workspace) => void }) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const candidate = workspace.candidate;

  async function run(path: string, pending: string, upload?: File) {
    setBusy(pending);
    setError("");
    setMessage("");
    try {
      const next = await api<Workspace>(path, upload ? fileUpload(upload) : { method: "POST" });
      update(next);
      setMessage(next.message);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy("");
    }
  }

  return <section aria-labelledby="train-title">
    <header className="page-heading"><div><h1 id="train-title">Train a churn model</h1><p>Compare Logistic Regression and Gradient Boosting on labeled outcomes.</p></div></header>
    <div className="training-layout">
      <section className="card training-upload">
        <header className="card-header"><span className="section-icon"><Icon name="train"/></span>
          <div><h2>Choose training data</h2><p>Include at least three Yes and three No outcomes in Churned next month.</p></div>
        </header>
        <div className="train-data-actions">
          <button type="button" className="button secondary" disabled={!!busy} onClick={() => void run(
            "/train?demo=true", "Comparing both models on practice records…",
          )}>Train on practice data</button>
          <a className="button clear-button" href="/api/template.csv?training=true">Download practice CSV</a>
        </div>
        <label className="field">Labeled customer CSV<input type="file" accept=".csv,text/csv" disabled={!!busy}
          onChange={(event) => { setFile(event.currentTarget.files?.[0]); setError(""); }}/></label>
        <div className="train-form-actions"><button type="button" className="button primary" disabled={!file || !!busy}
          onClick={() => void run("/train", "Cross-validating Logistic Regression and Gradient Boosting…", file)}>Train and compare</button></div>
        {(busy || message) && <p className="batch-status" role="status">{busy || message}</p>}
        {error && <p className="form-message" role="alert">{error}</p>}
      </section>
      <section className="card training-result">
        <h2>Active model</h2>
        <p className="train-explanation">Churnlens saves the model with the highest average cross-validation ROC-AUC and rescores the portfolio.</p>
        <div className="active-training-model"><span>{modelNames[workspace.model.source]}</span><strong>{algorithmNames[workspace.model.algorithm]}</strong>
          <p>Used for the portfolio, individual predictions, and CSV batches.</p>
          <button type="button" className="button secondary" disabled={!!busy || workspace.model.source === "demo"}
            onClick={() => void run("/model/demo", "Rescoring the portfolio with the demo model…")}>Use demo model</button>
          {candidate && candidate.version !== workspace.model.version && <button type="button" className="button secondary" disabled={!!busy}
            onClick={() => void run("/model/activate", "Rescoring the portfolio…")}>Use previously staged model</button>}
        </div>
      </section>
    </div>
    <Suspense fallback={<p className="batch-status" role="status">Loading evaluation…</p>}><ModelEvaluation model={workspace.model}/></Suspense>
  </section>;
}

export function Insights({ model }: { model: Model }) {
  const source = model.source === "demo" ? `A separate cohort of ${count(model.training_count + model.test_count)} simulated customers.`
    : model.source === "portfolio" ? "Known outcomes from the portfolio CSV. The overview also scores rows used for training."
    : model.source === "practice" ? "Synthetic practice records." : "Labeled customer outcomes from the training CSV.";
  return <section aria-labelledby="insights-title">
    <header className="page-heading"><div><h1 id="insights-title">Model insights</h1><p>See what drives churn scores and how the active model was evaluated.</p></div></header>
    <Suspense fallback={<p className="batch-status" role="status">Loading feature importance…</p>}>
      <FeatureImportance report={model.feature_importance} method={model.explanation_method}/>
    </Suspense>
    <Suspense fallback={<p className="batch-status" role="status">Loading evaluation…</p>}><ModelEvaluation model={model}/></Suspense>
    <div className="insights-layout">
      <section className="card insights-card"><h2>Training data</h2><p>{source}</p>
        <dl className="training-details"><div><dt>Training customers</dt><dd>{count(model.training_count)}</dd></div>
          <div><dt>Held-out customers</dt><dd>{count(model.test_count)}</dd></div>
          <div><dt>Training churn rate</dt><dd>{percent(model.training_churn_rate)}</dd></div>
          <div><dt>Target</dt><dd>Cancellation within 30 days</dd></div></dl>
      </section>
      <section className="card insights-card"><h2>Reading a prediction</h2>
        <p>The score estimates cancellation within 30 days. {explanationMethods[model.explanation_method]}</p>
        <div className="thresholds"><span className="risk-badge low">Low &lt; {percent(model.risk_thresholds.low)}</span>
          <span className="risk-badge moderate">Medium {percent(model.risk_thresholds.low)} to &lt; {percent(model.risk_thresholds.high)}</span>
          <span className="risk-badge high">High ≥ {percent(model.risk_thresholds.high)}</span></div>
      </section>
    </div>
  </section>;
}
