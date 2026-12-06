import { useEffect, useRef, useState } from "react";
import { api, bands, count, errorMessage, json, percent, precise, riskLabels, wholeCurrency,
  type Assessment, type Customers, type CustomerSort, type CustomerSortKey, type RiskThresholds, type Workspace } from "./api";
import { CustomerTable, Icon, IssueList } from "./components";
import { ImportPanel } from "./ImportPanel";
import { ChurnBreakdowns, RetentionCurve, RiskDistribution } from "./DashboardCharts";
import { RiskThresholdEditor } from "./RiskThresholdEditor";
import { CustomerPanel } from "./CustomerPanel";

const PAGE_SIZE = 10;
const defaultSort: CustomerSort = { key: "probability", direction: "desc" };
const initialFilter = { search: "", risk: "", plan: "", contract: "", page: 1, sort: defaultSort };
const months = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format;

function customerParams(filter: typeof initialFilter, segment: string | null) {
  const params = new URLSearchParams({ search: filter.search, risk: filter.risk, sort: filter.sort.key, direction: filter.sort.direction });
  if (filter.plan) params.set("plan", filter.plan.slice(5));
  if (filter.contract) params.set("contract_type", filter.contract);
  if (segment) params.set("segment", segment);
  return params;
}

export function Overview({ workspace, update, open, mode, segment }: {
  workspace: Workspace; update: (value: Workspace) => void; open: (assessment: Assessment) => void; segment: string | null;
  mode: "dashboard" | "customers" | "upload";
}) {
  const [listing, setListing] = useState<{ workspace: Workspace; filter: typeof initialFilter; data: Customers }>();
  const [filter, setFilter] = useState(initialFilter);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [listError, setListError] = useState("");
  const [importOpen, setImportOpen] = useState(mode === "upload");
  const [importBusy, setImportBusy] = useState(false);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [customer, setCustomer] = useState<{ id: string; trigger: HTMLButtonElement | null }>();
  const importButton = useRef<HTMLButtonElement>(null);
  const queueHeading = useRef<HTMLHeadingElement>(null);
  const rows = listing?.workspace === workspace && listing.filter === filter ? listing.data : undefined;

  useEffect(() => {
    if (mode === "upload") return;
    const controller = new AbortController();
    const params = customerParams(filter, segment);
    params.set("page", String(filter.page));
    setListError("");
    api<Customers>(`/customers?${params}`, { signal: controller.signal }).then((data) => {
      setListing({ workspace, filter, data });
    }).catch((failure) => {
      if (!controller.signal.aborted) setListError(errorMessage(failure));
    });
    return () => controller.abort();
  }, [filter, workspace, mode, segment]);

  useEffect(() => {
    if (segment) queueHeading.current?.focus();
  }, [segment]);

  function changeSort(key: CustomerSortKey) {
    setFilter((previous) => {
      let direction: CustomerSort["direction"] = key === "plan" || key === "customer_id" ? "asc" : "desc";
      if (previous.sort.key === key) direction = previous.sort.direction === "asc" ? "desc" : "asc";
      return { ...previous, page: 1, sort: { key, direction } };
    });
  }

  function closeCustomer() {
    setCustomer(undefined);
    customer?.trigger?.focus({ preventScroll: true });
  }

  function replacePortfolio(next: Workspace) {
    setFilter(initialFilter);
    update(next);
  }

  function closeImport() {
    setImportOpen(false);
    importButton.current?.focus();
  }

  async function loadDemo() {
    setImportOpen(false);
    setBusy("Training and scoring the demo portfolio…");
    setError("");
    try {
      replacePortfolio(await api<Workspace>("/demo", { method: "POST" }));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy("");
    }
  }

  async function saveThresholds(thresholds: RiskThresholds) {
    setSavingThresholds(true);
    try {
      const next = await api<Workspace>("/risk-thresholds", { ...json(thresholds), method: "PUT" });
      setFilter((previous) => ({ ...previous, page: 1 }));
      update(next);
    } finally {
      setSavingThresholds(false);
    }
  }

  const stats = workspace.dashboard;
  const metrics = [
    ["prediction", "violet", "Overall churn rate", stats.churn_rate === null ? "—" : precise(stats.churn_rate),
      stats.labeled_count ? `${count(stats.churned)} of ${count(stats.labeled_count)} labeled customers` : "No known churn outcomes"],
    ["alert", "rose", "High-risk customers", count(workspace.distribution.high), `${percent(workspace.distribution.high / workspace.count)} of scored customers`],
    ["money", "green", "Monthly revenue at risk", wholeCurrency(workspace.revenue), "Expected loss over the next 30 days"],
    ["history", "blue", "Average tenure", stats.average_tenure === null ? "—" : `${months(stats.average_tenure)} mo`,
      stats.known_tenure_count ? `Across ${count(stats.known_tenure_count)} customers` : "No recorded tenure"],
  ];

  return <section aria-labelledby="overview-title">
    <header className="page-heading overview-heading">
      <div><p className="snapshot-label" title={workspace.name}>{workspace.name}</p>
        <h1 id="overview-title">{{ dashboard: "Churn dashboard", customers: "Customers", upload: "Upload Data" }[mode]}</h1>
        <p>{{
          dashboard: "Track churn and prioritize customers for retention outreach.",
          customers: "Find scored customers, review their risk drivers, and export a list for outreach.",
          upload: "Import a customer CSV or load the built-in demo portfolio.",
        }[mode]}</p>
      </div>
      {mode !== "customers" && <div className="overview-actions">
        <a className="button hero-template" href="/api/template.csv">CSV template</a>
        <button className="button hero-secondary" type="button" disabled={!!busy || importBusy || savingThresholds} onClick={() => void loadDemo()}><Icon name="train"/>Load demo data</button>
        <button ref={importButton} className="button hero-primary" type="button" disabled={!!busy || savingThresholds}
          aria-expanded={importOpen} aria-controls={importOpen ? "import-panel" : undefined} onClick={() => {
            if (importOpen) document.getElementById("import-title")?.focus();
            else setImportOpen(true);
          }}><Icon name="upload"/>Import CSV</button>
      </div>}
    </header>
    {importOpen && <ImportPanel close={closeImport} setBusy={setImportBusy} complete={(next) => { replacePortfolio(next); closeImport(); }}/>}
    {(busy || error || !workspace.demo) && <div className="import-feedback" role={error ? "alert" : "status"}>
      <div>{error || busy || workspace.message}
        {!busy && !error && <>
          {!!(workspace.estimated_count || workspace.skipped_count) && <p className="import-quality-summary">
            {count(workspace.count)} scored · {count(workspace.skipped_count)} skipped · {count(workspace.estimated_count)} with estimated inputs
          </p>}
          <IssueList issues={workspace.issues} total={workspace.issue_count}/>
        </>}
      </div>
    </div>}
    {mode === "upload" && !importOpen && <div className="upload-actions">
      <a className="button secondary" href="#customers-view">Review scored customers</a>
    </div>}
    {mode === "dashboard" && <><dl className="overview-metrics">{metrics.map(([icon, color, label, value, note]) => <div key={label} className="card overview-stat">
      <dt><span className={`metric-icon ${color}`}><Icon name={icon}/></span>{label}</dt><dd><strong>{value}</strong><span>{note}</span></dd>
    </div>)}</dl>
    <div className="dashboard-charts">
      <div className="overview-charts">
        <RiskDistribution scores={stats.risk_scores}/>
        <RiskThresholdEditor workspace={workspace} disabled={!!busy || importOpen} saving={savingThresholds} save={saveThresholds}/>
      </div>
      <ChurnBreakdowns stats={stats}/>
      <RetentionCurve cohorts={stats.retention_by_tenure}/>
    </div></>}
    {mode !== "upload" && <section className="card overview-queue" aria-labelledby="retention-queue-title">
      <header className="batch-results-header">
        <div><h2 id="retention-queue-title" ref={queueHeading} tabIndex={-1}>Retention queue</h2><p>Select a customer to see their risk drivers and recommended action.</p></div>
        <a className="button secondary" href={`/api/portfolio.csv?${customerParams(filter, segment)}`}><Icon name="download"/>Export filtered CSV</a>
      </header>
      {segment && <div className="queue-segment">
        <strong>{workspace.playbook.segments.find(({ key }) => key === segment)?.label ?? "Selected segment"}</strong>
        <a href={`#${mode}-view`}>Clear segment</a>
      </div>}
      <div className="queue-filters">
        <label className="field">Customer ID<input value={filter.search} type="search" placeholder="Search CUST-00001" onChange={(event) => setFilter({ ...filter, search: event.target.value, page: 1 })}/></label>
        <label className="field">Risk level<select value={filter.risk} onChange={(event) => setFilter({ ...filter, risk: event.target.value, page: 1 })}>
          <option value="">All risk levels</option>{bands.map((risk) => <option value={risk} key={risk}>{riskLabels[risk]}</option>)}
        </select></label>
        <label className="field">Plan<select value={filter.plan} onChange={(event) => setFilter({ ...filter, plan: event.target.value, page: 1 })}>
          <option value="">All plans</option>{workspace.plans.map(({ plan }) => <option key={plan} value={`plan:${plan}`}>{plan || "No plan"}</option>)}
        </select></label>
        <label className="field">Contract type<select value={filter.contract} onChange={(event) => setFilter({ ...filter, contract: event.target.value, page: 1 })}>
          <option value="">All contracts</option><option value="monthly">Monthly</option><option value="annual">Annual</option>
        </select></label>
      </div>
      {listError ? <p className="form-message" role="alert">{listError}</p> : rows ? <>
        <CustomerTable rows={rows.rows} open={(id, trigger) => setCustomer({ id, trigger })} sort={filter.sort} changeSort={changeSort}/>
        <div className="queue-pagination">
          <p role="status">{rows.total ? `${count((filter.page - 1) * PAGE_SIZE + 1)}–${count(Math.min(filter.page * PAGE_SIZE, rows.total))} of ${count(rows.total)} customers` : "0 customers"}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="button secondary" disabled={filter.page === 1} onClick={() => setFilter({ ...filter, page: filter.page - 1 })}>Previous</button>
            <button type="button" className="button secondary" disabled={filter.page * PAGE_SIZE >= rows.total} onClick={() => setFilter({ ...filter, page: filter.page + 1 })}>Next</button>
          </div>
        </div>
      </> : <p role="status">Loading customers…</p>}
    </section>}
    {customer && <CustomerPanel key={customer.id} id={customer.id} features={workspace.features} close={closeCustomer} openPrediction={open}/>}
  </section>;
}
