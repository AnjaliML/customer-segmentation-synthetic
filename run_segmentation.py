#!/usr/bin/env python3
"""Run the complete segmentation analysis without Jupyter or a data download."""

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))

from segmentation.artifacts import payload_from_results, write_artifacts
from segmentation.pipeline import DEFAULT_DATA_PATH, run


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=ROOT / "results",
                        help="where to write data/segments.json and charts (default: results/)")
    args = parser.parse_args()
    result = run()
    data = payload_from_results(result, DEFAULT_DATA_PATH)
    path = write_artifacts(result, data, args.output_dir)
    print("\nSegment profile (feature medians):")
    print(result.profiles["medians"].to_string())
    print(f"\nWrote {path}")


if __name__ == "__main__":
    main()
