# ChurnScope

ChurnScope estimates next-month inactivity for an Airtel or Jio prepaid SIM. It uses time on the SIM, recharge spend in Indian rupees, recharge trend, voice call trend, mobile data trend, and whether the subscriber called customer care in the last 30 days.

## Run locally

Open `dist/index.html` in a browser. The page starts with a sample profile. Use **Clear** to enter a different customer, then select **Predict churn**. The pre-trained model runs locally in the browser, where customer details stay.

Selecting an operator shows a link to its current prepaid plans. Airtel and Jio profiles use the same activity model. [Airtel prepaid plans](https://www.airtel.in/recharge-online) · [Jio prepaid plans](https://www.jio.com/selfcare/plans/mobility/prepaid-plans-list/)

## Retrain the model

The training script uses Python 3.11 or later and 6,500 rows from the historical South Asian telecom case study. Download the CSV or extract it from the linked archive, then save it as `south-asia-telecom.csv` alongside the script. [Case-study CSV mirror](https://github.com/kunalworldwide/Telecom-churn-case-study/blob/main/telecom_churn_data.csv) · [Dataset archive and glossary](https://github.com/atracordis/churn_dataset)

```powershell
python -m pip install -r requirements.txt
python train_model.py
```

The script uses the first 6,500 records and a stratified 80/20 split with seed 42. It compares August 2014 recharge, voice, and data activity with the June and July average. The target is zero incoming voice, outgoing voice, and data use in September. Only historical activity from before September enters the model. The script exports the gradient-boosted trees, thresholds, and held-out metrics to `dist/model-data.js`.

The source operator is anonymous and the historical data columns cover 2G and 3G traffic. The demo treats the source's local-currency recharge amounts as rupees. Missing activity values count as zero recorded activity. The reported metrics reflect next-month inactivity on the historical holdout. Today's Airtel or Jio subscribers would need separate evaluation, including for porting and plan cancellation.
