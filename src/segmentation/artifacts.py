"""Produce portable analysis artifacts from a fitted synthetic-data model."""

import hashlib
import json
from pathlib import Path

from . import pipeline as p

# Segment colours: the light-theme values of --s0..--s4 in docs/styles.css.
# Each clears 3:1 on white, and every pair stays distinguishable under
# simulated protanopia, deuteranopia and tritanopia; keep the two in sync.
COLOURS = ["#217fe3", "#be340a", "#147f64", "#b48105", "#de58a3"]
# Per-segment marker shapes, matching shapePath() in docs/app.js:
# circle, square, triangle, diamond, plus.
SEGMENT_MARKERS = ["o", "s", "^", "D", "P"]

FEATURE_META = [
    ("Frequency", "Distinct orders", "orders", "Count each order once, even if it contains multiple lines."),
    ("Recency", "Days since last order", "days", "Days from the latest order to the snapshot."),
    ("Revenue", "Observed revenue", "USD", "Revenue in the observation window; not a forecast."),
    ("Avg_Unit_Cost", "Average unit cost", "USD", "Unweighted mean unit cost across order lines."),
    ("Age", "Age at snapshot", "years", "Completed years from fictional birth dates."),
]


def fnum(value, digits=2):
    return round(float(value), digits)


def point_rows(coordinates, labels):
    return [[fnum(x, 3), fnum(y, 3), int(label)] for (x, y), label in zip(coordinates, labels)]


def payload_from_results(res, data_path=p.DEFAULT_DATA_PATH):
    tables = res.profiles
    # Stable order by descending cluster size, with labels remapped in the pipeline.
    medians = tables["medians"]
    segment_names = []
    for c in range(p.CHOSEN_K):
        if c == medians["Recency"].idxmax():
            name, description = "Long since last order", "The highest median recency in this fit."
        elif c == medians["Avg_Unit_Cost"].idxmax():
            name, description = "Higher unit costs", "The highest median unit cost in this fit."
        elif c == medians["Frequency"].idxmax():
            name, description = "Frequent shoppers", "The highest median order count in this fit."
        elif c == medians["Age"].idxmax():
            name, description = "Older shoppers", "The highest median age in this fit."
        else:
            name, description = "Mixed profile", "No single feature median is the highest in this fit."
        segment_names.append((name, description))
    segments = []
    for c, (name, description) in enumerate(segment_names):
        seg = {
            "id": c, "name": name, "description": description,
            "customers": int(tables["sizes"].loc[c, "Customers"]),
            "percent": fnum(tables["sizes"].loc[c, "Percent"]),
        }
        for key, table in (("median", "medians"), ("mean", "means"), ("std", "stds")):
            seg[key] = {f: fnum(tables[table].loc[c, f]) for f in p.FEATURES}
        segments.append(seg)
    idx = res.projection["sample_idx"]
    lab = res.labels[idx]
    model = res.projection["pca"]
    input_hash = hashlib.sha256(Path(data_path).read_bytes()).hexdigest()
    return {
        "meta": {"source": "synthetic", "dataset_sha256": input_hash, "seed": p.SEED,
                 "product_rows": res.n_rows, "columns": res.n_cols, "customers": len(res.customer),
                 "snapshot": str(res.snapshot.date()), "silhouette_sample": min(len(res.customer), p.SILHOUETTE_SAMPLE_SIZE)},
        "features": [dict(key=k, label=l, unit=u, help=h) for k,l,u,h in FEATURE_META],
        "overall_median": {f: fnum(res.customer[f].median()) for f in p.FEATURES},
        "chosen_k": p.CHOSEN_K,
        "k_sweep": [dict(k=k, inertia=fnum(res.inertia[k]), silhouette=fnum(res.silhouette[k],4)) for k in p.K_VALUES],
        "hierarchical": {"sample": min(len(res.customer),p.HIERARCHICAL_SAMPLE_SIZE),
                         "linkage": "average", "cut": p.HIERARCHICAL_CUT_HEIGHT, "sizes": res.hierarchical_sizes},
        "pca": {"variance": [fnum(x,4) for x in model.explained_variance_ratio_],
                "loadings": {f: [fnum(x,3) for x in model.components_[:,j]] for j,f in enumerate(p.FEATURES)}},
        "segments": segments,
        "projection": {"sample_size": len(idx), "perplexity": p.TSNE_PERPLEXITY,
                       "pca": point_rows(res.projection["pca_sample"],lab),
                       "tsne": point_rows(res.projection["tsne_sample"],lab)},
    }


def write_artifacts(res, data, out_dir):
    out_dir = Path(out_dir)
    json_path = out_dir / "data" / "segments.json"
    json_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(data, indent=1, allow_nan=False) + "\n", encoding="utf-8")
    write_figures(res, data, out_dir / "assets")
    return json_path


def write_figures(res, data, assets) -> None:
    """Static PNG versions of the main charts for the README and slides."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    colours = COLOURS
    ks = p.K_VALUES
    assets.mkdir(parents=True, exist_ok=True)

    fig, axes = plt.subplots(1, 2, figsize=(11, 4))
    axes[0].plot(ks, [res.inertia[k] for k in ks], marker="o", color=colours[0])
    axes[0].set(xlabel="Number of clusters (k)", ylabel="Inertia", title="Elbow")
    axes[1].plot(ks, [res.silhouette[k] for k in ks], marker="o", color=colours[0])
    axes[1].set(xlabel="Number of clusters (k)", ylabel="Mean silhouette",
                title=f"Silhouette ({p.SILHOUETTE_SAMPLE_SIZE:,}-customer sample)")
    for ax in axes:
        ax.axvline(p.CHOSEN_K, color="#59657a", linestyle="--", linewidth=1)
        ax.set_xticks(ks)
        ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(assets / "choosing-k.png", dpi=150)
    plt.close(fig)

    import numpy as np
    from matplotlib.lines import Line2D
    from matplotlib.markers import MarkerStyle

    idx = res.projection["sample_idx"]
    lab = res.labels[idx]
    # Draw every customer in one fixed shuffled order (its own seeded RNG, so
    # the analysis is untouched) so no segment is buried under later ones.
    # Opaque markers keep the palette's contrast; a thin white edge separates
    # overlapping points. Shapes match the site's per-segment markers.
    order = np.random.default_rng(42).permutation(len(idx))
    marker_paths = []
    for m in SEGMENT_MARKERS:
        style = MarkerStyle(m)
        marker_paths.append(style.get_path().transformed(style.get_transform()))
    fig, axes = plt.subplots(1, 2, figsize=(12, 5))
    for ax, key, title in ((axes[0], "pca_sample", "PCA"), (axes[1], "tsne_sample", "t-SNE")):
        xy = res.projection[key][order]
        seg = lab[order]
        points = ax.scatter(xy[:, 0], xy[:, 1], s=12, c=[colours[c] for c in seg],
                            edgecolors="white", linewidths=0.35)
        points.set_paths([marker_paths[c] for c in seg])
        ax.set_title(f"{title} view, {len(idx):,}-customer sample")
        ax.set_xticks([])
        ax.set_yticks([])
    handles = [Line2D([], [], linestyle="none", marker=SEGMENT_MARKERS[c], markersize=5,
                      markerfacecolor=colours[c], markeredgecolor="white", markeredgewidth=0.35,
                      label=f"{c} {data['segments'][c]['name']}")
               for c in range(p.CHOSEN_K)]
    axes[1].legend(handles=handles, loc="best", fontsize=8)
    fig.tight_layout()
    fig.savefig(assets / "projections.png", dpi=150)
    plt.close(fig)
