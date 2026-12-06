import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { count, type ExplanationMethod, type ImportanceReport } from "./api";

const signed = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2, signDisplay: "exceptZero" }).format;
const magnitude = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format;
const axis = { tickLine: false, axisLine: false, tick: { fill: "var(--muted)", fontSize: 12 } };

export function FeatureImportance({ report, method }: { report: ImportanceReport | null; method: ExplanationMethod }) {
  return <section className="card feature-importance-card" aria-labelledby="importance-title">
    <h2 id="importance-title">Global feature importance</h2>
    {report ? <ImportanceContent report={report} method={method}/> : <p className="train-explanation train-baseline">Train or load a model to see feature importance.</p>}
  </section>;
}

function ImportanceContent({ report, method }: { report: ImportanceReport; method: ExplanationMethod }) {
  const heldout = report.method === "heldout_permutation";
  const unit = heldout ? "ROC-AUC points" : "percentage points";
  const measure = heldout ? "Mean drop in ROC-AUC" : "Mean absolute change in churn probability";
  const format = heldout ? signed : magnitude;
  const fallbackDescription = method === "tree_path" ? "Effects reflect the decision-tree splits those customers followed."
    : "Each feature is replaced with its typical training value for this comparison.";
  const chart = report.features.map((feature) => ({ ...feature, points: feature.value * 100,
    shortLabel: feature.label.length > 24 ? `${feature.label.slice(0, 23)}…` : feature.label }));
  return <>
    <p className="train-explanation train-baseline">{heldout
      ? `Permutation importance on ${count(report.rows)} held-out customers. Shuffling a feature measures how much the model’s ROC-AUC changes.`
      : `Prediction sensitivity across ${count(report.rows)} scored customers. ${fallbackDescription}`}</p>
    <div className="importance-plot" style={{ height: Math.max(200, chart.length * 34 + 36) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chart} layout="vertical" margin={{ top: 8, right: 18, bottom: 0, left: 2 }}>
          <CartesianGrid horizontal={false} stroke="var(--line)"/>
          <YAxis {...axis} type="category" dataKey="shortLabel" width={156} interval={0}/>
          <XAxis {...axis} type="number" domain={[Math.min(0, ...chart.map((entry) => entry.points)), Math.max(.1, ...chart.map((entry) => entry.points))]}
            tickFormatter={format} tickCount={5}/>
          <ReferenceLine x={0} stroke="var(--chart-reference)"/>
          <Tooltip cursor={{ fill: "var(--surface-muted)" }} labelFormatter={(_label, payload) => payload[0]?.payload.label}
            formatter={(value, _name, item) => {
              const std = item.payload.std;
              return [`${format(Number(value))}${std === null ? "" : ` ± ${magnitude(std * 100)}`} ${unit}`, measure];
            }}/>
          <Bar dataKey="points" stroke="none" maxBarSize={20} isAnimationActive={false}>
            {chart.map(({ key, points }) => <Cell key={key} fill={points < 0 ? "var(--chart-amber)" : "var(--chart-violet)"}/>)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
    <p className="importance-axis">{measure} ({unit})</p>
    <details className="csv-guide">
      <summary>Feature importance values</summary>
      <div className="table-region importance-values"><table className="results-table">
        <thead><tr><th scope="col">Feature</th><th scope="col">{measure}</th>{heldout && <th scope="col">Standard deviation</th>}</tr></thead>
        <tbody>{chart.map(({ key, label, points, std }) => <tr key={key}><th scope="row">{label}</th><td>{format(points)}</td>
          {heldout && <td>{magnitude((std ?? 0) * 100)}</td>}</tr>)}</tbody>
      </table></div>
    </details>
  </>;
}
