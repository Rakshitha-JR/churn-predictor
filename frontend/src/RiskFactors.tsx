import type { CSSProperties } from "react";
import { currency, explanationMethods, type Score } from "./api";

export function RiskFactors({ score }: { score: Score }) {
  const max = Math.abs(score.factors[0]?.impact ?? 0);
  if (!max) return <p className="train-explanation">The model found no input that changed its base score for this profile.</p>;
  return <><ul className="risk-factors">
    {score.factors.map(({ key, label, value, impact, estimated }) => <li className={`factor-row${impact < 0 ? " lower" : ""}`} key={key}>
      <div><span className="factor-name">{label}</span><span className="factor-value">{key === "monthly_fee" ? currency(Number(value)) : value}{estimated && " (estimated)"}</span></div>
      <span className="factor-impact">{impact > 0 ? "Raises risk" : "Lowers risk"}</span>
      <span className="factor-meter" aria-hidden="true" style={{ "--impact-width": `${Math.abs(impact) / max * 100}%` } as CSSProperties}/>
    </li>)}
  </ul><p className="train-explanation train-baseline">{explanationMethods[score.explanation_method]}</p></>;
}
