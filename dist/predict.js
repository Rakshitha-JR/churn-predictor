/* Evaluate the same feature encoding and logistic equation used in training. */
globalThis.predictChurn = function predictChurn(profile, model = globalThis.churnModel) {
  if (!model) {
    throw new Error("The model has not loaded.");
  }

  let logit = model.intercept;
  const outsideTrainingRange = [];
  const factors = model.features.map((feature) => {
    const value = profile[feature.key];
    let contribution;
    let average;
    if (feature.categories) {
      const index = feature.categories.indexOf(value);
      if (index === -1) {
        throw new Error(`Select a valid option for ${feature.label.toLowerCase()}.`);
      }
      const internetAddOn = feature.key === "TechSupport" || feature.key === "OnlineSecurity";
      if (internetAddOn && (value === "No internet service") !== (profile.InternetService === "No")) {
        throw new Error(`${feature.label} must match the selected internet service.`);
      }
      contribution = feature.weights[index];
      average = feature.weights.reduce((sum, weight, offset) => sum + weight * feature.means[offset], 0);
    } else {
      if (!Number.isFinite(value) || value < 0 || (feature.key === "tenure" && !Number.isInteger(value))) {
        throw new Error(`Enter a valid value for ${feature.label.toLowerCase()}.`);
      }
      contribution = feature.weights[0] * ((value - feature.mean) / feature.scale);
      average = 0;
      if (value < feature.min || value > feature.max) {
        outsideTrainingRange.push(feature.label);
      }
    }
    logit += contribution;
    return { key: feature.key, label: feature.label, value, impact: contribution - average };
  });

  const probability = logit < 0
    ? Math.exp(logit) / (1 + Math.exp(logit))
    : 1 / (1 + Math.exp(-logit));
  const predictsChurn = probability >= model.threshold;
  let risk = "moderate";
  if (predictsChurn) {
    risk = "high";
  } else if (probability < model.lowRiskCutoff) {
    risk = "low";
  }
  factors.sort((first, second) => Math.abs(second.impact) - Math.abs(first.impact));
  return { probability, predictsChurn, risk, factors, outsideTrainingRange };
};
