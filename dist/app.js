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
const choiceLabels = {
  "Down ≥50%": "Down by half or more",
  "Down <50%": "Down by less than half",
  "Same or higher": "Same or increased",
};
const operators = {
  airtel: { name: "Airtel", plans: "https://www.airtel.in/recharge-online" },
  jio: { name: "Jio", plans: "https://www.jio.com/selfcare/plans/mobility/prepaid-plans-list/" },
};

function displayChoice(value) {
  return choiceLabels[value] ?? value;
}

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
  return displayChoice(value);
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
  const interpretation = prediction.predictsChurn
    ? "Likely to go inactive."
    : "Likely to stay active.";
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
  element("result-announcement").textContent = `${score} estimated risk of inactivity next month. ${riskText}. ${interpretation}`;
}

function renderInsights(model) {
  const isCustom = Boolean(model.source);
  element("active-model-label").textContent = modelDisplayName(model);
  element("result-model-name").textContent = modelDisplayName(model).toLowerCase();
  element("model-algorithm").textContent = isCustom ? "Decision tree" : "Gradient-boosted trees";
  const descriptions = {
    dummy: "This decision tree was trained on synthetic practice records.",
    upload: "This decision tree was trained on the labeled CSV you uploaded in this tab.",
  };
  element("training-source").textContent = descriptions[model.source]
    ?? "The gradient-boosted trees use a historical South Asian prepaid case-study dataset from 2014. Inputs cover June through August.";
  element("training-target").textContent = isCustom ? "Inactive next month (Yes or No)" : "Zero voice and data use in September";
  element("training-link").hidden = isCustom;
  const threshold = percent.format(model.threshold);
  const lowCutoff = percent.format(model.lowRiskCutoff);
  element("holdout-summary").textContent = `Evaluated on ${integer.format(model.counts.test)} held-out profiles. Classification metrics use a ${threshold} inactivity threshold.`;
  element("baseline-summary").textContent = `Predicting every SIM would stay active scored ${percent.format(model.metrics.alwaysStayAccuracy)} accuracy on this test set.`;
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
  const operatorSelect = element("operator");
  const fields = model.features.map((feature) => ({ feature, control: element(feature.key) }));
  for (const { feature, control } of fields) {
    for (const option of feature.options ?? []) {
      control.add(new Option(displayChoice(option), option));
    }
  }
  const rechargeAmount = element("recharge_amount");
  const rechargeTrend = element("recharge_trend");
  const noRecharges = rechargeTrend.options[1];

  function updateContext() {
    const operator = operators[operatorSelect.value];
    const planLink = element("operator-plan-link");
    const resultLabel = element("operator-result-label");
    const resultCustomer = element("result-customer");
    planLink.hidden = !operator;
    resultLabel.hidden = !operator;
    if (operator) {
      planLink.href = operator.plans;
      planLink.textContent = `View ${operator.name} prepaid plans`;
      resultLabel.textContent = `${operator.name} prepaid`;
    }
    resultCustomer.textContent = customerId.value.trim();
    resultCustomer.hidden = !resultCustomer.textContent;
  }

  function updateRechargeTrend() {
    const isZero = rechargeAmount.valueAsNumber === 0;
    noRecharges.hidden = !isZero;
    rechargeTrend.disabled = isZero;
    if (isZero) {
      rechargeTrend.value = noRecharges.value;
    } else if (rechargeTrend.value === noRecharges.value) {
      rechargeTrend.value = "";
    }
  }

  function predictProfile() {
    const profile = Object.fromEntries(fields.map(({ feature, control }) => [
      feature.key, feature.kind === "choice" ? control.value : control.valueAsNumber,
    ]));
    return globalThis.predictChurn(profile, getActiveModel());
  }

  function loadSample() {
    customerId.value = "EXAMPLE-1042";
    for (const { feature, control } of fields) {
      control.value = model.sample[feature.key];
    }
    updateContext();
    updateRechargeTrend();
    sampleLabel.hidden = false;
    message.hidden = true;
    renderPrediction(predictProfile());
  }

  function markEdited(event) {
    if (event.target === operatorSelect || event.target === customerId) {
      updateContext();
      return;
    }
    if (event.target === rechargeAmount) {
      updateRechargeTrend();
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
    operatorSelect.value = "company";
    updateContext();
    updateRechargeTrend();
    sampleLabel.hidden = true;
    message.hidden = true;
    showEmpty("Ready to predict", "Enter the customer’s details and select Predict churn to see their risk and the factors driving it.");
    customerId.focus();
  });
  element("sample-button").addEventListener("click", loadSample);
  element("profile-fields").disabled = false;
  element("sample-button").disabled = false;
  element("model-status").textContent = "Model ready";
  element("model-dot").classList.add("ready");
  renderInsights(model);
  updateContext();
  updateRechargeTrend();
  return () => {
    message.hidden = true;
    showEmpty("Model updated", "Select Predict churn to score this customer with the active model.");
  };
}

setupNavigation();
if (globalThis.churnModel && globalThis.predictChurn) {
  const builtIn = globalThis.churnModel;
  let active = builtIn;
  const getActiveModel = () => active;
  const clearSingle = setupModel(builtIn, getActiveModel);
  const clearBatch = typeof setupBatch === "function" ? setupBatch(builtIn, getActiveModel) : undefined;
  if (!clearBatch) {
    element("batch-error").textContent = "Batch scoring could not load. Reload the page to try again.";
    element("batch-error").hidden = false;
  }
  if (clearBatch && typeof setupTraining === "function") {
    setupTraining(builtIn, getActiveModel, (model) => {
      active = model;
      renderInsights(model);
      clearSingle();
      clearBatch();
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
