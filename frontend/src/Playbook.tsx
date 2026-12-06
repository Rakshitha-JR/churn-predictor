import { useState } from "react";
import { count, wholeCurrency, type PlaybookSummary } from "./api";
import { Icon } from "./components";

export function Playbook({ summary }: { summary: PlaybookSummary }) {
  const [retained, setRetained] = useState(25);
  const savings = (revenue: number) => wholeCurrency(revenue * retained / 100);

  return <section aria-labelledby="playbook-title">
    <header className="page-heading overview-heading">
      <div><h1 id="playbook-title">Retention playbook</h1><p>Plan outreach for customers at Medium or High risk.</p></div>
    </header>
    {summary.segments.length ? <>
      <section className="card playbook-scenario" aria-labelledby="playbook-scenario-title">
        <div>
          <h2 id="playbook-scenario-title">Revenue saved estimate</h2>
          <p id="playbook-formula">The estimate applies the retention rate to expected monthly revenue loss. It assumes the customers retained have the same average bill and churn risk as their segment.</p>
          <div className="playbook-slider">
            <label htmlFor="playbook-retained">Share of each segment retained</label>
            <span aria-hidden="true">{retained}%</span>
            <input id="playbook-retained" type="range" min={0} max={100} value={retained}
              aria-valuetext={`${retained}%`} aria-describedby="playbook-formula"
              onChange={(event) => setRetained(event.target.valueAsNumber)}/>
          </div>
        </div>
        <dl className="playbook-total">
          <div><dt>Estimated monthly savings</dt><dd><output htmlFor="playbook-retained">{savings(summary.revenue_at_risk)}</output></dd></div>
          <div><dt>Monthly revenue at risk</dt><dd>{wholeCurrency(summary.revenue_at_risk)}</dd></div>
          <div><dt>Customers across all segments</dt><dd>{count(summary.count)}</dd></div>
        </dl>
      </section>
      <header className="playbook-segments-heading"><h2>Outreach segments</h2><p>Each customer goes into the first matching segment using recorded data.</p></header>
      <div className="playbook-grid">
        {summary.segments.map((segment) => <article className="card playbook-segment" key={segment.key}>
          <header className="card-header"><span className="section-icon"><Icon name="people"/></span>
            <div><h2>{segment.label}</h2><p>{segment.description}</p></div>
          </header>
          <p className="playbook-recommendation"><strong>Recommended action</strong>{segment.action}</p>
          <dl className="playbook-segment-metrics">
            <div><dt>Customers</dt><dd>{count(segment.count)}</dd><dd className="playbook-high-count">{count(segment.high_count)} High risk</dd></div>
            <div><dt>Monthly revenue at risk</dt><dd>{wholeCurrency(segment.revenue_at_risk)}</dd></div>
            <div><dt>Est. monthly savings</dt><dd>{savings(segment.revenue_at_risk)}</dd></div>
          </dl>
          <a className="button secondary" href={`#customers-view?segment=${encodeURIComponent(segment.key)}`}
            aria-label={`Review customers in ${segment.label}`}>Review customers</a>
        </article>)}
      </div>
    </> : <section className="card" aria-labelledby="playbook-empty-title">
      <header className="card-header"><span className="section-icon"><Icon name="people"/></span>
        <div><h2 id="playbook-empty-title">No customers at Medium or High risk</h2><p>Review the current risk thresholds on the dashboard.</p></div>
      </header>
      <a className="button secondary" href="#dashboard-view">Open dashboard</a>
    </section>}
  </section>;
}
