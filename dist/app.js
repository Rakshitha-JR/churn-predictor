"use strict";

const element = (id) => document.getElementById(id);
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const scorePercent = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  roundingMode: "trunc",
});
const INR_PER_USD = 92.9318;
const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const integer = new Intl.NumberFormat("en-US");
const riskLabels = { high: "High risk", moderate: "Moderate risk", low: "Low risk" };

function displayValue({ kind, value }) {
  if (kind === "charge") {
    return rupees.format(value * INR_PER_USD);
  }
  if (kind === "count") {
    return integer.format(value);
  }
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
  const interpretation = prediction.predictsChurn
    ? "Predicted to leave."
    : "Predicted to stay.";
  element("score-panel").dataset.risk = prediction.risk;
  element("gauge").style.setProperty("--gauge-angle", `${prediction.probability * 360}deg`);
  element("score-value").textContent = score;
  element("risk-badge").textContent = riskText;
  element("risk-description").textContent = interpretation;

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
  element("result-announcement").textContent = `${score} estimated churn probability. ${riskText}. ${interpretation}`;
}

function renderInsights(model) {
  const threshold = percent.format(model.threshold);
  const lowCutoff = percent.format(model.lowRiskCutoff);
  element("holdout-summary").textContent = `Evaluated on ${integer.format(model.counts.test)} held-out customers. Classification metrics use a ${threshold} churn threshold.`;
  element("baseline-summary").textContent = `Predicting every customer would stay scored ${percent.format(model.metrics.alwaysStayAccuracy)} accuracy on this test set.`;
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

function setupModel(model) {
  const form = element("profile-form");
  const sampleLabel = element("sample-label");
  const message = element("form-message");
  const fields = model.features.map((feature) => ({ feature, control: element(feature.key) }));
  for (const { feature, control } of fields) {
    for (const option of feature.options ?? []) {
      control.add(new Option(option, option));
    }
  }

  function predictProfile() {
    const profile = Object.fromEntries(fields.map(({ feature, control }) => {
      let value = control.value;
      if (feature.kind === "charge") {
        value = control.valueAsNumber / INR_PER_USD;
      } else if (feature.kind === "count") {
        value = control.valueAsNumber;
      }
      return [feature.key, value];
    }));
    return globalThis.predictChurn(profile, model);
  }

  function loadSample() {
    for (const { feature, control } of fields) {
      const value = model.sample[feature.key];
      control.value = feature.kind === "charge" ? (value * INR_PER_USD).toFixed(2) : value;
    }
    sampleLabel.hidden = false;
    message.hidden = true;
    renderPrediction(predictProfile());
  }

  function markEdited() {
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
    sampleLabel.hidden = true;
    message.hidden = true;
    showEmpty("Ready to predict", "Complete the customer profile and select Predict churn.");
    fields[0].control.focus();
  });
  element("sample-button").addEventListener("click", loadSample);
  element("profile-fields").disabled = false;
  element("sample-button").disabled = false;
  element("model-status").textContent = "Model ready";
  element("model-dot").classList.add("ready");
  renderInsights(model);
  loadSample();
}

setupNavigation();
if (globalThis.churnModel && globalThis.predictChurn) {
  setupModel(globalThis.churnModel);
} else {
  element("model-status").textContent = "Model unavailable";
  element("model-dot").classList.add("failed");
  element("model-error").hidden = false;
}
