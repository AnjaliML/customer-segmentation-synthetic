"""Rebuild the GitHub Pages JSON and figures from the committed synthetic CSV."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

if __name__ == "__main__":
    raise SystemExit(subprocess.call([
        sys.executable, str(ROOT / "run_segmentation.py"), "--output-dir", str(ROOT / "docs")
    ]))
