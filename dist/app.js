"use strict";

const element = (id) => document.getElementById(id);
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const scorePercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  roundingMode: "trunc",
});
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const integer = new Intl.NumberFormat("en-IN");
const riskLabels = { high: "High risk", moderate: "Moderate risk", low: "Low risk" };
const retentionActions = {
  high: "Prioritize a retention check-in",
  moderate: "Review recent changes",
  low: "Continue routine monitoring",
};
function modelDisplayName(model) {
  if (model.source === "dummy") return "Dummy-data model";
  if (model.source === "upload") return "Uploaded-data model";
  return "Built-in model";
}

function displayValue({ kind, value }) {
  if (kind === "charge") {
    return rupees.format(value);
  }
  if (kind === "months") {
    return `${integer.format(value)} ${value === 1 ? "month" : "months"}`;
  }
  if (kind === "count") return integer.format(value);
  return value;
}

function renderFactor(factor, strongestImpact) {
  const row = document.createElement("li");
  const raisesRisk = factor.impact > 0;
  row.className = raisesRisk ? "factor-row" : "factor-row lower";
  const detail = document.createElement("div");
  const name = document.createElement("span");
  name.className = "factor-name";
  name.textContent = factor.label;
  const value = document.createElement("span");
  value.className = "factor-value";
  value.textContent = displayValue(factor);
  detail.append(name, value);

  const impact = document.createElement("span");
  impact.className = "factor-impact";
  impact.textContent = raisesRisk ? "Raises risk" : "Lowers risk";
  const meter = document.createElement("span");
  meter.className = "factor-meter";
  meter.setAttribute("aria-hidden", "true");
  meter.style.setProperty("--impact-width", `${100 * Math.abs(factor.impact) / strongestImpact}%`);
  row.append(detail, impact, meter);
  return row;
}

function showEmpty(title, description) {
  element("empty-title").textContent = title;
  element("empty-text").textContent = description;
  element("prediction-result").hidden = true;
  element("result-empty").hidden = false;
  element("result-announcement").textContent = description;
}

function renderPrediction(prediction) {
  const riskText = riskLabels[prediction.risk];
  const score = scorePercent.format(prediction.probability);
  const interpretation = prediction.predictsChurn ? "Elevated cancellation risk" : "Below the high-risk threshold";
  element("score-panel").dataset.risk = prediction.risk;
  element("gauge").style.setProperty("--gauge-angle", `${prediction.probability * 360}deg`);
  element("score-value").textContent = score;
  element("risk-badge").textContent = riskText;
  element("risk-description").textContent = interpretation;
  element("result-next-step").textContent = retentionActions[prediction.risk];

  const rangeNote = element("range-note");
  const rangeWarnings = prediction.outsideTrainingRange;
  rangeNote.hidden = rangeWarnings.length === 0;
  rangeNote.textContent = rangeWarnings.length
    ? `Outside the training range: ${rangeWarnings.join(", ")}.`
    : "";

  const rows = prediction.factors.filter((factor) => Math.abs(factor.impact) > 1e-9).slice(0, 3);
  const strongestImpact = Math.abs(rows[0]?.impact ?? 0);
  element("risk-factors").replaceChildren(...rows.map((factor) => renderFactor(factor, strongestImpact)));
  element("result-empty").hidden = true;
  element("prediction-result").hidden = false;
  element("result-announcement").textContent = `${score} estimated risk of cancellation within 30 days. ${riskText}. ${interpretation}.`;
}

function renderInsights(model) {
  element("active-model-label").textContent = modelDisplayName(model);
  element("result-model-name").textContent = modelDisplayName(model).toLowerCase();
  const descriptions = {
    dummy: "This decision tree was trained on synthetic practice records.",
    upload: "This decision tree was trained on the labeled CSV you uploaded in this tab.",
  };
  element("training-source").textContent = descriptions[model.source]
    ?? "The decision tree uses a separate set of 50,000 simulated customer records for training and testing.";
  const threshold = percent.format(model.threshold);
  const lowCutoff = percent.format(model.lowRiskCutoff);
  element("holdout-summary").textContent = `Evaluated on ${integer.format(model.counts.test)} held-out profiles. Classification metrics use a ${threshold} churn threshold.`;
  element("baseline-summary").textContent = `Predicting that every customer would stay scored ${percent.format(model.metrics.alwaysStayAccuracy)} accuracy on this test set.`;
  element("metric-auc").textContent = model.metrics.auc.toFixed(2);
  for (const name of ["accuracy", "precision", "recall"]) {
    element(`metric-${name}`).textContent = percent.format(model.metrics[name]);
  }
  element("training-count").textContent = integer.format(model.counts.train);
  element("training-rate").textContent = percent.format(model.trainingChurnRate);
  element("band-low").textContent = `Low < ${lowCutoff}`;
  element("band-moderate").textContent = `Moderate ${lowCutoff} to < ${threshold}`;
  element("band-high").textContent = `High ≥ ${threshold}`;
}

function setupNavigation() {
  const links = Array.from(document.querySelectorAll("[data-view]"));

  function showView(followedLink) {
    const fragment = window.location.hash;
    const current = fragment ? links.find((link) => link.hash === fragment) : links[0];
    if (!current) {
      return;
    }
    for (const link of links) {
      const active = link === current;
      element(`${link.dataset.view}-view`).hidden = !active;
      if (active) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    }
    element("breadcrumb-current").textContent = current.textContent.trim();
    if (followedLink) {
      element(`${current.dataset.view}-title`).focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  window.addEventListener("hashchange", () => showView(true));
  showView(false);
}

function setupModel(model, getActiveModel) {
  const form = element("profile-form");
  const sampleLabel = element("sample-label");
  const message = element("form-message");
  const customerId = element("customer-id");
  const planSelect = element("plan");
  const fields = model.features.map((feature) => ({ feature, control: element(feature.key) }));
  for (const { feature, control } of fields) {
    for (const option of feature.options ?? []) {
      control.add(new Option(option, option));
    }
  }
  function updateContext() {
    const resultLabel = element("plan-result-label");
    const resultCustomer = element("result-customer");
    resultLabel.textContent = planSelect.value;
    resultLabel.hidden = !planSelect.value;
    resultCustomer.textContent = customerId.value.trim();
    resultCustomer.hidden = !resultCustomer.textContent;
  }

  function predictProfile() {
    const profile = Object.fromEntries(fields.map(({ feature, control }) => [
      feature.key, feature.kind === "choice" ? control.value : control.valueAsNumber,
    ]));
    return globalThis.predictChurn(profile, getActiveModel());
  }

  function loadProfile(profile, example = false) {
    customerId.value = profile.customerId;
    planSelect.value = profile.plan;
    for (const { feature, control } of fields) {
      control.value = profile[feature.key];
    }
    updateContext();
    sampleLabel.hidden = !example;
    message.hidden = true;
    renderPrediction(predictProfile());
  }

  function markEdited(event) {
    if (event.target === planSelect || event.target === customerId) {
      updateContext();
      return;
    }
    sampleLabel.hidden = true;
    message.hidden = true;
    if (!element("prediction-result").hidden) {
      showEmpty("Profile updated", "Select Predict churn to score the updated profile.");
    }
  }

  form.addEventListener("input", markEdited);
  form.addEventListener("change", markEdited);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      message.hidden = true;
      renderPrediction(predictProfile());
      if (window.matchMedia("(max-width: 51rem)").matches) {
        const title = element("result-title");
        title.focus({ preventScroll: true });
        title.scrollIntoView({ block: "start" });
      }
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    }
  });
  form.addEventListener("reset", (event) => {
    event.preventDefault();
    for (const { control } of fields) {
      control.value = "";
    }
    customerId.value = "";
    planSelect.value = "";
    updateContext();
    sampleLabel.hidden = true;
    message.hidden = true;
    showEmpty("Ready to predict", "Enter the customer’s details and select Predict churn to see their risk and the factors driving it.");
    customerId.focus();
  });
  element("sample-button").addEventListener("click", () => loadProfile(model.sample, true));
  element("profile-fields").disabled = false;
  element("sample-button").disabled = false;
  element("model-status").textContent = "Model ready";
  element("model-dot").classList.add("ready");
  renderInsights(model);
  updateContext();
  return {
    loadProfile,
    clearPrediction() {
      message.hidden = true;
      showEmpty("Model updated", "Select Predict churn to score this customer with the active model.");
    },
  };
}

setupNavigation();
if (globalThis.churnModel && globalThis.predictChurn) {
  const builtIn = globalThis.churnModel;
  let active = builtIn;
  const getActiveModel = () => active;
  const single = setupModel(builtIn, getActiveModel);
  const refreshDashboard = setupDashboard(getActiveModel, (profile) => {
    single.loadProfile(profile);
    window.location.hash = "#prediction-view";
  });
  const clearBatch = typeof setupBatch === "function" ? setupBatch(builtIn, getActiveModel) : undefined;
  if (!clearBatch) {
    element("batch-error").textContent = "Batch scoring could not load. Reload the page to try again.";
    element("batch-error").hidden = false;
  }
  if (clearBatch && typeof setupTraining === "function") {
    setupTraining(builtIn, getActiveModel, (model) => {
      active = model;
      renderInsights(model);
      single.clearPrediction();
      clearBatch();
      refreshDashboard();
    });
  } else {
    element("train-error").textContent = "Training could not load. Reload the page to try again.";
    element("train-error").hidden = false;
  }
} else {
  element("model-status").textContent = "Model unavailable";
  element("model-dot").classList.add("failed");
  element("model-error").hidden = false;
}
