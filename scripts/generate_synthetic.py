"""Generate an independent fictional retail order-line CSV (no source inputs)."""

import argparse
import csv
from datetime import date, timedelta
from pathlib import Path
from random import Random

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_PATH = ROOT / "data" / "synthetic_orders.csv"
SEED = 763
CUSTOMERS = 2400
END = date(2025, 12, 31)
START = date(2025, 1, 1)

# Mixture weight, typical order count, days since last order, unit cost and age.
# Noise and shared distributions make these behavioural priors overlap.
ARCHETYPES = [
    (26, 11, 22, 17, 36),
    (25, 5, 66, 29, 42),
    (19, 3, 175, 23, 49),
    (15, 8, 41, 72, 46),
    (15, 2, 34, 45, 32),
]
FIELDS = ["Customer ID", "Order ID", "Line ID", "Order_Date",
          "Total Revenue", "Unit Cost", "Customer_BirthDate", "Quantity"]


def generate(path=DEFAULT_PATH, seed=SEED, customers=CUSTOMERS):
    rng = Random(seed)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(FIELDS)
        for i in range(1, customers + 1):
            _, orders, days, cost, typical_age = rng.choices(
                ARCHETYPES, weights=[p[0] for p in ARCHETYPES], k=1
            )[0]
            n = max(1, min(35, round(rng.lognormvariate(0, 0.50) * orders)))
            lag = 0 if i == 1 else min(350, round(rng.lognormvariate(0, 0.63) * days))
            last = END - timedelta(days=lag)
            age = min(78, max(19, round(rng.gauss(typical_age, 11))))
            birth = date(2025 - age, 1, 1) + timedelta(days=rng.randrange(365))
            budget = cost * rng.lognormvariate(0, 0.35)
            dates = [last] + [START + timedelta(days=rng.randrange((last - START).days + 1))
                              for _ in range(n - 1)]
            for j, order_date in enumerate(sorted(dates), 1):
                order = f"O{i:05d}-{j:02d}"
                for line in range(1, rng.choices([1, 2, 3, 4], [48, 31, 16, 5])[0] + 1):
                    unit_cost = round(max(1.0, budget * rng.lognormvariate(0, 0.49)), 2)
                    qty = rng.choices([1, 2, 3, 4], [68, 23, 7, 2])[0]
                    revenue = unit_cost * qty * rng.uniform(1.08, 1.55)
                    out.writerow([f"S{i:05d}", order, f"{order}-{line}", order_date,
                                  f"{revenue:.2f}", f"{unit_cost:.2f}", birth, qty])
    return path


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_PATH)
    args = parser.parse_args()
    print(generate(args.output))
