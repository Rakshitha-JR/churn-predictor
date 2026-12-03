"use strict";

const csvFeatureHeaders = {
  tenure_months: "Months as a customer",
  recharge_amount: "Recharge spend INR",
  recharge_trend: "Recharge spending",
  voice_trend: "Voice calls",
  data_trend: "Mobile data usage",
  support_call: "Called customer care",
};
const batchPageSize = 25;

function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, "");
  const records = [];
  let row = [];
  let value = "";
  let quoted = false;
  let closedQuote = false;

  function pushCell() {
    row.push(value.trim());
    value = "";
    closedQuote = false;
  }

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character !== '"') {
        value += character;
      } else if (text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = false;
        closedQuote = true;
      }
    } else if (character === ",") {
      pushCell();
    } else if (character === "\r" || character === "\n") {
      pushCell();
      records.push(row);
      row = [];
      if (character === "\r" && text[index + 1] === "\n") {
        index += 1;
      }
    } else if (character === '"') {
      if (value.trim() || closedQuote) {
        throw new Error(`Check the quotation marks in CSV row ${records.length + 1}.`);
      }
      value = "";
      quoted = true;
    } else if (!closedQuote) {
      value += character;
    } else if (character.trim()) {
      throw new Error(`Use a comma after the quoted value in CSV row ${records.length + 1}.`);
    }
  }
  if (quoted) {
    throw new Error(`Close the quoted value in CSV row ${records.length + 1}.`);
  }
  pushCell();
  records.push(row);
  return records;
}

function csvColumns(model) {
  return [
    { key: "customerId", header: "Customer ID" },
    { key: "operator", header: "Operator", optional: true },
    ...model.features.map((feature) => ({ ...feature, header: csvFeatureHeaders[feature.key] })),
  ];
}

function csvValue(column, raw) {
  if (column.kind === "choice") {
    const selected = column.options.find((option) => (
      raw.toLowerCase() === option.toLowerCase()
      || raw.toLowerCase() === displayChoice(option).toLowerCase()
    ));
    if (selected === undefined) {
      throw new Error(`${column.header} must be one of: ${column.options.map(displayChoice).join(", ")}.`);
    }
    return selected;
  }

  const amount = column.kind === "charge" ? raw.replace(/^₹\s*/, "") : raw;
  const decimal = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
  const groupedRupees = /^\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?$/;
  const grouped = column.kind === "charge" && groupedRupees.test(amount);
  if (!decimal.test(amount) && !grouped) {
    throw new Error(`${column.header} must be a nonnegative number.`);
  }
  const value = Number(amount.replaceAll(",", ""));
  if (column.kind === "months" && !Number.isInteger(value)) {
    throw new Error(`${column.header} must be a whole number.`);
  }
  return value;
}

function readCsvTable(text, requiredColumns) {
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex((cells) => cells.some(Boolean));
  if (headerIndex === -1) {
    throw new Error("The CSV is empty. Download the template to get started.");
  }
  const headers = rows[headerIndex].map((header) => header.toLowerCase());
  const columns = requiredColumns.map((column) => {
    const header = column.header.toLowerCase();
    const index = headers.indexOf(header);
    if (index < 0 && !column.optional) {
      throw new Error(`Add the column “${column.header}” from the template.`);
    }
    if (index >= 0 && index !== headers.lastIndexOf(header)) {
      throw new Error(`Keep one column named “${column.header}”.`);
    }
    return { ...column, index };
  });
  return { rows, headerIndex, headers, columns };
}

function csvRowProfile(cells, headers, features) {
  if (cells.length !== headers.length) {
    throw new Error(`Expected ${headers.length} columns. Check for unquoted commas and missing cells.`);
  }
  const profile = {};
  for (const field of features) {
    const raw = cells[field.index];
    profile[field.key] = field.key === "recharge_trend" && !raw && profile.recharge_amount === 0
      ? "No recharges"
      : csvValue(field, raw);
  }
  return profile;
}

async function scoreCsv(text, model) {
  const { rows, headerIndex, headers, columns } = readCsvTable(text, csvColumns(model));
  const [customerColumn, operatorColumn, ...features] = columns;
  const customers = [];
  const issues = [];
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const cells = rows[index];
    if (!cells.some(Boolean)) {
      continue;
    }
    const customerId = cells[customerColumn.index] || "";
    const operator = cells[operatorColumn.index] || "Our company";
    const row = index + 1;
    try {
      if (!customerId) {
        throw new Error("Enter a customer or SIM ID.");
      }
      const profile = csvRowProfile(cells, headers, features);
      const prediction = globalThis.predictChurn(profile, model);
      customers.push({ row, customerId, operator, prediction });
    } catch (error) {
      issues.push({ row, customerId, operator, message: error.message });
    }
    if ((customers.length + issues.length) % 250 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (!customers.length && !issues.length) {
    throw new Error("Add at least one customer below the header row.");
  }
  customers.sort((first, second) => second.prediction.probability - first.prediction.probability || first.row - second.row);
  return { customers, issues };
}

function makeCsv(rows) {
  return "\uFEFF" + rows.map((row) => row.map((cell) => {
    let text = String(cell);
    // Treat formula-like text as text when opening the exported file in a spreadsheet.
    if (typeof cell === "string" && /^[\s]*[=+\-@]|^[\t\r\n]/.test(text)) {
      text = "'" + text;
    }
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }).join(",")).join("\r\n") + "\r\n";
}

function downloadCsv(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exampleCsv(model) {
  const profiles = [
    { customerId: "EXAMPLE-1042", operator: "Airtel", tenure_months: 18, recharge_amount: 0, recharge_trend: "No recharges", voice_trend: "No voice calls", data_trend: "No data use", support_call: "No" },
    { customerId: "EXAMPLE-2076", operator: "Jio", tenure_months: 12, recharge_amount: 149, recharge_trend: "Down ≥50%", voice_trend: "No voice calls", data_trend: "Down ≥50%", support_call: "No" },
    { customerId: "EXAMPLE-3318", operator: "Our company", tenure_months: 28, recharge_amount: 349, recharge_trend: "Same or higher", voice_trend: "Same or higher", data_trend: "Same or higher", support_call: "No" },
  ];
  const columns = csvColumns(model);
  return makeCsv([
    columns.map(({ header }) => header),
    ...profiles.map((profile) => columns.map(({ key, kind }) => (
      kind === "choice" ? displayChoice(profile[key]) : profile[key]
    ))),
  ]);
}

function resultCsv({ customers, issues }) {
  return makeCsv([
    ["Source row", "Customer ID", "Operator", "Status", "Inactivity risk (%)", "Risk level", "Main factor", "Suggested next step", "Notes"],
    ...customers.map(({ row, customerId, operator, prediction }) => [
      row, customerId, operator, "Scored", Math.floor(prediction.probability * 10000) / 100,
      riskLabels[prediction.risk], prediction.factors[0]?.label ?? "", retentionActions[prediction.risk],
      prediction.outsideTrainingRange.length
        ? `Outside the training range: ${prediction.outsideTrainingRange.join(", ")}`
        : "",
    ]),
    ...issues.map(({ row, customerId, operator, message }) => [
      row, customerId, operator, "Needs correction", "", "", "", "", message,
    ]),
  ]);
}

function renderBatchRow({ customerId, operator, prediction }) {
  const row = document.createElement("tr");
  const heading = document.createElement("th");
  heading.scope = "row";
  heading.textContent = customerId;
  row.append(heading);
  row.insertCell().textContent = operator;

  const score = row.insertCell();
  score.className = "table-score";
  const probability = document.createElement("strong");
  probability.textContent = scorePercent.format(prediction.probability);
  const badge = document.createElement("span");
  badge.className = `risk-badge ${prediction.risk}`;
  badge.textContent = riskLabels[prediction.risk];
  score.append(probability, badge);
  if (prediction.outsideTrainingRange.length) {
    const note = document.createElement("span");
    note.className = "table-detail";
    note.textContent = `Check ${prediction.outsideTrainingRange.join(", ").toLowerCase()}`;
    score.append(note);
  }

  const factor = prediction.factors[0];
  const factorCell = row.insertCell();
  factorCell.textContent = factor ? factor.label : "—";
  if (factor) {
    const detail = document.createElement("span");
    detail.className = "table-detail";
    detail.textContent = `${displayValue(factor)} · ${factor.impact > 0 ? "Raises risk" : "Lowers risk"}`;
    factorCell.append(detail);
  }
  row.insertCell().textContent = retentionActions[prediction.risk];
  return row;
}

function setupBatch(model, getActiveModel) {
  const file = element("batch-file");
  const example = element("batch-example");
  const filter = element("batch-filter");
  const previous = element("batch-prev");
  const next = element("batch-next");
  const status = element("batch-status");
  const error = element("batch-error");
  const results = element("batch-results");
  const examples = exampleCsv(model);
  let scoring;
  let page = 0;
  let runId = 0;

  function clearResults() {
    scoring = undefined;
    results.hidden = true;
    element("batch-rows").replaceChildren();
    element("batch-issue-list").replaceChildren();
  }

  function renderPage() {
    const customers = filter.value === "all"
      ? scoring.customers
      : scoring.customers.filter(({ prediction }) => prediction.risk === filter.value);
    const start = page * batchPageSize;
    const end = Math.min(start + batchPageSize, customers.length);
    const visible = customers.slice(start, end);
    const rows = element("batch-rows");
    rows.replaceChildren(...visible.map(renderBatchRow));
    if (!visible.length) {
      const cell = rows.insertRow().insertCell();
      cell.colSpan = 5;
      cell.textContent = "No customers in this risk group.";
    }
    element("batch-page-label").textContent = customers.length
      ? `${integer.format(start + 1)}–${integer.format(end)} of ${integer.format(customers.length)}`
      : "0 customers";
    element("batch-pagination").hidden = customers.length <= batchPageSize;
    previous.disabled = page === 0;
    next.disabled = end >= customers.length;
  }

  function renderResults() {
    const { customers, issues } = scoring;
    element("batch-count").textContent = integer.format(customers.length);
    element("batch-high-count").textContent = integer.format(
      customers.filter(({ prediction }) => prediction.risk === "high").length,
    );
    element("batch-issue-count").textContent = integer.format(issues.length);
    element("batch-table-panel").hidden = !customers.length;
    element("batch-issues").hidden = !issues.length;
    element("batch-issues").open = Boolean(issues.length);
    element("batch-issues-title").textContent = `Rows to fix (${integer.format(issues.length)})`;
    const displayedIssues = issues.slice(0, 20);
    element("batch-issue-list").replaceChildren(...displayedIssues.map(({ row, message }) => {
      const issue = document.createElement("li");
      issue.textContent = `Row ${row}. ${message}`;
      return issue;
    }));
    const remaining = issues.length - displayedIssues.length;
    element("batch-issue-note").hidden = remaining === 0;
    element("batch-issue-note").textContent = `The results download includes all ${integer.format(issues.length)} rows to fix.`;
    filter.value = "all";
    page = 0;
    renderPage();
    results.hidden = false;
  }

  async function run(label, read) {
    const id = ++runId;
    const active = getActiveModel();
    file.disabled = true;
    example.disabled = true;
    error.hidden = true;
    clearResults();
    status.hidden = false;
    status.textContent = `Scoring ${label}…`;
    try {
      const scored = await scoreCsv(await read(), active);
      if (id !== runId) return;
      scoring = scored;
      renderResults();
      status.textContent = `${label} · ${integer.format(scoring.customers.length)} scored · ${integer.format(scoring.issues.length)} to fix · ${modelDisplayName(active)}`;
    } catch (failure) {
      if (id !== runId) return;
      status.hidden = true;
      error.textContent = failure.message;
      error.hidden = false;
    } finally {
      if (id === runId) {
        file.disabled = false;
        example.disabled = false;
      }
    }
  }

  element("batch-template").addEventListener("click", () => downloadCsv("churnscope-customer-template.csv", examples));
  element("batch-download").addEventListener("click", () => downloadCsv("churnscope-retention-results.csv", resultCsv(scoring)));
  element("batch-clear").addEventListener("click", () => {
    clearResults();
    status.textContent = "Results cleared.";
    file.focus();
  });
  file.addEventListener("change", () => {
    const chosen = file.files[0];
    if (chosen) {
      file.value = "";
      run(chosen.name, () => chosen.text());
    }
  });
  example.addEventListener("click", () => run("Example profiles", () => examples));
  filter.addEventListener("change", () => {
    page = 0;
    renderPage();
  });
  previous.addEventListener("click", () => {
    page -= 1;
    renderPage();
  });
  next.addEventListener("click", () => {
    page += 1;
    renderPage();
  });
  file.disabled = false;
  example.disabled = false;
  element("batch-template").disabled = false;
  return () => {
    runId += 1;
    clearResults();
    status.hidden = true;
    error.hidden = true;
    file.disabled = false;
    example.disabled = false;
  };
}
