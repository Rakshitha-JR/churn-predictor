function prepareChurnProfile(profile, model) {
  const outsideTrainingRange = [];
  const values = model.features.map((feature) => {
    const input = profile[feature.key];
    if (feature.kind === "choice") {
      const value = feature.options.indexOf(input);
      if (value === -1) {
        throw new Error(`Select a valid option for ${feature.label.toLowerCase()}.`);
      }
      return value;
    }
    if (typeof input !== "number" || !Number.isFinite(Math.fround(input)) || input < 0
        || (feature.kind === "months" && !Number.isInteger(input))) {
      throw new Error(`Enter a valid value for ${feature.label.toLowerCase()}.`);
    }
    if (input < feature.min || input > feature.max) {
      outsideTrainingRange.push(feature.label);
    }
    return input;
  });

  if ((profile.recharge_amount === 0) !== (profile.recharge_trend === "No recharges")) {
    throw new Error("Match the recharge trend to the amount spent in the last 30 days.");
  }
  return { inputs: values.map(Math.fround), outsideTrainingRange };
}

/* Run the decision trees with the training feature order. */
globalThis.predictChurn = function predictChurn(profile, model = globalThis.churnModel) {
  if (!model) {
    throw new Error("The model has not loaded.");
  }
  const { inputs, outsideTrainingRange } = prepareChurnProfile(profile, model);
  const impacts = Array(inputs.length).fill(0);
  let logit = model.intercept;
  for (const tree of model.trees) {
    let node = tree[0];
    while (node.feature !== undefined) {
      const branch = inputs[node.feature] <= node.threshold ? node.left : node.right;
      const next = tree[branch];
      impacts[node.feature] += model.learningRate * (next.value - node.value);
      node = next;
    }
    logit += model.learningRate * node.value;
  }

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
  const factors = model.features.map(({ key, label, kind }, index) => ({
    label, kind, value: profile[key], impact: impacts[index],
  }));
  factors.sort((first, second) => Math.abs(second.impact) - Math.abs(first.impact));
  return { probability, predictsChurn, risk, factors, outsideTrainingRange };
};
