import { Area, AreaChart, Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { bands, count, percent, precise, riskLabels, type ChurnGroup, type DashboardStats, type Workspace } from "./api";

const axis = { tickLine: false, axisLine: false, tick: { fill: "var(--muted)", fontSize: 12 } };
const grid = "var(--line)";

export function RiskDistribution({ scores }: { scores: DashboardStats["risk_scores"] }) {
  return <section className="card dashboard-chart" aria-labelledby="score-distribution-title">
    <header><h2 id="score-distribution-title">Risk score distribution</h2><p>Customers grouped by their 30-day churn probability.</p></header>
    <div className="dashboard-plot">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={scores} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={grid}/>
          <XAxis {...axis} dataKey="label" minTickGap={10}/>
          <YAxis {...axis} width={52} allowDecimals={false} tickFormatter={count}/>
          <Tooltip formatter={(value) => [count(Number(value)), "Customers"]} cursor={{ fill: "var(--surface-muted)" }}/>
          <Bar dataKey="count" name="Customers" fill="var(--chart-violet)" stroke="none" radius={[5, 5, 0, 0]} isAnimationActive={false}/>
        </BarChart>
      </ResponsiveContainer>
    </div>
  </section>;
}

export function RiskBreakdown({ workspace }: { workspace: Workspace }) {
  const { low, high } = workspace.model.risk_thresholds;
  const ranges = { high: `≥ ${precise(high)}`, moderate: `${precise(low)} to < ${precise(high)}`, low: `< ${precise(low)}` };
  return <dl className="dashboard-tier-breakdown">{bands.map((risk) => <div key={risk}>
    <dt><span className={`risk-dot ${risk}`} aria-hidden="true"/><span>{riskLabels[risk]}</span></dt>
    <dd className="tier-range">{ranges[risk]}</dd><dd className="tier-count">{count(workspace.distribution[risk])}</dd>
  </div>)}</dl>;
}

function RateBreakdown({ groups, title, note, empty, fill, maximum }: {
  groups: ChurnGroup[]; title: string; note: string; empty: string; fill: string; maximum: number;
}) {
  return <section className="card dashboard-chart" aria-label={title}>
    <header><h2>{title}</h2><p>{note}</p></header>
    {groups.length ? <div style={{ height: Math.max(130, groups.length * 35 + 34) }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={groups} layout="vertical" margin={{ top: 6, right: 45, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={false} stroke={grid}/>
          <XAxis {...axis} type="number" domain={[0, maximum]} tickFormatter={percent}/>
          <YAxis {...axis} type="category" dataKey="label" width={95} tickFormatter={(value: string) => value.length > 13 ? `${value.slice(0, 12)}…` : value}/>
          <Tooltip cursor={{ fill: "var(--surface-muted)" }} formatter={(value, _name, item) => [precise(Number(value)),
            `${count(item.payload.churned)} of ${count(item.payload.count)} churned`]}/>
          <Bar dataKey="rate" name="Churn rate" fill={fill} stroke="none" maxBarSize={23} radius={[0, 5, 5, 0]} isAnimationActive={false}>
            <LabelList dataKey="rate" position="right" fill="var(--text)" fontSize={12} formatter={(value) => precise(Number(value))}/>
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div> : <p className="dashboard-empty">{empty}</p>}
  </section>;
}

export function ChurnBreakdowns({ stats }: { stats: DashboardStats }) {
  const maximum = Math.min(1, Math.max(.05, ...stats.churn_by_plan.map(({ rate }) => rate),
    ...stats.churn_by_contract.map(({ rate }) => rate)) * 1.1);
  const contracts = stats.churn_by_contract.map(({ label, ...group }) => ({ ...group,
    label: label === "annual" ? "Annual" : "Monthly" }));
  return <div className="dashboard-breakdowns">
    <RateBreakdown title="Churn rate by plan" groups={stats.churn_by_plan} maximum={maximum} fill="var(--chart-violet)"
      note={stats.plan_group_count > stats.churn_by_plan.length ? `Top ${count(stats.churn_by_plan.length)} plans by labeled customers.` : "Observed churn among labeled customers in each plan."}
      empty="Add known churn outcomes to compare plans."/>
    <RateBreakdown title="Churn rate by contract type" groups={contracts} maximum={maximum} fill="var(--chart-blue)"
      note="Observed churn for monthly and annual contracts." empty="Add contract types and known outcomes to compare contracts."/>
  </div>;
}

export function RetentionCurve({ cohorts }: { cohorts: DashboardStats["retention_by_tenure"] }) {
  const observed = cohorts.flatMap(({ rate }) => rate === null ? [] : [rate]);
  const floor = Math.min(.8, Math.floor(Math.min(...observed) * 10) / 10);
  return <section className="card dashboard-chart retention-chart" aria-labelledby="retention-chart-title">
    <header><h2 id="retention-chart-title">Retention curve by tenure cohort</h2><p>Observed 30-day retention for customers grouped by tenure in months.</p></header>
    {observed.length ? <div className="dashboard-plot">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={cohorts} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
          <defs><linearGradient id="retention-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-green)" stopOpacity={.35}/><stop offset="100%" stopColor="var(--chart-green)" stopOpacity={.06}/></linearGradient></defs>
          <CartesianGrid vertical={false} stroke={grid}/>
          <XAxis {...axis} dataKey="label" minTickGap={10}/>
          <YAxis {...axis} width={52} domain={[floor, 1]} tickFormatter={percent} allowDataOverflow/>
          <Tooltip labelFormatter={(label) => `${label} months`} formatter={(value, _name, item) => [precise(Number(value)),
            `Retained · ${count(item.payload.count)} labeled`]} cursor={{ stroke: "var(--chart-green)" }}/>
          <Area type="linear" dataKey="rate" baseValue={floor} stroke="var(--chart-green)" strokeWidth={2.4}
            fill="url(#retention-fill)" dot={{ r: 3, fill: "var(--surface)" }} isAnimationActive={false}/>
        </AreaChart>
      </ResponsiveContainer>
    </div> : <p className="dashboard-empty">Add customer tenure and known churn outcomes to see retention by cohort.</p>}
  </section>;
}
