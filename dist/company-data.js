"use strict";

const COMPANY_SIZE = 50000;
const companyPlans = [
  { name: "Basic", fee: 299 },
  { name: "Standard", fee: 599 },
  { name: "Premium", fee: 999 },
];
const companyFeatures = [
  { key: "tenure_months", label: "Months as a customer", kind: "months" },
  { key: "monthly_fee", label: "Monthly bill", kind: "charge" },
  { key: "days_since_activity", label: "Days since last activity", kind: "count" },
  { key: "usage_trend", label: "Recent usage", kind: "choice",
    options: ["Same or increased", "Down by less than half", "Down by half or more", "Stopped using"] },
  { key: "support_tickets", label: "Recent support requests", kind: "count" },
  { key: "payment_status", label: "Payment status", kind: "choice",
    options: ["Up to date", "Paid late", "Overdue"] },
];

function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createCompanyProfile(random, index, idPrefix = "CUST") {
  const tier = random();
  const plan = companyPlans[tier < 0.49 ? 0 : tier < 0.83 ? 1 : 2];
  const usage = random();
  const trend = usage < 0.58 ? 0 : usage < 0.82 ? 1 : usage < 0.95 ? 2 : 3;
  const activityRange = [[0, 9], [1, 16], [5, 29], [30, 77]][trend];
  const payment = random();
  return {
    customerId: `${idPrefix}-${String(index).padStart(5, "0")}`,
    plan: plan.name,
    tenure_months: 1 + Math.floor(random() * 72),
    monthly_fee: plan.fee + 25 * (Math.floor(random() * 5) - 2),
    days_since_activity: activityRange[0] + Math.floor(random() * (activityRange[1] - activityRange[0] + 1)),
    usage_trend: companyFeatures[3].options[trend],
    support_tickets: random() < 0.68 ? 0 : 1 + Math.floor(random() * 5),
    payment_status: companyFeatures[5].options[payment < 0.86 ? 0 : payment < 0.96 ? 1 : 2],
  };
}

function simulatedCompanyChurn(profile, random) {
  const usageEffect = companyFeatures[3].options.indexOf(profile.usage_trend) * 0.46;
  const paymentEffect = [0, 0.68, 1.48][companyFeatures[5].options.indexOf(profile.payment_status)];
  const logit = -5.12 + 0.047 * profile.days_since_activity + usageEffect + paymentEffect
    + 0.23 * profile.support_tickets + (profile.tenure_months < 7 ? 0.56 : 0)
    + (profile.monthly_fee >= 900 ? 0.18 : 0);
  return Number(random() < 1 / (1 + Math.exp(-logit)));
}

function companyHistory() {
  const periods = [
    ["Jun", "June 2026", 1284, 1395],
    ["Jul", "July 2026", 1470, 1402],
    ["Aug", "August 2026", 1198, 1524],
    ["Sep", "September 2026", 1621, 1531],
    ["Oct", "October 2026", 1530, 1658],
    ["Nov", "November 2026", 1380, 1586],
  ];
  let opening = COMPANY_SIZE - periods.reduce((change, [, , lost, gained]) => change + gained - lost, 0);
  return periods.map(([short, month, lost, gained]) => {
    const record = { short, month, opening, lost, gained, rate: lost / opening };
    opening += gained - lost;
    return record;
  });
}
