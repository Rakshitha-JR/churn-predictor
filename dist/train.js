"use strict";

const outcomeColumn = { key: "outcome", header: "Inactive next month" };

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function dummyTrainingCsv(model) {
  const random = seededRandom(29);
  const columns = csvColumns(model);
  const rows = [[...columns.map(({ header }) => header), outcomeColumn.header]];
  const options = Object.fromEntries(model.features.map(({ key, options }) => [key, options]));
  for (let index = 1; index <= 240; index += 1) {
    const recharge = Math.floor(random() * 4);
    const calls = Math.floor(random() * 4);
    const data = Math.floor(random() * 4);
    const care = random() < 0.28;
    const profile = {
      customerId: `DUMMY-${String(index).padStart(3, "0")}`,
      operator: "Our company",
      tenure_months: 6 + Math.floor(random() * 95),
      recharge_amount: recharge === 0 ? 0 : 99 + 50 * Math.floor(random() * 9),
      recharge_trend: options.recharge_trend[recharge],
      voice_trend: options.voice_trend[calls],
      data_trend: options.data_trend[data],
      support_call: care ? "Yes" : "No",
    };
    const logit = -2.9 + (3 - calls) * 0.57 + (3 - data) * 0.33 + (3 - recharge) * 0.29
      + Number(care) * 0.35 - profile.tenure_months * 0.014;
    const outcome = random() < 1 / (1 + Math.exp(-logit)) ? "Yes" : "No";
    rows.push([
      ...columns.map(({ key, kind }) => kind === "choice" ? displayChoice(profile[key]) : profile[key]),
      outcome,
    ]);
  }
  return makeCsv(rows);
}

function readTrainingCsv(csv, model) {
  const wanted = [...csvColumns(model), outcomeColumn];
  const { rows, headerIndex, headers, columns } = readCsvTable(csv, wanted);
  const [idColumn, , ...dataColumns] = columns;
  const labelColumn = dataColumns.pop();
  const examples = [];
  const issues = [];
  const ids = new Set();
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const cells = rows[index];
    if (!cells.some(Boolean)) continue;
    try {
      const id = cells[idColumn.index];
      if (!id) throw new Error("Enter a customer or SIM ID.");
      if (ids.has(id.toLowerCase())) throw new Error("Keep one training row per customer or SIM ID.");
      const profile = csvRowProfile(cells, headers, dataColumns);
      const { inputs } = prepareChurnProfile(profile, model);
      const answer = cells[labelColumn.index].toLowerCase();
      if (!["yes", "no", "1", "0"].includes(answer)) {
        throw new Error("For Inactive next month, enter Yes or No.");
      }
      ids.add(id.toLowerCase());
      examples.push({ profile, inputs, label: Number(answer === "yes" || answer === "1") });
    } catch (error) {
      issues.push(`Row ${index + 1}. ${error.message}`);
    }
  }
  const inactive = examples.reduce((total, example) => total + example.label, 0);
  return { examples, issues, inactive, active: examples.length - inactive };
}

function stratifiedTrainingSplit(examples) {
  const random = seededRandom(42);
  const train = [];
  const test = [];
  for (const label of [0, 1]) {
    const group = examples.filter((example) => example.label === label);
    if (group.length < 2) {
      throw new Error("Provide at least two valid rows for each outcome to train and test the model.");
    }
    for (let index = group.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [group[index], group[other]] = [group[other], group[index]];
    }
    const heldOut = Math.max(1, Math.round(group.length * 0.2));
    group.forEach((row, index) => (index < heldOut ? test : train).push(row));
  }
  return { train, test };
}

function findTreeSplit(rows, positives) {
  const minLeaf = 2;
  const size = rows.length;
  let best;
  let bestImpurity = positives * (1 - positives / size) - 1e-9;
  for (let feature = 0; feature < rows[0].inputs.length; feature += 1) {
    const sorted = Array.from(rows).sort((first, second) => first.inputs[feature] - second.inputs[feature]);
    let leftPositives = 0;
    for (let left = 1; left <= size - minLeaf; left += 1) {
      const before = sorted[left - 1];
      const after = sorted[left];
      leftPositives += before.label;
      if (left < minLeaf || before.inputs[feature] === after.inputs[feature]) continue;
      const rightPositives = positives - leftPositives;
      const impurity = leftPositives * (1 - leftPositives / left)
        + rightPositives * (1 - rightPositives / (size - left));
      if (impurity < bestImpurity) {
        bestImpurity = impurity;
        best = {
          feature,
          threshold: (before.inputs[feature] + after.inputs[feature]) / 2,
          sorted,
          left,
        };
      }
    }
  }
  if (!best) return undefined;
  const { feature, threshold, sorted, left } = best;
  return { feature, threshold, before: sorted.slice(0, left), after: sorted.slice(left) };
}

function fitDecisionTree(examples) {
  const nodes = [];
  function addNode(rows, depth) {
    const positives = rows.reduce((count, row) => count + row.label, 0);
    const node = { value: Math.log((positives + 0.5) / (rows.length - positives + 0.5)) };
    const index = nodes.push(node) - 1;
    if (depth >= 5 || rows.length < 4 || positives === 0 || positives === rows.length) return index;
    const split = findTreeSplit(rows, positives);
    if (split) {
      node.feature = split.feature;
      node.threshold = split.threshold;
      node.left = addNode(split.before, depth + 1);
      node.right = addNode(split.after, depth + 1);
      node.value = (nodes[node.left].value * split.before.length + nodes[node.right].value * split.after.length)
        / rows.length;
    }
    return index;
  }
  addNode(examples, 0);
  return nodes;
}

function evaluateDecisionTree(model, test) {
  let tp = 0;
  let tn = 0;
  let positives = 0;
  let calledPositive = 0;
  const ranked = test.map(({ profile, label }) => {
    const prediction = globalThis.predictChurn(profile, model);
    positives += label;
    if (prediction.predictsChurn) {
      calledPositive += 1;
      tp += label;
    } else {
      tn += 1 - label;
    }
    return { score: prediction.probability, label };
  }).sort((a, b) => a.score - b.score);
  let precedingNegatives = 0;
  let concordance = 0;
  for (let start = 0; start < ranked.length;) {
    let end = start;
    let groupPositives = 0;
    while (end < ranked.length && ranked[end].score === ranked[start].score) {
      groupPositives += ranked[end].label;
      end += 1;
    }
    const groupNegatives = end - start - groupPositives;
    concordance += groupPositives * (precedingNegatives + groupNegatives / 2);
    precedingNegatives += groupNegatives;
    start = end;
  }
  return {
    accuracy: (tp + tn) / test.length,
    precision: calledPositive ? tp / calledPositive : 0,
    recall: tp / positives,
    auc: concordance / (positives * (test.length - positives)),
    alwaysStayAccuracy: (test.length - positives) / test.length,
  };
}

function trainChurnTree(examples, builtIn, source) {
  const { train, test } = stratifiedTrainingSplit(examples);
  const model = {
    source,
    features: builtIn.features.map((feature, index) => {
      if (feature.kind === "choice") return feature;
      let min = Infinity;
      let max = -Infinity;
      for (const { inputs } of train) {
        min = Math.min(min, inputs[index]);
        max = Math.max(max, inputs[index]);
      }
      return { ...feature, min, max };
    }),
    intercept: 0,
    learningRate: 1,
    threshold: builtIn.threshold,
    lowRiskCutoff: builtIn.lowRiskCutoff,
    counts: { total: examples.length, train: train.length, test: test.length },
    trainingChurnRate: train.reduce((count, row) => count + row.label, 0) / train.length,
    trees: [fitDecisionTree(train)],
  };
  model.metrics = evaluateDecisionTree(model, test);
  return model;
}

function setupTraining(builtIn, getActiveModel, activate) {
  const file = element("train-file");
  const demo = element("train-demo");
  const run = element("train-run");
  const use = element("train-use");
  const reset = element("train-reset");
  const status = element("train-status");
  const error = element("train-error");
  const dummy = dummyTrainingCsv(builtIn);
  let dataset;
  let candidate;
  let busy = false;

  function refreshControls() {
    file.disabled = busy;
    demo.disabled = busy;
    run.disabled = busy || !dataset || dataset.inactive < 2 || dataset.active < 2;
    use.disabled = busy || !candidate || getActiveModel() === candidate;
    reset.disabled = busy || getActiveModel() === builtIn;
    element("train-active-model").textContent = modelDisplayName(getActiveModel());
  }

  async function load(label, source, read) {
    busy = true;
    candidate = undefined;
    dataset = undefined;
    element("train-dataset").hidden = true;
    element("train-evaluation").hidden = true;
    error.hidden = true;
    status.hidden = false;
    status.textContent = `Checking ${label}…`;
    refreshControls();
    try {
      const parsed = readTrainingCsv(await read(), builtIn);
      dataset = { ...parsed, source };
      element("train-ready-count").textContent = integer.format(parsed.examples.length);
      element("train-inactive-count").textContent = integer.format(parsed.inactive);
      element("train-issue-count").textContent = integer.format(parsed.issues.length);
      const issues = element("train-issues");
      issues.hidden = !parsed.issues.length;
      issues.open = Boolean(parsed.issues.length);
      element("train-issue-list").replaceChildren(...parsed.issues.slice(0, 15).map((reason) => {
        const item = document.createElement("li");
        item.textContent = reason;
        return item;
      }));
      element("train-issue-note").hidden = parsed.issues.length <= 15;
      element("train-dataset").hidden = false;
      status.textContent = parsed.inactive >= 2 && parsed.active >= 2
        ? `${label} is ready to train.`
        : "Add at least two valid examples of each outcome (Yes and No).";
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      status.hidden = true;
    } finally {
      busy = false;
      refreshControls();
    }
  }

  file.addEventListener("change", () => {
    const selected = file.files[0];
    if (selected) {
      file.value = "";
      load(selected.name, "upload", () => selected.text());
    }
  });
  demo.addEventListener("click", () => load("Dummy dataset", "dummy", () => dummy));
  element("train-download").addEventListener("click", () => downloadCsv("churnscope-dummy-training-data.csv", dummy));
  run.addEventListener("click", async () => {
    busy = true;
    error.hidden = true;
    status.hidden = false;
    status.textContent = "Training and testing a decision tree…";
    refreshControls();
    await new Promise((resolve) => setTimeout(resolve, 20));
    try {
      candidate = trainChurnTree(dataset.examples, builtIn, dataset.source);
      element("train-accuracy").textContent = percent.format(candidate.metrics.accuracy);
      element("train-recall").textContent = percent.format(candidate.metrics.recall);
      element("train-test-count").textContent = integer.format(candidate.counts.test);
      element("train-evaluation-note").textContent = dataset.source === "dummy"
        ? "These scores are from synthetic practice records."
        : "These scores are from a holdout drawn from your uploaded records.";
      element("train-baseline").textContent = `Predicting that every SIM stays active scored ${percent.format(candidate.metrics.alwaysStayAccuracy)} accuracy on the same test rows.`;
      element("train-evaluation").hidden = false;
      status.textContent = "Training complete. Review the scores, then choose whether to use this model.";
      if (!element("train-view").hidden && window.matchMedia("(max-width: 51rem)").matches) {
        const title = element("train-result-title");
        title.focus({ preventScroll: true });
        title.scrollIntoView({ block: "start" });
      }
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
      status.hidden = true;
    } finally {
      busy = false;
      refreshControls();
    }
  });
  use.addEventListener("click", () => {
    activate(candidate);
    status.hidden = false;
    status.textContent = "Trained model is active for single and batch scoring in this tab.";
    refreshControls();
  });
  reset.addEventListener("click", () => {
    activate(builtIn);
    status.hidden = false;
    status.textContent = "Built-in model is active.";
    refreshControls();
  });
  element("train-download").disabled = false;
  refreshControls();
}
