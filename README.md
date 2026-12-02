# ChurnScope

ChurnScope estimates telecom customer churn from plan details, call counts, and call charges. The app displays a risk score, a churn or stay prediction, and the features that most influenced the score relative to the training average.

## Run locally

Open `dist/index.html` in a browser. The page starts with a sample profile. Use **Clear** to enter a different customer, then select **Predict churn**. The pre-trained model runs locally in the browser, where customer details stay.

Enter daytime, evening, nighttime, and international call charges in Indian rupees. The app converts these amounts to the model’s training currency using a fixed rate of ₹92.9318 per US dollar, the FBIL reference rate published by the RBI for 2 December 2026. [RBI exchange rates](https://www.rbi.org.in/?Id=60)

## Retrain the model

The training script uses Python 3.11 or later and the 5,000-profile [MLC++ telecom dataset on OpenML](https://www.openml.org/d/40701). From the project directory, run these commands in PowerShell.

```powershell
python -m pip install -r requirements.txt
curl.exe -fL https://www.openml.org/data/download/4965302/churn.arff -o mlc-churn.arff
python train_model.py
```

The script splits the records into 4,000 training profiles and 1,000 held-out profiles using a stratified 80/20 split with seed 42. It trains a gradient-boosted tree classifier using the eight form inputs and a derived total for domestic call charges. The script exports the trees, thresholds, and evaluation results to `dist/model-data.js`. **Model insights** reports accuracy, precision, recall, ROC AUC, and the accuracy of predicting every customer would stay.

The dataset is synthetic. The reported results measure performance on that sample. [MLC++ dataset documentation](https://modeldata.tidymodels.org/reference/mlc_churn.html)
