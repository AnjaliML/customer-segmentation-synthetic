# Customer segmentation with synthetic retail data

How much can order history tell us about the kinds of customers a retailer serves? This project turns fictional transactions into customer-level features, compares clustering choices, and uses profiles and visualisations to show what the model does and does not separate.

Inspired by a FourthRev course project. This repository is an independent portfolio project and uses no course data or materials.

[Interactive demo](https://anjaliml.github.io/customer-segmentation-synthetic/) · [Notebook](notebooks/customer_segmentation.ipynb) · [Python script](run_segmentation.py) · [Synthetic data](data/synthetic_orders.csv)

## Try it locally

Use Python 3.12. No download, account, or network connection is needed to run the analysis after installing dependencies.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python run_segmentation.py
```

The script prints the feature medians by segment and writes the complete results to `results/data/segments.json` plus two figures in `results/assets/`. Use `--output-dir PATH` to choose another location. To work interactively instead:

```sh
python -m pip install -r requirements-notebook.txt
python -m jupyter lab notebooks/customer_segmentation.ipynb
```

Run all cells using the Python kernel from the same environment. The notebook and script call the same model, report the same results, and produce the same JSON and figures. The notebook writes to `results/notebook/` so it does not overwrite script outputs.

## Data and method

The committed CSV contains **2,400 fictional customers** and a year of orders in 2025. The generator draws order counts, recency, prices and ages from deliberately overlapping behavioural patterns. All IDs and transactions are invented, not anonymised customer records. See the [data dictionary](data/README.md) and [generator](scripts/generate_synthetic.py).

1. Check order-line keys and aggregate by customer: distinct orders, days since last purchase, observed revenue, average unit cost and age at the snapshot. Revenue is not a lifetime-value forecast.
2. Standardise the features. Fit K-means for 2 through 10 clusters; compare inertia and sampled silhouette. Use average-linkage clustering on a smaller sample as a separate diagnostic.
3. Profile a five-cluster working model using medians on the original scales. Compare PCA and t-SNE using the same display sample. Overlap is informative; the projections do not prove a natural group count.
4. Use these profiles to generate ideas, not to claim marketing effectiveness. Compare a simple rule before relying on a cluster and use a randomised holdout to test outreach.

![Inertia and silhouette scores](docs/assets/choosing-k.png)
![PCA and t-SNE projections](docs/assets/projections.png)

## What this run shows

The fixed sample favours **k = 2** on silhouette (0.398 versus 0.275 for k = 5). The demo uses five groups to explore more detailed profiles, not because five is the strongest statistical choice. The profiles describe this simulated dataset; compare against the two-cluster fit and a simple rule before using any segmentation decision.

## Rebuild the demo

```sh
python scripts/generate_synthetic.py
python scripts/build_site_data.py
python -m http.server 8000 --directory docs
```

Open `http://localhost:8000/`. The page loads static, generated JSON; it needs no analytics backend. Test the key data and aggregation checks with `python -m unittest discover -s tests`.
