# ChurnScope

ChurnScope is a dashboard for an imagined subscription company with 50,000 active customers on 1 December 2026. All customer profiles, cancellation outcomes, and company history in the demo are simulated.

## Open the dashboard

Open `dist/index.html` in a browser. **Overview** shows November losses and churn rate, six months of simulated history, and estimated cancellation risk for the next 30 days. Search by customer ID or filter the review list by plan and risk level. **Open profile** shows the details and factors behind a score. **Download customer CSV** exports the full 50,000-customer portfolio, including risk scores.

The monthly churn rate is customers lost divided by the number of active customers at the start of the month. The monthly history includes customer additions and reconciles with the opening December portfolio. The current portfolio and the labeled training cohort are generated separately using fixed seeds.

## Score your data

Use **Single customer** for a manual assessment or **Batch scoring** for a CSV. Download the batch template for the column names. Use one row per customer and save as CSV UTF-8. Plan and customer ID are for reference. The model uses tenure, monthly bill in ₹, days since last activity, recent usage, support requests, and payment status.

## Train in the browser

Open **Train a model** and use the dummy dataset or upload your own labeled CSV. Keep the headings and include **Churned next month** with the observed outcome for each customer. After training, review the held-out results and select **Use trained model** to activate it across the dashboard and prediction screens in the current tab.

The built-in decision tree was trained on 40,000 simulated profiles and evaluated on another 10,000. The synthetic results describe this demonstration. Evaluate a model on your own company’s held-out customer outcomes for an indication of business performance.

Rebuild the bundled model with Node.js.

```powershell
node scripts/build-company-model.cjs
```

The browser generates the demo portfolio from source and processes file uploads locally.
