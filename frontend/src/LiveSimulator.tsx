import { useEffect, useId, useMemo, useState } from "react";
import { api, currency, errorMessage, json, precise, riskLabels, type Assessment, type Comparison,
  type Feature, type Profile } from "./api";
import { RiskFactors } from "./RiskFactors";

const UPDATE_DELAY_MS = 150;
const priority = ["discount_active", "contract_type", "support_tickets_last_90d", "support_tickets", "logins_last_30d", "days_since_activity"];
const switches: Record<string, { label: string; on: string; off: string; states: Record<string, string> }> = {
  discount_active: { label: "Discount active", on: "True", off: "False", states: { True: "On", False: "Off" } },
  contract_type: { label: "Annual contract", on: "annual", off: "monthly", states: { annual: "Annual", monthly: "Monthly" } },
};

type Values = Record<string, string>;
type Outcome = { profile: Profile; comparison: Comparison } | { profile: Profile; error: string };

function prepareScenario(original: Profile, features: Feature[], values: Values) {
  const profile = { ...original };
  let edited = false;
  for (const feature of features) {
    const raw = values[feature.key];
    let value: string | number | null = null;
    if (raw === "") {
      if (feature.required) return { error: `Enter ${feature.label.toLowerCase()} to score the scenario.` };
    } else if (feature.choices.length) {
      value = raw;
    } else {
      value = Number(raw);
      if (!Number.isFinite(value) || value < 0 || value > (feature.max ?? Number.MAX_SAFE_INTEGER)
          || (feature.step === 1 && !Number.isInteger(value))) {
        return { error: `Enter a valid value for ${feature.label.toLowerCase()} to score the scenario.` };
      }
    }
    if (value !== (original[feature.key] ?? null)) edited = true;
    profile[feature.key] = value;
  }
  return { profile: edited ? profile : undefined };
}

function priorityIndex(key: string) {
  const index = priority.indexOf(key);
  return index < 0 ? priority.length : index;
}

function ScenarioControl({ feature, value, original, change }: {
  feature: Feature; value: string; original: string; change: (value: string) => void;
}) {
  const id = useId();
  const toggle = switches[feature.key];
  if (toggle && feature.choices.includes(toggle.on) && feature.choices.includes(toggle.off)) {
    return <label className="scenario-toggle">
      <span className="scenario-control-label">{toggle.label}<small>Original: {toggle.states[original] ?? "Unknown"}</small></span>
      <span className="scenario-toggle-value">
        <span aria-hidden="true">{toggle.states[value] ?? "Unknown"}</span>
        <input className="sr-only" type="checkbox" role="switch" aria-label={toggle.label} checked={value === toggle.on}
          onChange={(event) => change(event.currentTarget.checked ? toggle.on : toggle.off)}/>
        <span className="scenario-switch-track" aria-hidden="true"/>
      </span>
    </label>;
  }
  if (feature.choices.length) {
    return <label className="field scenario-select">
      <span className="scenario-control-label">{feature.label}<small>Original: {original || "Unknown"}</small></span>
      <select value={value} onChange={(event) => change(event.currentTarget.value)}>
        <option value="">Unknown</option>{feature.choices.map((choice) => <option key={choice}>{choice}</option>)}
      </select>
    </label>;
  }

  const allowedMax = feature.max ?? Number.MAX_SAFE_INTEGER;
  const amount = value === "" ? Number(feature.typical) : Number(value);
  const sliderMax = Math.min(allowedMax, Math.max(feature.step, feature.training_max ?? 0, Number(original),
    Number.isFinite(amount) && amount <= allowedMax ? amount : 0));
  const sliderValue = Number.isFinite(amount) ? Math.min(sliderMax, Math.max(0, amount)) : 0;
  return <div className="scenario-slider">
    <div className="scenario-slider-header">
      <label htmlFor={id} className="scenario-control-label">{feature.label}<small>Original: {original || "Unknown"}</small></label>
      <input type="number" aria-label={`${feature.label} value`} value={value} min={0} max={allowedMax}
        step={feature.step} placeholder="Unknown" onChange={(event) => change(event.currentTarget.value)}/>
    </div>
    <input id={id} type="range" min={0} max={sliderMax} step={feature.step} value={sliderValue}
      onChange={(event) => change(event.currentTarget.value)}/>
  </div>;
}

function deltaText(points: number) {
  if (points === 0) return "No change in estimated churn risk.";
  if (Math.abs(points) < .005) return "Estimated risk changed by less than 0.01 percentage points.";
  return `${Math.abs(points).toFixed(2)} percentage points ${points > 0 ? "higher" : "lower"} than the original.`;
}

export function LiveSimulator({ baseline, features, compact = false }: { baseline: Assessment; features: Feature[]; compact?: boolean }) {
  const originalValues = useMemo(() => Object.fromEntries(features.map(({ key }) => [key, String(baseline.profile[key] ?? "")])),
    [baseline.profile, features]);
  const ordered = useMemo(() => [...features].sort((first, second) => priorityIndex(first.key) - priorityIndex(second.key)), [features]);
  const [values, setValues] = useState<Values>(originalValues);
  const [outcome, setOutcome] = useState<Outcome>();
  const scenario = useMemo(() => prepareScenario(baseline.profile, features, values), [baseline.profile, features, values]);
  const changed = scenario.profile;

  useEffect(() => {
    if (!changed) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api<Comparison>("/scenario", { ...json({ original: baseline.profile, changed, model_version: baseline.score.model_version }),
        signal: controller.signal })
        .then((comparison) => { if (!controller.signal.aborted) setOutcome({ profile: changed, comparison }); })
        .catch((error) => { if (!controller.signal.aborted) setOutcome({ profile: changed, error: errorMessage(error) }); });
    }, UPDATE_DELAY_MS);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [baseline, changed]);

  const current = outcome && changed === outcome.profile ? outcome : undefined;
  const comparison = current && "comparison" in current ? current.comparison : undefined;
  const error = scenario.error ?? (current && "error" in current ? current.error : undefined);
  const after = comparison?.after ?? (!changed && !scenario.error ? baseline.score : undefined);
  const points = (comparison?.delta ?? 0) * 100;
  const direction = !comparison || Math.abs(points) < .005 ? "same" : points > 0 ? "up" : "down";
  const edited = features.some(({ key }) => values[key] !== originalValues[key]);

  return <div className={`live-scenario${compact ? " live-scenario-compact" : ""}`}>
    <section className="scenario-comparison" aria-label="Live churn comparison">
      <dl className="scenario-scores">
        {([["Original risk", baseline.score], ["Scenario risk", after]] as const).map(([label, score]) => <div key={label}>
          <dt>{label}</dt><dd><strong>{score ? precise(score.probability) : "—"}</strong>{score && <span>{riskLabels[score.risk]}</span>}</dd>
        </div>)}
      </dl>
      <p className="scenario-delta" data-direction={direction} role="status">
        {after ? deltaText(points) : error ? "Scenario estimate unavailable." : "Updating estimate…"}
        {comparison && <span className="sr-only"> Scenario probability {precise(comparison.after.probability)}.</span>}
      </p>
      <div className="customer-revenue"><span>Estimated monthly loss, original</span><strong>{currency(baseline.score.revenue)}</strong></div>
      <div className="customer-revenue"><span>Estimated monthly loss, scenario</span><strong>{after ? currency(after.revenue) : "—"}</strong></div>
    </section>
    <section className="scenario-inputs" aria-label="Scenario inputs">
      <div className="scenario-inputs-heading"><h3>Scenario inputs</h3><button type="button" className="button clear-button" disabled={!edited}
        onClick={() => { setValues(originalValues); setOutcome(undefined); }}>Reset inputs</button></div>
      {error && <p className="form-message scenario-error" role="alert">{error}</p>}
      <div className="scenario-controls">
        {ordered.map((feature) => <ScenarioControl key={feature.key} feature={feature} value={values[feature.key]} original={originalValues[feature.key]}
          change={(value) => setValues((previous) => ({ ...previous, [feature.key]: value }))}/>)}
      </div>
      {!!comparison?.after.outside_range.length && <p className="range-note">Outside the training range: {comparison.after.outside_range.join(", ")}.</p>}
      {!!comparison?.after.estimated_inputs.length && <p className="range-note">Estimated missing inputs: {comparison.after.estimated_inputs.join(", ")}.</p>}
      {!compact && comparison && <div className="scenario-factors"><h3>What drives the scenario score</h3><RiskFactors score={comparison.after}/></div>}
      <p className="train-explanation scenario-note">Scenario inputs stay separate from the customer profile. The estimate reflects the model’s response to those inputs.</p>
    </section>
  </div>;
}
