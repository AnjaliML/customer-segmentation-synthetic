"""Fit customer segments from the repository’s fictional retail orders."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.cluster.hierarchy import fcluster, linkage
from sklearn.cluster import KMeans
from sklearn.compose import ColumnTransformer
from sklearn.decomposition import PCA
from sklearn.manifold import TSNE
from sklearn.metrics import silhouette_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

SEED = 42
FEATURES = ["Frequency", "Recency", "Revenue", "Avg_Unit_Cost", "Age"]
K_VALUES = list(range(2, 11))
CHOSEN_K = 5
SILHOUETTE_SAMPLE_SIZE = 1200
HIERARCHICAL_SAMPLE_SIZE = 800
HIERARCHICAL_CUT_HEIGHT = 3.0
VISUAL_SAMPLE_SIZE = 850
TSNE_PERPLEXITY = 30

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_PATH = REPO_ROOT / "data" / "synthetic_orders.csv"

DATE_COLUMNS = ["Order_Date", "Customer_BirthDate"]
MONEY_COLUMNS = ["Total Revenue", "Unit Cost"]
REQUIRED_RAW = ["Customer ID", "Order ID", "Line ID", "Order_Date",
                "Total Revenue", "Unit Cost", "Customer_BirthDate"]


# --------------------------------------------------------------------------
# Load and clean
# --------------------------------------------------------------------------

def load_raw(path: Path = DEFAULT_DATA_PATH) -> pd.DataFrame:
    """Read a local order-line CSV without making any network requests."""
    return pd.read_csv(path, dtype={c: "string" for c in ("Customer ID", "Order ID", "Line ID")})


def currency_to_number(series: pd.Series) -> pd.Series:
    """Convert currency strings such as ``$1,234.50`` or ``($12.00)`` to floats.

    Amounts in parentheses become negative; anything that cannot be parsed
    becomes missing.
    """
    text = series.astype("string").str.strip()
    text = text.str.replace(r"^\((.*)\)$", r"-\1", regex=True)
    text = text.str.replace(r"[$,\s]", "", regex=True)
    return pd.to_numeric(text, errors="coerce")


def clean(raw: pd.DataFrame, remove_exact_duplicates: bool = False) -> pd.DataFrame:
    """Normalise missing markers, parse dates and money, and check completeness.

    Blank strings and lone periods become missing. Exact duplicate rows are
    rejected by default when line IDs collide; alternatively deduplicate exact copies.
    """
    df = raw.copy()
    text_cols = df.select_dtypes(include=["object", "string"]).columns
    for col in text_cols:
        df[col] = df[col].astype("string").str.strip().replace({"": pd.NA, ".": pd.NA})

    if remove_exact_duplicates:
        df = df.drop_duplicates().copy()

    for col in DATE_COLUMNS:
        df[col] = pd.to_datetime(df[col], format="%Y-%m-%d", errors="coerce")
    for col in MONEY_COLUMNS:
        df[col] = currency_to_number(df[col])

    if df[REQUIRED_RAW].isna().any().any():
        raise ValueError("Resolve missing required source values before aggregation.")
    if not df["Line ID"].is_unique:
        raise ValueError("Order line IDs must be unique.")
    if not np.isfinite(df[MONEY_COLUMNS].to_numpy(dtype=float)).all():
        raise ValueError("Non-finite monetary values found.")
    return df


# --------------------------------------------------------------------------
# Customer features
# --------------------------------------------------------------------------

def snapshot_date(df: pd.DataFrame) -> pd.Timestamp:
    """The day following the final order in the dataset."""
    return df["Order_Date"].max().normalize() + pd.Timedelta(days=1)


def build_customer_features(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.Timestamp]:
    """Aggregate product rows to one row per customer.

    Frequency is the number of distinct orders, Recency the days from the last
    order to the snapshot, Revenue the total observed revenue (not a forecast), Avg_Unit_Cost the unweighted mean unit cost across product
    rows, and Age the completed years at the snapshot.
    """
    birth_counts = df.groupby("Customer ID")["Customer_BirthDate"].nunique(dropna=True)
    if not (birth_counts == 1).all():
        raise ValueError("Resolve inconsistent birthdates before using first().")

    snap = snapshot_date(df)
    customer = df.groupby("Customer ID", as_index=False).agg(
        Frequency=("Order ID", "nunique"),
        Last_Order=("Order_Date", "max"),
        Revenue=("Total Revenue", "sum"),
        Avg_Unit_Cost=("Unit Cost", "mean"),
        Birth_Date=("Customer_BirthDate", "first"),
    )
    customer["Recency"] = (snap - customer["Last_Order"]).dt.days
    birth = customer["Birth_Date"]
    birthday_not_yet = (birth.dt.month > snap.month) | (
        (birth.dt.month == snap.month) & (birth.dt.day > snap.day)
    )
    customer["Age"] = snap.year - birth.dt.year - birthday_not_yet.astype(int)
    customer = customer[["Customer ID"] + FEATURES].reset_index(drop=True)

    assert customer["Customer ID"].is_unique
    assert not customer[FEATURES].isna().any().any()
    assert (customer["Frequency"] >= 1).all() and (customer["Recency"] >= 0).all()
    return customer, snap


def iqr_flags(customer: pd.DataFrame) -> pd.DataFrame:
    """Flag values outside Q1 - 1.5 IQR and Q3 + 1.5 IQR (flagged, not removed)."""
    q1 = customer[FEATURES].quantile(0.25)
    q3 = customer[FEATURES].quantile(0.75)
    iqr = q3 - q1
    return customer[FEATURES].lt(q1 - 1.5 * iqr) | customer[FEATURES].gt(q3 + 1.5 * iqr)


# --------------------------------------------------------------------------
# Scaling and model selection
# --------------------------------------------------------------------------

def scale(customer: pd.DataFrame) -> np.ndarray:
    """Standardise the five features (mean 0, sd 1); IDs are dropped."""
    preprocess = ColumnTransformer(
        [("five_numeric_features", Pipeline([("scale", StandardScaler())]), FEATURES)],
        remainder="drop",
    )
    X = preprocess.fit_transform(customer)
    assert X.shape == (len(customer), len(FEATURES)) and np.isfinite(X).all()
    return X


def sample_indices(n_rows: int, size: int, seed: int = SEED) -> np.ndarray:
    """Sorted random sample of row positions without replacement."""
    size = min(size, n_rows)
    if size == n_rows:
        return np.arange(n_rows)
    return np.sort(np.random.default_rng(seed).choice(n_rows, size, replace=False))


def k_sweep(X: np.ndarray, k_values=K_VALUES, seed: int = SEED) -> dict[int, KMeans]:
    """Fit K-means for each k on the full matrix (ten initialisations each)."""
    return {k: KMeans(n_clusters=k, random_state=seed, n_init=10).fit(X) for k in k_values}


def silhouette_by_k(X: np.ndarray, models: dict[int, KMeans],
                    sample_size: int = SILHOUETTE_SAMPLE_SIZE,
                    seed: int = SEED) -> dict[int, float]:
    """Mean silhouette for each k on one fixed random sample of customers."""
    idx = sample_indices(len(X), sample_size, seed)
    scores = {}
    for k, model in models.items():
        labels = model.labels_[idx]
        if len(np.unique(labels)) != k:
            scores[k] = float("nan")
        else:
            scores[k] = float(silhouette_score(X[idx], labels, metric="euclidean"))
    return scores


def hierarchical_check(X: np.ndarray, sample_size: int = HIERARCHICAL_SAMPLE_SIZE,
                       cut_height: float = HIERARCHICAL_CUT_HEIGHT,
                       seed: int = SEED) -> tuple[np.ndarray, list[int]]:
    """Average-linkage tree on a sample; returns the linkage and group sizes at the cut."""
    idx = sample_indices(len(X), sample_size, seed)
    Z = linkage(X[idx], method="average", metric="euclidean")
    labels = fcluster(Z, t=cut_height, criterion="distance")
    sizes = pd.Series(labels).value_counts().sort_values(ascending=False).tolist()
    return Z, sizes


# --------------------------------------------------------------------------
# Profiles and projections
# --------------------------------------------------------------------------

def profiles(customer: pd.DataFrame, labels: np.ndarray) -> dict[str, pd.DataFrame]:
    """Sizes, medians and mean/std per cluster on the original feature scales."""
    c = customer.assign(Cluster=labels)
    sizes = c.groupby("Cluster").size().rename("Customers").to_frame()
    sizes["Percent"] = 100 * sizes["Customers"] / len(c)
    return {
        "sizes": sizes,
        "medians": c.groupby("Cluster")[FEATURES].median(),
        "means": c.groupby("Cluster")[FEATURES].mean(),
        "stds": c.groupby("Cluster")[FEATURES].std(),
    }


def project(X: np.ndarray, sample_size: int = VISUAL_SAMPLE_SIZE,
            seed: int = SEED) -> dict:
    """PCA fitted on all customers; t-SNE (perplexity 30) on a display sample."""
    pca = PCA(n_components=2, svd_solver="full")
    pca_all = pca.fit_transform(X)
    idx = sample_indices(len(X), sample_size, seed)
    tsne = TSNE(n_components=2, perplexity=TSNE_PERPLEXITY, init="pca",
                learning_rate="auto", random_state=seed)
    return {
        "pca": pca,
        "sample_idx": idx,
        "pca_sample": pca_all[idx],
        "tsne_sample": tsne.fit_transform(X[idx]),
    }


@dataclass
class Results:
    """Everything the site and the README report."""
    n_rows: int
    n_cols: int
    exact_duplicates: int
    snapshot: pd.Timestamp
    customer: pd.DataFrame
    X: np.ndarray
    outlier_flags: pd.DataFrame
    inertia: dict[int, float]
    silhouette: dict[int, float]
    hierarchical_sizes: list[int]
    labels: np.ndarray
    profiles: dict[str, pd.DataFrame]
    projection: dict = field(repr=False)


def run(data_path: Path = DEFAULT_DATA_PATH, verbose: bool = True) -> Results:
    """Run the full pipeline end to end."""
    log = print if verbose else (lambda *a, **k: None)
    raw = load_raw(data_path)
    log("Rows and columns:", raw.shape)
    df = clean(raw)
    customer, snap = build_customer_features(df)
    log("Customers:", len(customer), "| snapshot:", snap.date())
    X = scale(customer)
    models = k_sweep(X)
    log("K-means sweep done")
    sil = silhouette_by_k(X, models)
    _, tree_sizes = hierarchical_check(X)
    original = models[CHOSEN_K].labels_
    order = sorted(range(CHOSEN_K), key=lambda c: (-(original == c).sum(), c))
    labels = np.zeros(len(original), dtype=int)
    for label, cluster in enumerate(order):
        labels[original == cluster] = label
    log("Final K-means done; projecting (t-SNE takes a minute)")
    return Results(
        n_rows=raw.shape[0], n_cols=raw.shape[1],
        exact_duplicates=int(df.duplicated().sum()),
        snapshot=snap, customer=customer, X=X,
        outlier_flags=iqr_flags(customer),
        inertia={k: float(m.inertia_) for k, m in models.items()},
        silhouette=sil, hierarchical_sizes=tree_sizes,
        labels=labels, profiles=profiles(customer, labels),
        projection=project(X),
    )
