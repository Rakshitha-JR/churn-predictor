# Churnlens

Churnlens estimates 30-day cancellation risk for subscription businesses. Python, FastAPI, pandas, scikit-learn, Pydantic, and Uvicorn power the API. The interface uses React, Vite, TypeScript, Tailwind CSS, and Recharts. Inference, training, and storage all run locally.

## Assumptions

- Each upload represents a snapshot of active customers. Use one row per customer and a common prediction date. Convert annually billed amounts to monthly equivalents before upload.
- The playbook savings estimate assumes the customers retained have the same average bill and churn risk as their segment.
- The active portfolio and model are shared across browser tabs connected to the same local data directory. Use a separate data directory to evaluate a different portfolio in parallel.

## Project structure

```text
churnlens/
├── backend/                  FastAPI app, ML, CSV generator, and tests
│   ├── main.py
│   ├── model.py
│   ├── generate_demo_data.py
│   ├── requirements.txt
│   └── tests/
├── frontend/                 React, Vite, and TypeScript app
│   ├── src/
│   ├── public/
│   └── package.json
├── local-data/               Generated and saved workspace files
├── package.json
└── start.mjs
```

## Setup

Use Python 3.11 or later and Node.js 22.12 or later. Run these commands from the Churnlens directory on Windows.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
npm.cmd --prefix frontend ci
```

On macOS and Linux, run:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
npm --prefix frontend ci
```

Dependencies download during setup. The running app uses no internet access or API keys.

## Run both servers

```sh
npm start
```

In PowerShell, `npm.cmd start` also works. Wait for Vite and FastAPI to report that they are ready, then open [Churnlens](http://127.0.0.1:5173/). Vite serves the frontend on port 5173 and proxies `/api` to FastAPI on port 8000. Press Ctrl+C to stop both.

To run the servers in separate terminals, start Python from the project root with `python -m backend` using the virtual environment interpreter, then run `npm run dev` for Vite. On Windows the backend command is `.\.venv\Scripts\python.exe -m backend`. On macOS or Linux use `.venv/bin/python -m backend`.

For a single-server build, run `npm run build` and start the backend as above. Open the [built app on port 8000](http://127.0.0.1:8000/).

## Load demo data

A fresh workspace loads the built-in demo and scores 50,000 simulated customers. To return to the demo, choose **Load demo data** on **Dashboard** or **Upload Data**. This replaces the active portfolio. To try the upload and column-mapping workflow, generate the 5,000-row CSV below and choose **Upload Data**.

## Generate a synthetic customer dataset

```sh
python -m backend.generate_demo_data
```

The generator writes `local-data/demo-customers.csv`. Use `--rows`, `--seed`, `--as-of YYYY-MM-DD`, or `--output path.csv` to customize it. The defaults use seed 42 and a snapshot of 1 December 2026.

The synthetic CSV includes Basic, Pro, and Enterprise subscriptions. Monthly revenue is in INR and reflects active discounts and annual billing. `late_payments` counts late invoices in the past 12 months. `nps_score` is an individual 0–10 response. The `churned` label represents a simulated cancellation in the 30 days following the snapshot. The portfolio importer recognizes the generator’s **Subscription engagement** fields by name.

## Workflows

- **Dashboard** shows overall churn, high-risk customers, expected monthly revenue loss, and average recorded tenure. Churn by plan and contract uses known outcomes only. The retention curve shows observed 30-day retention across tenure groups within the uploaded snapshot. The demo has simulated known outcomes and contract terms for these charts.
- **Risk tiers** use two saved cutoffs. The defaults start Medium risk at 6% and High risk at 15%. Edits update customer tiers, queue filters, and exports while preserving predicted probabilities. Model evaluation continues to use its fixed 15% threshold so the held-out metrics remain comparable.
- **Upload Data** accepts a dropped CSV or a file selected from disk. Review the first rows and Churnlens’s suggested column matches. Choose **Customer activity** for the earlier `churnscope-demo-customers.csv` layout or **Subscription engagement** for the generator layout. Adjust the mapping as needed, use **Validate rows** to see issues before importing, and select **Import and score** to replace the portfolio. Customer ID and monthly revenue are required. The model fills blank scoring fields with training medians or the most frequent category, with defaults for fields absent from the training data. Blank outcomes are scored without entering training. Rows with missing required values or invalid data appear in the issue report. With at least three outcomes of each class, Churnlens trains and compares both models.
- **Load demo data** trains on a separate simulated cohort and scores 50,000 demo customers. The same workflow initializes a fresh workspace.
- **Retention queue** shows churn probability, risk tier, monthly revenue, expected revenue loss, and up to three factors that raise risk for each customer. Sort with a column heading, search by customer ID, or filter by tier, plan, and contract type. Select a row for a plain-English explanation and a recommended action. **Export filtered CSV** downloads every matching row in the table’s sort order.
- **Playbook** assigns each Medium- or High-risk customer to the first rule that matches their recorded data. Each segment recommends an outreach action and links to its filtered customer list. The savings slider starts at 25% and multiplies expected monthly revenue loss by the chosen retention percentage.
- **What-if simulator** opens inside the customer detail panel and in **Predict churn**. Sliders, switches, and selections update the scenario score as you edit. Availability follows the active model’s inputs. Subscription engagement models can test switching to annual billing, applying a discount, or reducing support tickets. The original profile and score stay visible, and scenario changes remain temporary.
- **Batch scoring** scores a file independently of the portfolio. The preview shows up to 100 rows. The full CSV includes every score and any row corrections.
- **Model training** compares Logistic Regression and Gradient Boosting on a stratified split. About 20% of each outcome group is held out. Training uses a fixed list of input fields. The target, customer IDs, and extra columns stay out of the feature matrix. The importer blocks mapping common outcome and post-churn columns to scoring inputs. Each training fold fits its own preprocessing and gives the rarer outcome more weight using the square root of the inverse class frequency. Predicted odds are adjusted for the weighting, and validation and holdout metrics use the original class distribution. Churnlens selects the highest average cross-validation ROC-AUC, saves the model fitted on the training set, and rescores the portfolio. **Model insights** shows both models’ held-out ROC-AUC, precision, recall, F1, confusion matrices, and ROC curves. Precision, recall, F1, and the confusion matrices use the 15% high-risk threshold.
- **Explainability** uses permutation importance on the selected model’s held-out customers. The chart shows the mean drop in ROC-AUC over five shuffles of each original feature. Saved models whose test data is unavailable show prediction sensitivity on a sample of the current portfolio. Customer drivers use Logistic Regression coefficients or compare the active model’s prediction with each input replaced by its typical training value. Older decision trees use the splits along the customer’s prediction path.

Uploads use UTF-8 CSV, one row per customer, and monthly bills in INR. The maximum file size is 20 MB.

The theme button beside the Churnlens logo switches between light and dark mode. The browser remembers your choice.

**Monthly revenue at risk** sums each monthly bill multiplied by the model’s cancellation probability. Each risk factor compares the current score with the score when that input is replaced by its typical training value. What-if comparisons reflect model estimates from changed inputs. Demo metrics use simulated outcomes. Uploaded models report holdout metrics separately from the scores assigned to the full portfolio.

Class weighting applies to newly trained models.

## Local storage

The app atomically saves the current portfolio, scores, import issues, selected model, and comparison metrics in `local-data/workspace.joblib`. This state survives browser refreshes and server restarts. Back up the file to preserve your workspace. Load workspace files created by Churnlens on your own machine.

Set `CHURNLENS_DATA_DIR` to use a different data directory. Set `CHURNLENS_PORT` to change the API port and `CHURNLENS_FRONTEND_PORT` to change the Vite port. When running the servers separately, pass the same `CHURNLENS_PORT` to both. The servers bind to localhost. Batch previews and unsaved what-if inputs are temporary.

## API overview

Open the [interactive API documentation](http://127.0.0.1:8000/docs) to browse endpoints and try requests. FastAPI generates the [OpenAPI schema](http://127.0.0.1:8000/openapi.json) from the routes. The bundled Swagger UI 5.32.1 assets and their licenses are in `backend/docs_static/`, so the docs work offline. Vite also proxies `/docs` and `/openapi.json`.

For CSV uploads, send the file as the request body with `Content-Type: text/csv`. The API returns JSON except for CSV downloads.

| Endpoint | Use |
| --- | --- |
| `GET /api/health` | Check whether the backend is ready |
| `GET /api/workspace` | Read the complete workspace snapshot |
| `POST /api/demo` | Replace the active portfolio with the demo |
| `POST /api/upload/preview`, `POST /api/upload/validate` | Preview CSV columns and validate a mapping |
| `POST /api/upload` | Import a CSV and train automatically when it has enough labeled outcomes |
| `POST /api/train` | Train and select a model on the active portfolio, an uploaded CSV, or practice data with `?demo=true` |
| `GET /api/metrics` | Read holdout metrics, ROC points, confusion matrices, cross-validation results, and feature importance |
| `GET /api/customers` | List scored customers with filters, sorting, and pagination |
| `GET /api/customers/{customer_id}` | Read a profile, churn score, explanation, and risk drivers |
| `POST /api/predict`, `POST /api/scenario` | Score an edited profile or compare it with the original using the same model version |
| `GET /api/dashboard/summary`, `GET /api/playbook` | Read dashboard totals and cohorts, or retention segments and recommendations |
| `GET /api/portfolio.csv`, `POST /api/batch` | Export the filtered portfolio or score a separate CSV |
| `PUT /api/risk-thresholds` | Update the cutoffs for Medium and High risk |

The earlier `POST /api/portfolio` and `GET /api/customer?customer_id=…` routes remain available. Importing a CSV updates the saved workspace.

## Tests

With the virtual environment interpreter, run:

```sh
python -m pip install -r backend/requirements-dev.txt
python -m pytest backend/tests
npm run build
```

The pytest suite covers the generator, training and leakage checks, and FastAPI endpoints using temporary workspaces. The frontend build runs the strict TypeScript checker.

## Limitations & ethics

Use churn scores as a decision aid for human review and outreach. Scores and revenue estimates are uncertain, especially for customer groups that are underrepresented in the data. Validate on recent, representative data and review errors across customer groups before using scores in a campaign.

Record input features before the prediction date and use churn in the following 30 days as the label. Column names alone cannot establish when an input was measured. What-if estimates reflect the model’s associations. Measure the effect of retention actions with controlled tests and keep customer data access limited to the people who need it.

## Screenshots

*Placeholder for dashboard, customer detail, and retention playbook screenshots.*
