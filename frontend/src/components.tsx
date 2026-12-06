import type { ReactNode } from "react";
import { count, currency, precise, riskLabels, type CustomerRow, type CustomerSort, type CustomerSortKey, type Issue, type Risk } from "./api";

const icons: Record<string, ReactNode> = {
  brand: <><circle cx="10.4" cy="10.4" r="6.4"/><path d="m15.1 15.1 4.9 4.9M6.8 11.1l2-2 2.1 2.1 2.8-3"/></>,
  dashboard: <><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></>,
  prediction: <path d="M4 19V5m0 14h16M8 14l4-4 3 3 5-6"/>,
  batch: <><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16m-10 0v9m-6-4h16"/></>,
  train: <path d="M9 4h6m-5 0v6l-5 8a1 1 0 0 0 1 2h12a1 1 0 0 0 1-2l-5-8V4M8 15h8"/>,
  insights: <path d="M4 19V5m0 14h16M8 15v-3m5 3V8m5 7v-5"/>,
  playbook: <path d="M12 7c-2-2-5-3-9-2v14c4-1 7 0 9 2 2-2 5-3 9-2V5c-4-1-7 0-9 2Zm0 0v14"/>,
  moon: <path d="M20.9 13.35A9 9 0 1 1 10.65 3.1 7 7 0 0 0 20.9 13.35Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42"/></>,
  upload: <path d="M12 15V4m-4 4 4-4 4 4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>,
  download: <path d="M12 4v11m-4-4 4 4 4-4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>,
  people: <><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m1-15a3 3 0 0 1 0 6m2 2a5 5 0 0 1 3 5v2"/></>,
  alert: <path d="M10.3 4.4 2.8 17.6a1.6 1.6 0 0 0 1.4 2.4h15.6a1.6 1.6 0 0 0 1.4-2.4L13.4 4.4a1.8 1.8 0 0 0-3.1 0ZM12 9v4m0 3h.01"/>,
  money: <path d="M6 5h12M6 9h12M9 5a4 4 0 1 1 0 8H6l8 7"/>,
  history: <><circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/></>,
  shield: <path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10zM9 12l2 2 4-4"/>,
};

export function Icon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>;
}

export function RiskBadge({ risk }: { risk: Risk }) {
  return <span className={`risk-badge ${risk}`}>{riskLabels[risk]}</span>;
}

export function IssueList({ issues, total }: { issues: Issue[]; total: number }) {
  if (!total) return null;
  return <details className="csv-guide">
    <summary>CSV issues ({count(total)})</summary>
    <ul>{issues.map(({ row, message, customer_id }) => <li key={row}>Row {row}{customer_id && ` · ${customer_id}`}. {message}</li>)}</ul>
    {total > issues.length && <p>Showing the first {count(issues.length)} issues.</p>}
  </details>;
}

function SortHeader({ label, column, sort, change }: {
  label: string; column: CustomerSortKey; sort?: CustomerSort; change?: (key: CustomerSortKey) => void;
}) {
  const direction = sort?.key === column ? sort.direction : undefined;
  return <th scope="col" aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}>
    {change ? <button type="button" className="sort-heading" onClick={() => change(column)}>
      {label}<span className="sort-indicator" data-direction={direction} aria-hidden="true"/>
    </button> : label}
  </th>;
}

export function CustomerTable({ rows, open, batch = false, sort, changeSort }: {
  rows: CustomerRow[];
  open: (id: string, trigger: HTMLButtonElement | null) => void;
  batch?: boolean;
  sort?: CustomerSort;
  changeSort?: (column: CustomerSortKey) => void;
}) {
  const sortProps = { sort, change: changeSort };
  return <div className="table-region" tabIndex={0} role="region" aria-label="Customer risk scores">
    <table className="results-table queue-table">
      <thead><tr>
        <SortHeader label="Customer" column="customer_id" {...sortProps}/>
        <SortHeader label="Plan" column="plan" {...sortProps}/>
        <SortHeader label="Churn probability" column="probability" {...sortProps}/>
        <SortHeader label="Risk tier" column="risk" {...sortProps}/>
        <SortHeader label="Monthly revenue" column="monthly_fee" {...sortProps}/>
        <SortHeader label="Revenue at risk" column="revenue" {...sortProps}/>
        <th scope="col">Top risk drivers</th>
        {batch && <><th scope="col">Retention action</th><th scope="col">Review</th></>}
      </tr></thead>
      <tbody>{rows.map((row) => <tr key={row.customer_id} className={batch ? undefined : "customer-row"}
        onClick={batch ? undefined : (event) => open(row.customer_id, event.currentTarget.querySelector("button"))}>
        <th scope="row">{batch ? row.customer_id : <button type="button" className="queue-open customer-link" aria-haspopup="dialog" aria-label={`Open profile for ${row.customer_id}`}
          onClick={(event) => { event.stopPropagation(); open(row.customer_id, event.currentTarget); }}>{row.customer_id}</button>}</th>
        <td>{row.plan || "—"}</td>
        <td className="queue-number"><strong>{precise(row.probability)}</strong></td><td><RiskBadge risk={row.risk}/></td>
        <td className="queue-number">{currency(row.monthly_fee)}</td><td className="queue-number">{currency(row.revenue)}</td>
        <td className="queue-drivers">{row.drivers.length ? <ul>{row.drivers.map((driver) => <li key={driver}>{driver}</li>)}</ul>
          : <span className="table-detail">No upward drivers</span>}</td>
        {batch && <td>{row.action}</td>}
        {batch && <td><button type="button" className="queue-open" aria-label={`Open profile for ${row.customer_id}`}
          onClick={(event) => open(row.customer_id, event.currentTarget)}>Open profile</button></td>}
      </tr>)}
      {!rows.length && <tr><td colSpan={batch ? 9 : 7}>No customers match these filters.</td></tr>}</tbody>
    </table>
  </div>;
}
