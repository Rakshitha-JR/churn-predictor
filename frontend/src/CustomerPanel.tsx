import { useEffect, useRef, useState } from "react";
import { api, currency, errorMessage, explanationMethods, precise, type Assessment, type Factor, type Feature } from "./api";
import { Icon, RiskBadge } from "./components";
import { LiveSimulator } from "./LiveSimulator";

function driverValue(factor: Factor) {
  return factor.key === "monthly_fee" ? currency(Number(factor.value)) : factor.value;
}

export function CustomerPanel({ id, features, close, openPrediction }: {
  id: string; features: Feature[]; close: () => void; openPrediction: (assessment: Assessment) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [assessment, setAssessment] = useState<Assessment>();
  const [error, setError] = useState("");

  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    closeButton.current?.focus();
    return () => { if (panel?.open) panel.close(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const encodedId = encodeURIComponent(id);
    const path = id === "." || id === ".." ? `/customer?customer_id=${encodedId}` : `/customers/${encodedId}`;
    api<Assessment>(path, { signal: controller.signal })
      .then(setAssessment)
      .catch((failure) => { if (!controller.signal.aborted) setError(errorMessage(failure)); });
    return () => controller.abort();
  }, [id]);

  function dismiss() {
    dialog.current?.close();
    close();
  }

  return <dialog ref={dialog} className="customer-panel" aria-labelledby="customer-panel-title"
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
    <article className="customer-panel-content">
      <header className="customer-panel-header">
        <span className="section-icon"><Icon name="people"/></span>
        <div><p>Customer details</p><h2 id="customer-panel-title">{id}</h2></div>
        <button ref={closeButton} type="button" className="button clear-button" onClick={dismiss}>Close</button>
      </header>
      {error ? <p className="form-message" role="alert">{error}</p> : assessment ? <>
        <div className="customer-panel-summary">
          <div><span>30-day churn probability</span><strong>{precise(assessment.score.probability)}</strong></div>
          <RiskBadge risk={assessment.score.risk}/>
        </div>
        <dl className="customer-panel-facts">
          <div><dt>Plan</dt><dd>{assessment.profile.plan || "—"}</dd></div>
          <div><dt>Monthly revenue</dt><dd>{currency(assessment.profile.monthly_fee)}</dd></div>
          <div><dt>Revenue at risk</dt><dd>{currency(assessment.score.revenue)}</dd></div>
        </dl>
        <details className="customer-simulator">
          <summary>What-if simulator</summary>
          <LiveSimulator baseline={assessment} features={features} compact/>
        </details>
        <section className="customer-panel-explanation">
          <h3>Why this customer has this score</h3>
          <p>{assessment.score.explanation}</p>
        </section>
        {!!assessment.score.top_drivers.length && <section className="customer-panel-drivers">
          <h3>Top risk drivers</h3>
          <ol>{assessment.score.top_drivers.map((factor) => <li key={factor.key}>
            <div><strong>{factor.label}</strong><span>{driverValue(factor)}{factor.estimated && " (estimated)"}</span></div>
            <span className="driver-impact">{factor.impact * 100 < 0.05 ? "<0.1 pp" : `+${(factor.impact * 100).toFixed(1)} pp`}</span>
          </li>)}</ol>
          <p className="train-explanation">{explanationMethods[assessment.score.explanation_method]} Changes are in percentage points.</p>
        </section>}
        <section className="customer-panel-action"><h3>Recommended retention action</h3><p>{assessment.score.action}</p></section>
        <footer className="customer-panel-footer"><button type="button" className="button primary"
          onClick={() => { dismiss(); openPrediction(assessment); }}>Open full prediction</button></footer>
      </> : <p className="batch-status" role="status">Loading customer details…</p>}
    </article>
  </dialog>;
}
