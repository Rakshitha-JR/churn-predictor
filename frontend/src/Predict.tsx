import { useEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { api, currency, errorMessage, json, modelNames, precise, type Assessment,
  type Feature, type Profile, type Score } from "./api";
import { Icon, RiskBadge } from "./components";
import { LiveSimulator } from "./LiveSimulator";
import { RiskFactors } from "./RiskFactors";

function readProfile(form: HTMLFormElement, features: Feature[]): Profile {
  const inputs = new FormData(form);
  const value = (key: string) => String(inputs.get(key) ?? "");
  const profile: Profile = {
    customer_id: value("customer_id").trim(),
    plan: value("plan").trim(),
    monthly_fee: Number(value("monthly_fee")),
    signup_date: value("signup_date") || null,
  };
  for (const { key, choices } of features) {
    if (key === "monthly_fee") continue;
    const entered = value(key);
    profile[key] = entered ? (choices.length ? entered : Number(entered)) : null;
  }
  return profile;
}

function FeatureFields({ features, defaults }: { features: Feature[]; defaults?: Profile }) {
  return <div className="form-grid">
    {features.map(({ key, label, choices, step, max, required }) => <label key={key} className="field">
      {label}
      {choices.length ? <select name={key} defaultValue={defaults?.[key] ?? ""} required={required}>
        <option value="">{required ? "Select an option" : "Unknown"}</option>
        {choices.map((choice) => <option key={choice}>{choice}</option>)}
      </select> : <input name={key} type="number" defaultValue={defaults?.[key] ?? ""} min={0} max={max ?? Number.MAX_SAFE_INTEGER}
        step={step} required={required} placeholder={required ? undefined : "Unknown"}/>}
    </label>)}
  </div>;
}

function Simulator({ baseline, features, close }: { baseline: Assessment; features: Feature[]; close: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.scrollIntoView({ block: "start" });
  }, []);

  return <section className="card scenario-panel" id="scenario-panel" aria-labelledby="scenario-title">
    <header className="batch-results-header"><div><h2 ref={title} id="scenario-title" tabIndex={-1}>What-if simulator</h2>
      <p>Adjust the inputs to see the model update the customer?s churn estimate.</p></div>
      <button type="button" className="button clear-button" onClick={close}>Close simulator</button>
    </header>
    <LiveSimulator baseline={baseline} features={features}/>
  </section>;
}

export function Predict({ features, initial, source }: {
  features: Feature[]; initial: Assessment | null; source: string;
}) {
  const [assessment, setAssessment] = useState(initial);
  const [defaults, setDefaults] = useState(initial?.profile);
  const [formKey, setFormKey] = useState(0);
  const [scenario, setScenario] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const result = useRef<HTMLHeadingElement>(null);
  const launch = useRef<HTMLButtonElement>(null);
  const score = assessment?.score;

  async function submit(profile: Profile, load = false) {
    setBusy(true);
    setError("");
    setScenario(false);
    try {
      const score = await api<Score>("/predict", json(profile));
      if (load) {
        setDefaults(profile);
        setFormKey((current) => current + 1);
      }
      setAssessment({ profile, score });
      if (matchMedia("(max-width: 51rem)").matches) result.current?.scrollIntoView({ block: "start" });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function sample() {
    setBusy(true);
    try {
      await submit(await api<Profile>("/sample"), true);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(readProfile(event.currentTarget, features));
  }

  return <section aria-labelledby="prediction-title">
    <header className="page-heading">
      <div><h1 id="prediction-title">Customer churn prediction</h1><p>Estimate the chance one customer cancels in the next 30 days.</p></div>
      <button type="button" className="button secondary" disabled={busy} onClick={() => void sample()}>Load example</button>
    </header>
    <div className="prediction-grid">
      <section className="card profile-card"><header className="card-header"><span className="section-icon"><Icon name="people"/></span>
        <div><h2>Customer details</h2><p>Use data from the last 30 days.</p></div></header>
        <form key={formKey} onSubmit={handleSubmit} onInput={() => { setAssessment(null); setScenario(false); setError(""); }}>
          <fieldset disabled={busy}>
            <div className="form-grid profile-context">
              <label className="field">Customer ID (optional)<input name="customer_id" maxLength={256} defaultValue={defaults?.customer_id}/></label>
              <label className="field">Plan (optional)<input name="plan" maxLength={256} defaultValue={defaults?.plan}/></label>
            </div>
            {defaults?.signup_date && <input type="hidden" name="signup_date" value={defaults.signup_date}/>}
            <FeatureFields features={features} defaults={defaults}/>
            <div className="form-actions"><button type="submit" className="button primary">{busy ? "Scoring…" : "Predict churn"}</button>
              <button type="button" className="button clear-button" onClick={() => {
                setDefaults(undefined); setAssessment(null); setScenario(false); setError(""); setFormKey((current) => current + 1);
              }}>Clear profile</button>
            </div>
          </fieldset>
          {error && <p className="form-message" role="alert">{error}</p>}
        </form>
      </section>
      <section className="card result-card"><header className="card-header"><span className="section-icon"><Icon name="prediction"/></span>
        <div><h2 ref={result} tabIndex={-1}>Risk assessment</h2><p>Estimated cancellation risk and contributing factors.</p></div></header>
        {score && assessment ? <>
          {assessment.profile.customer_id && <p className="result-customer">{assessment.profile.customer_id}{assessment.profile.plan && ` · ${assessment.profile.plan}`}</p>}
          {assessment.profile.signup_date && <p className="train-explanation train-baseline">Signed up {assessment.profile.signup_date}</p>}
          <div className="score-panel" data-risk={score.risk}>
            <div className="score-label"><span className="score-caption">30-day churn risk</span><RiskBadge risk={score.risk}/></div>
            <div className="gauge" style={{ "--gauge-angle": `${score.probability * 360}deg` } as CSSProperties}><span>{precise(score.probability)}</span></div>
          </div>
          {!!score.outside_range.length && <p className="range-note">Outside the training range: {score.outside_range.join(", ")}.</p>}
          {!!score.estimated_inputs.length && <p className="range-note">Estimated missing inputs: {score.estimated_inputs.join(", ")}.</p>}
          <div className="customer-revenue"><span>Monthly revenue at risk</span><strong>{currency(score.revenue)}</strong></div>
          <div className="next-step"><span>Recommended retention action</span><strong>{score.action}</strong></div>
          <div className="factor-heading"><h3>Key risk factors</h3><span>Relative impact</span></div><RiskFactors score={score}/>
          <p className="train-explanation train-baseline">Scored with the <strong>{modelNames[source].toLowerCase()}</strong>.</p>
          <button ref={launch} type="button" className="button secondary scenario-launch" aria-controls="scenario-panel" aria-expanded={scenario}
            onClick={() => setScenario(true)}>Open what-if simulator</button>
        </> : <div className="result-empty"><span className="empty-icon"><Icon name="insights"/></span><strong>Ready to predict</strong>
          <p>Enter the customer’s details and select Predict churn to see their risk and the factors driving it.</p></div>}
      </section>
    </div>
    {scenario && assessment && <Simulator baseline={assessment} features={features} close={() => { setScenario(false); launch.current?.focus(); }}/>}
  </section>;
}
