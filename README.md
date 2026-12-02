# ChurnScope

ChurnScope estimates telecom customer churn from eight account, billing, and service details. The app displays a risk score, a churn or stay prediction, and the three features with the largest influence on the score relative to the training average.

## Run locally

Open `dist/index.html` in a browser. The page starts with a sample profile. Use **Clear** to enter a different customer, then select **Predict churn**. The pre-trained model runs in the browser and does not send customer details to a server.

Enter monthly charges in Indian rupees. The app converts them to the model’s training currency using a fixed rate of ₹92.9318 per US dollar, the FBIL reference rate published by the RBI for 2 December 2026. [RBI exchange rates](https://www.rbi.org.in/?Id=60)

## Retrain the model

The training script uses Python 3.10 or later and the standard library. Download [IBM’s Telco Customer Churn CSV](https://raw.githubusercontent.com/IBM/watsonx-ai-samples/master/cpd4.5/data/customer_churn/WA_FnUseC_TelcoCustomerChurn.csv) and save it as `ibm-telco.csv` beside `train_model.py`.

```powershell
python train_model.py
```

The script uses a stratified, reproducible 80/20 split, standardizes numeric inputs, and one-hot encodes categories. It fits an L2-regularized logistic regression on the training split and writes its weights, preprocessing parameters, thresholds, and evaluation results to `dist/model-data.js`. **Model insights** reports metrics on the 1,409 held-out profiles.

The dataset describes a fictional telecom company. A score reflects the patterns in this sample. Validate the model on your own customer data before using scores for business decisions.
