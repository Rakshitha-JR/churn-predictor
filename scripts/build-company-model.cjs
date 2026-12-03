const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..", "dist");
const context = vm.createContext({ console });
for (const name of ["company-data.js", "predict.js", "train.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, name), "utf8"), context, { filename: name });
}

const model = vm.runInContext(`
  const builtInSchema = {
    features: companyFeatures,
    threshold: 0.15,
    lowRiskCutoff: 0.06,
  };
  const historyRandom = seededRandom(631);
  const history = Array.from({ length: COMPANY_SIZE }, (_, index) => {
    const profile = createCompanyProfile(historyRandom, index + 1, "HISTORY");
    const label = simulatedCompanyChurn(profile, historyRandom);
    return { profile, label, inputs: prepareChurnProfile(profile, builtInSchema).inputs };
  });
  const trained = trainChurnTree(history, builtInSchema);
  trained.sample = {
    customerId: "EXAMPLE-1042", plan: "Standard", tenure_months: 8,
    monthly_fee: 599, days_since_activity: 34, usage_trend: "Stopped using",
    support_tickets: 2, payment_status: "Paid late",
  };
  trained;
`, context);

fs.writeFileSync(path.join(root, "model-data.js"), "globalThis.churnModel = " + JSON.stringify(model, null, 2) + ";\n");
console.log(JSON.stringify({ records: model.counts, holdout: model.metrics }, null, 2));
