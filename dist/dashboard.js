"use strict";

const dashboardPageSize = 10;
const historyPercent = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 2 });

function renderCompanyHistory() {
  const history = companyHistory();
  const latest = history.at(-1);
  element("dashboard-count").textContent = integer.format(COMPANY_SIZE);
  element("dashboard-lost").textContent = integer.format(latest.lost);
  element("dashboard-rate").textContent = historyPercent.format(latest.rate);
  const chart = element("history-bars");

  function selectMonth(month, selected) {
    for (const bar of chart.children) {
      bar.setAttribute("aria-pressed", String(bar === selected));
    }
    element("history-selection").textContent = `${month.month} · ${historyPercent.format(month.rate)} churn · ${integer.format(month.lost)} lost · ${integer.format(month.gained)} added`;
  }

  for (const month of history) {
    const bar = document.createElement("button");
    bar.type = "button";
    bar.className = "trend-column";
    bar.setAttribute("aria-label", `${month.month}, ${historyPercent.format(month.rate)} churn`);
    const track = document.createElement("span");
    track.className = "trend-track";
    const fill = document.createElement("span");
    fill.className = "trend-fill";
    fill.style.height = `${month.rate / 0.04 * 100}%`;
    const value = document.createElement("span");
    value.className = "trend-value";
    value.textContent = historyPercent.format(month.rate);
    fill.append(value);
    track.append(fill);
    const label = document.createElement("span");
    label.className = "trend-month";
    label.textContent = month.short;
    bar.append(track, label);
    bar.addEventListener("click", () => selectMonth(month, bar));
    chart.append(bar);
  }
  selectMonth(latest, chart.lastElementChild);
}

function dashboardRow({ profile, probability, risk }, openProfile) {
  const row = document.createElement("tr");
  const id = document.createElement("th");
  id.scope = "row";
  id.textContent = profile.customerId;
  row.append(id);
  row.insertCell().textContent = profile.plan;
  const age = profile.days_since_activity;
  row.insertCell().textContent = age ? `${age} ${age === 1 ? "day" : "days"} ago` : "Today";
  const score = row.insertCell();
  score.className = "table-score";
  const amount = document.createElement("strong");
  amount.textContent = scorePercent.format(probability);
  const badge = document.createElement("span");
  badge.className = `risk-badge ${risk}`;
  badge.textContent = riskLabels[risk];
  score.append(amount, badge);
  const open = document.createElement("button");
  open.type = "button";
  open.className = "queue-open";
  open.textContent = "Open profile";
  open.setAttribute("aria-label", `Open profile for ${profile.customerId}`);
  open.addEventListener("click", () => openProfile(profile));
  row.insertCell().append(open);
  return row;
}

function setupDashboard(getActiveModel, openProfile) {
  renderCompanyHistory();
  const random = seededRandom(9301);
  const portfolio = Array.from({ length: COMPANY_SIZE }, (_, index) => createCompanyProfile(random, index + 1));
  const results = element("dashboard-results");
  const status = element("dashboard-status");
  const riskFilter = element("dashboard-filter");
  const planFilter = element("dashboard-plan");
  const search = element("dashboard-search");
  const previous = element("dashboard-prev");
  const next = element("dashboard-next");
  const download = element("dashboard-download");
  let scored = [];
  let filtered = [];
  let page = 0;
  let runId = 0;

  function renderPage() {
    const start = page * dashboardPageSize;
    const end = Math.min(start + dashboardPageSize, filtered.length);
    const rows = element("dashboard-rows");
    rows.replaceChildren(...filtered.slice(start, end).map((entry) => dashboardRow(entry, openProfile)));
    if (!filtered.length) {
      const cell = rows.insertRow().insertCell();
      cell.colSpan = 5;
      cell.textContent = "No customers match these filters.";
    }
    element("dashboard-page-label").textContent = filtered.length
      ? `${integer.format(start + 1)}–${integer.format(end)} of ${integer.format(filtered.length)} customers`
      : "0 customers";
    element("dashboard-page-actions").hidden = filtered.length <= dashboardPageSize;
    previous.disabled = page === 0;
    next.disabled = end >= filtered.length;
  }

  function filterCustomers() {
    const query = search.value.trim().toUpperCase();
    filtered = scored.filter(({ profile, risk }) => (
      (riskFilter.value === "all" || riskFilter.value === risk)
      && (planFilter.value === "all" || planFilter.value === profile.plan)
      && profile.customerId.includes(query)
    ));
    page = 0;
    renderPage();
  }

  async function refresh() {
    const id = ++runId;
    const model = getActiveModel();
    status.textContent = "Scoring the simulated customer portfolio…";
    status.hidden = false;
    results.hidden = true;
    download.disabled = true;
    element("dashboard-high").textContent = "—";
    for (const risk of ["high", "moderate", "low"]) {
      element(`distribution-${risk}`).textContent = "—";
      element(`distribution-${risk}-share`).textContent = "";
      element(`risk-segment-${risk}`).style.width = "0";
    }
    element("dashboard-risk-stack").setAttribute("aria-label", "Risk distribution loading");
    element("dashboard-model").textContent = `Scoring with the ${modelDisplayName(model).toLowerCase()}.`;
    const customers = [];
    const counts = { high: 0, moderate: 0, low: 0 };
    for (let index = 0; index < portfolio.length; index += 1) {
      if (index % 1500 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (id !== runId) return;
      }
      const profile = portfolio[index];
      const { probability, risk } = globalThis.predictChurn(profile, model);
      counts[risk] += 1;
      customers.push({ profile, probability, risk });
    }
    scored = customers.sort((a, b) => b.probability - a.probability || a.profile.customerId.localeCompare(b.profile.customerId));
    element("dashboard-high").textContent = integer.format(counts.high);
    for (const [risk, count] of Object.entries(counts)) {
      const share = count / COMPANY_SIZE;
      element(`distribution-${risk}`).textContent = integer.format(count);
      element(`distribution-${risk}-share`).textContent = percent.format(share);
      element(`risk-segment-${risk}`).style.width = `${share * 100}%`;
    }
    element("dashboard-risk-stack").setAttribute("aria-label",
      `${integer.format(counts.high)} high risk, ${integer.format(counts.moderate)} moderate risk, ${integer.format(counts.low)} low risk`);
    status.hidden = true;
    download.disabled = false;
    results.hidden = false;
    filterCustomers();
  }

  search.addEventListener("input", filterCustomers);
  riskFilter.addEventListener("change", filterCustomers);
  planFilter.addEventListener("change", filterCustomers);
  previous.addEventListener("click", () => { page -= 1; renderPage(); });
  next.addEventListener("click", () => { page += 1; renderPage(); });
  download.addEventListener("click", () => {
    const columns = csvColumns(getActiveModel());
    downloadCsv("churnscope-demo-customers.csv", makeCsv([
      [...columns.map(({ header }) => header), "Churn risk (%)", "Risk level"],
      ...scored.map(({ profile, probability, risk }) => [
        ...columns.map(({ key }) => profile[key]),
        Math.floor(probability * 10000) / 100,
        riskLabels[risk],
      ]),
    ]));
  });
  refresh();
  return refresh;
}
