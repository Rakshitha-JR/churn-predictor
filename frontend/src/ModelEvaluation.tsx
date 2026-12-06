import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { algorithmNames, count, percent, type Model, type ModelResult } from "./api";

const colors: Record<ModelResult["algorithm"], string> = { logistic_regression: "var(--chart-violet)", gradient_boosting: "var(--chart-green)" };
const auc = (value: number) => value.toFixed(3);

function ConfusionMatrix({ result }: { result: ModelResult }) {
  return <div className="confusion-matrix">
    <table>
      <caption>{algorithmNames[result.algorithm]}</caption>
      <thead><tr><th scope="col">Actual outcome</th><th scope="col">Predicted stay</th><th scope="col">Predicted churn</th></tr></thead>
      <tbody>{result.metrics.confusion_matrix.map((row, index) => <tr key={index}>
        <th scope="row">{index === 0 ? "Stayed" : "Churned"}</th>
        {row.map((value, column) => <td className={index === column ? "matrix-correct" : undefined} key={column}>{count(value)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function Roc({ results }: { results: ModelResult[] }) {
  const series = results.map(({ algorithm, metrics }) => ({ algorithm, points: metrics.roc_curve.map(([fpr, tpr]) => ({ fpr, tpr })) }));
  return <section className="card evaluation-chart" aria-labelledby="roc-title">
    <h2 id="roc-title">ROC curve</h2>
    <p className="train-explanation">True-positive rate against false-positive rate across thresholds.</p>
    <div className="roc-plot" role="img" aria-label="Holdout ROC curves for Logistic Regression and Gradient Boosting">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart margin={{ top: 14, right: 22, bottom: 22, left: 7 }} accessibilityLayer={false}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 4"/>
          <XAxis type="number" dataKey="fpr" domain={[0, 1]} ticks={[0, .25, .5, .75, 1]} tickFormatter={percent}
            tick={{ fill: "var(--muted)", fontSize: 12 }} tickLine={false} label={{ value: "False-positive rate", position: "insideBottom", offset: -12, fontSize: 12 }}/>
          <YAxis type="number" dataKey="tpr" domain={[0, 1]} ticks={[0, .25, .5, .75, 1]} tickFormatter={percent}
            tick={{ fill: "var(--muted)", fontSize: 12 }} tickLine={false} width={66}
            label={{ value: "True-positive rate", angle: -90, position: "insideLeft", fontSize: 12 }}/>
          <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--chart-reference)" strokeDasharray="5 5"/>
          {series.map(({ algorithm, points }) => <Line key={algorithm} data={points} dataKey="tpr" name={algorithmNames[algorithm]}
            type="linear" dot={false} isAnimationActive={false} stroke={colors[algorithm]} strokeWidth={2.5}/>)}
        </LineChart>
      </ResponsiveContainer>
    </div>
    <ul className="roc-legend">
      {results.map(({ algorithm }) => <li key={algorithm}><span style={{ background: colors[algorithm] }} aria-hidden="true"/>{algorithmNames[algorithm]}</li>)}
      <li><span className="roc-reference" aria-hidden="true"/>Random baseline</li>
    </ul>
  </section>;
}

export function ModelEvaluation({ model }: { model: Model }) {
  const results = model.comparison;
  if (!results?.length) return <section className="card legacy-evaluation">
    <h2>Saved model performance</h2>
    <p className="train-explanation">Train both models to see the cross-validation comparison, confusion matrices, and ROC curves.</p>
    <dl className="metric-grid">
      <div><dt>Holdout ROC-AUC</dt><dd><strong>{auc(model.metrics.auc)}</strong></dd></div>
      <div><dt>Precision</dt><dd><strong>{percent(model.metrics.precision)}</strong></dd></div>
      <div><dt>Recall</dt><dd><strong>{percent(model.metrics.recall)}</strong></dd></div>
      <div><dt>Accuracy</dt><dd><strong>{percent(model.metrics.accuracy)}</strong></dd></div>
    </dl>
  </section>;

  return <div className="evaluation-report">
    <section className="card">
      <header className="batch-results-header">
        <div><h2>Model comparison</h2><p>Selected by mean ROC-AUC across {model.cv_folds} stratified training folds.</p></div>
        <span className="evaluation-saved">{algorithmNames[model.algorithm]} saved</span>
      </header>
      <div className="table-region evaluation-table" role="region" aria-label="Cross-validation and held-out metrics" tabIndex={0}>
        <table className="results-table">
          <thead><tr><th scope="col">Algorithm</th><th scope="col">CV ROC-AUC</th><th scope="col">Test ROC-AUC</th><th scope="col">Precision</th>
            <th scope="col">Recall</th><th scope="col">F1</th></tr></thead>
          <tbody>{results.map(({ algorithm, cv_auc, cv_auc_std, metrics }) => <tr key={algorithm} className={algorithm === model.algorithm ? "evaluation-winner" : undefined}>
            <th scope="row">{algorithmNames[algorithm]}{algorithm === model.algorithm && <span className="table-detail">Selected</span>}</th>
            <td>{auc(cv_auc)} ± {auc(cv_auc_std)}</td><td>{auc(metrics.auc)}</td><td>{percent(metrics.precision)}</td>
            <td>{percent(metrics.recall)}</td><td>{percent(metrics.f1)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="train-explanation train-baseline">CV ROC-AUC shows mean ± standard deviation. Both models use the same {count(model.test_count)} held-out customers. Precision, recall, and F1 use a {percent(model.threshold)} churn threshold.</p>
    </section>
    <div className="evaluation-visuals">
      <Roc results={results}/>
      <section className="card" aria-labelledby="matrix-title">
        <h2 id="matrix-title">Confusion matrices</h2>
        <p className="train-explanation">Actual and predicted outcomes on the holdout set.</p>
        {results.map((result) => <ConfusionMatrix key={result.algorithm} result={result}/>)}
      </section>
    </div>
  </div>;
}
