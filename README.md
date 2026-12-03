# ChurnScope

ChurnScope helps prepaid telecom teams score customers for next-month inactivity and prioritize retention follow-ups. It uses months as a customer, recharge spend in Indian rupees, changes in recharge, voice and data activity, and calls to customer care.

## Run locally

Open `dist/index.html` in a browser. Select **Single customer**, fill in the customer's last 30 days of activity, and select **Predict churn**. Use **Load example** to try a pre-filled profile. The model runs locally in the browser, where customer details stay.

Use **Our company**, **Airtel**, or **Jio** as the operator. Customer IDs and operator labels are for reference. The six activity fields drive the score.

## Score a customer list

1. Open **Batch scoring** and select **Download template**.
2. Replace the examples with your customer or SIM records. Use one row per profile, keep the header names, and save your file as CSV UTF-8. You can omit the operator column.
3. Choose the CSV in the app. Review the ranked results and correct any rows flagged for review.
4. Select **Download results** to export all scores, suggested next steps, and issues. The risk filter applies to the on-screen list.

Use **Clear results** to remove the current batch from the page. Single-customer and batch scoring use the same model and risk thresholds.

## Train in the browser

1. Open **Train a model**. Select **Use dummy dataset** to practice, or **Download dummy CSV** to get the columns for your own file.
2. For your own dataset, keep one row per customer or SIM and fill in **Inactive next month** with the observed outcome. Upload the labeled CSV and review any rows excluded from training.
3. Select **Train model** to fit a decision tree and see its accuracy and recall on held-out rows. Choose **Use trained model** to score single customers or batches with it.

Training and scoring run in the browser. The new model is active in the current tab. Select **Use built-in model** or reload to return to the original gradient-boosted model. Dummy results measure performance on synthetic practice records.

## Retrain the model

The training script uses Python 3.11 or later and 6,500 rows from the historical South Asian telecom case study. Download the CSV or extract it from the linked archive, then save it as `south-asia-telecom.csv` alongside the script. [Case-study CSV mirror](https://github.com/kunalworldwide/Telecom-churn-case-study/blob/main/telecom_churn_data.csv) · [Dataset archive and glossary](https://github.com/atracordis/churn_dataset)

```powershell
python -m pip install -r requirements.txt
python train_model.py
```

The script uses the first 6,500 records and a stratified 80/20 split with seed 42. It compares August 2014 recharge, voice, and data activity with the June and July average. The target is zero incoming voice, outgoing voice, and data use in September. Only historical activity from before September enters the model. The script exports the gradient-boosted trees, thresholds, and held-out metrics to `dist/model-data.js`.

The source operator is anonymous and the historical data columns cover 2G and 3G traffic. The demo treats the source's local-currency recharge amounts as rupees. Missing activity values count as zero recorded activity. The reported metrics reflect next-month inactivity on the historical holdout. Today's Airtel or Jio subscribers would need separate evaluation, including for porting and plan cancellation.
