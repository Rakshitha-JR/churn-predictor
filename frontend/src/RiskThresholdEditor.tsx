import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { errorMessage, type RiskThresholds, type Workspace } from "./api";
import { RiskBreakdown } from "./DashboardCharts";

const inputPercent = (value: number) => String(Number((value * 100).toPrecision(12)));

export function RiskThresholdEditor({ workspace, disabled, saving, save }: {
  workspace: Workspace;
  disabled: boolean;
  saving: boolean;
  save: (thresholds: RiskThresholds) => Promise<void>;
}) {
  const thresholds = workspace.model.risk_thresholds;
  const [low, setLow] = useState(inputPercent(thresholds.low));
  const [high, setHigh] = useState(inputPercent(thresholds.high));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setLow(inputPercent(thresholds.low));
    setHigh(inputPercent(thresholds.high));
  }, [thresholds.low, thresholds.high]);

  function clearFeedback() {
    setError("");
    setMessage("");
  }

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    const mediumStart = Number(low);
    const highStart = Number(high);
    if (!low || !high || !Number.isFinite(mediumStart) || !Number.isFinite(highStart)
        || mediumStart < 0 || highStart > 100 || mediumStart >= highStart) {
      setError("Enter percentages from 0 to 100. Medium risk must start below high risk.");
      return;
    }
    try {
      await save({ low: mediumStart / 100, high: highStart / 100 });
      setMessage("Risk thresholds saved.");
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return <section className="card dashboard-chart risk-threshold-card" aria-labelledby="risk-tier-title">
    <header><h2 id="risk-tier-title">Risk tiers</h2><p>Set the minimum score for Medium and High risk.</p></header>
    <RiskBreakdown workspace={workspace}/>
    <form onSubmit={(event) => void apply(event)}>
      <div className="risk-threshold-fields">
        <label className="field">Medium starts at<span className="threshold-amount"><input type="number" min="0" max="100" step="any" required value={low}
          disabled={disabled || saving} onChange={(event) => { setLow(event.target.value); clearFeedback(); }}/><span aria-hidden="true">%</span></span></label>
        <label className="field">High starts at<span className="threshold-amount"><input type="number" min="0" max="100" step="any" required value={high}
          disabled={disabled || saving} onChange={(event) => { setHigh(event.target.value); clearFeedback(); }}/><span aria-hidden="true">%</span></span></label>
      </div>
      <div className="threshold-actions"><button className="button secondary" type="submit" disabled={disabled || saving}>{saving ? "Saving…" : "Apply thresholds"}</button>
        {message && <span className="train-explanation" role="status">{message}</span>}</div>
      {error && <p className="form-message" role="alert">{error}</p>}
    </form>
  </section>;
}
