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
const sample = {
  tenure: 4,
  MonthlyCharges: (89.95 * INR_PER_USD).toFixed(2),
  Contract: "Month-to-month",
  PaymentMethod: "Electronic check",
  InternetService: "Fiber optic",
  PaperlessBilling: "Yes",
  TechSupport: "No",
  OnlineSecurity: "No",
};
const riskLabels = { high: "High risk", moderate: "Moderate risk", low: "Low risk" };
const addOns = [element("TechSupport"), element("OnlineSecurity")];

function displayValue(key, value) {
  if (key === "MonthlyCharges") {
    return rupees.format(value * INR_PER_USD);
  }
  if (key === "tenure") {
    return `${integer.format(value)} ${value === 1 ? "month" : "months"}`;
  }
  if (key === "InternetService" && value === "No") {
    return "No internet service";
  }
  return value;
}

function syncInternetOptions() {
  const noInternet = element("InternetService").value === "No";
  for (const select of addOns) {
    const option = select.querySelector('option[value="No internet service"]');
    option.hidden = !noInternet;
    select.disabled = noInternet;
    if (noInternet) {
      select.value = option.value;
    } else if (select.value === option.value) {
      select.value = "";
    }
  }
}

function renderFactor(factor) {
  const row = document.createElement("li");
  const detail = document.createElement("div");
  const name = document.createElement("span");
  name.className = "factor-name";
  name.textContent = factor.label;
  const value = document.createElement("span");
  value.className = "factor-value";
  value.textContent = displayValue(factor.key, factor.value);
  detail.append(name, value);

  const impact = document.createElement("span");
  const raisesRisk = factor.impact > 0;
  impact.className = raisesRisk ? "factor-impact" : "factor-impact lower";
  impact.textContent = raisesRisk ? "Raises risk" : "Lowers risk";
  row.append(detail, impact);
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
  element("gauge").style.setProperty("--gauge-angle", `${prediction.probability * 180}deg`);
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
  element("risk-factors").replaceChildren(...rows.map(renderFactor));
  element("result-empty").hidden = true;
  element("prediction-result").hidden = false;
  element("result-announcement").textContent = `${score} estimated churn probability. ${riskText}. ${interpretation}`;
}

function renderInsights(model) {
  const threshold = percent.format(model.threshold);
  const lowCutoff = percent.format(model.lowRiskCutoff);
  element("holdout-summary").textContent = `Evaluated on ${integer.format(model.counts.test)} held-out customers. Classification metrics use a ${threshold} churn threshold.`;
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
  const buttons = document.querySelectorAll("[data-view]");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const view = button.dataset.view;
      for (const tab of buttons) {
        const active = button === tab;
        element(`${tab.dataset.view}-view`).hidden = !active;
        if (active) {
          tab.setAttribute("aria-current", "page");
        } else {
          tab.removeAttribute("aria-current");
        }
      }
      element("breadcrumb-current").textContent = button.textContent.trim();
      element(`${view}-title`).focus();
    });
  }
}

function setupModel(model) {
  const form = element("profile-form");
  const sampleLabel = element("sample-label");
  const message = element("form-message");
  const controls = model.features.map((feature) => element(feature.key));
  for (const feature of model.features) {
    for (const category of feature.categories ?? []) {
      const option = new Option(displayValue(feature.key, category), category);
      element(feature.key).add(option);
    }
  }

  function predictProfile() {
    const profile = Object.fromEntries(controls.map((control) => [
      control.name,
      control.type === "number" ? control.valueAsNumber : control.value,
    ]));
    profile.MonthlyCharges /= INR_PER_USD;
    return globalThis.predictChurn(profile, model);
  }

  function loadSample() {
    for (const control of controls) {
      control.value = sample[control.name];
    }
    syncInternetOptions();
    sampleLabel.hidden = false;
    message.hidden = true;
    renderPrediction(predictProfile());
  }

  function markEdited(event) {
    if (event.target.id === "InternetService") {
      syncInternetOptions();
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
      if (window.matchMedia("(max-width: 47rem)").matches) {
        element("result-title").focus();
      }
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    }
  });
  form.addEventListener("reset", (event) => {
    event.preventDefault();
    for (const control of controls) {
      control.value = "";
    }
    syncInternetOptions();
    sampleLabel.hidden = true;
    message.hidden = true;
    showEmpty("Ready to predict", "Complete the customer profile and select Predict churn.");
    element("tenure").focus();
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
