import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "src"), str(ROOT / "scripts")]

from generate_synthetic import generate
from segmentation import pipeline as p
from segmentation.artifacts import COLOURS


class TestSyntheticSegmentation(unittest.TestCase):
    def test_regenerates_committed_data(self):
        with tempfile.TemporaryDirectory() as temp:
            copy = generate(Path(temp) / "orders.csv")
            self.assertEqual(copy.read_bytes(), p.DEFAULT_DATA_PATH.read_bytes())

    def test_order_and_customer_reconciliation(self):
        raw = p.load_raw()
        cleaned = p.clean(raw)
        customers, snapshot = p.build_customer_features(cleaned)
        self.assertEqual(len(customers), 2400)
        self.assertTrue(cleaned["Line ID"].is_unique)
        self.assertTrue(customers["Customer ID"].is_unique)
        self.assertEqual(customers["Frequency"].sum(), cleaned["Order ID"].nunique())
        self.assertAlmostEqual(customers["Revenue"].sum(), cleaned["Total Revenue"].sum())
        self.assertEqual(str(snapshot.date()), "2026-01-01")
        self.assertTrue(np.isfinite(p.scale(customers)).all())

    def test_committed_site_artifacts_reference_synthetic_data(self):
        data = json.loads((ROOT / "docs/data/segments.json").read_text())
        self.assertEqual(data["meta"]["source"], "synthetic")
        self.assertEqual(data["meta"]["dataset_sha256"],
                         hashlib.sha256(p.DEFAULT_DATA_PATH.read_bytes()).hexdigest())
        self.assertEqual(sum(s["customers"] for s in data["segments"]), data["meta"]["customers"])
        self.assertEqual(len(data["projection"]["pca"]), data["projection"]["sample_size"])
        self.assertEqual(len(data["projection"]["tsne"]), data["projection"]["sample_size"])

    def test_site_palette_matches_figure_colours(self):
        """The site's light-theme segment colours are the README figure colours,
        and the duplicated dark (OS preference / explicit choice) and print
        token blocks stay in sync."""
        css = (ROOT / "docs/styles.css").read_text()

        def segment_colours(selector):
            block = re.search(re.escape(selector) + r"\s*\{(.*?)\}", css, re.S)
            self.assertIsNotNone(block, selector)
            found = dict(re.findall(r"--s([0-4]):\s*(#[0-9a-fA-F]{6})", block.group(1)))
            return [found[str(i)].lower() for i in range(5)]

        light = segment_colours(":root")
        self.assertEqual(light, [c.lower() for c in COLOURS])
        self.assertEqual(segment_colours(':root:not([data-theme="light"])'),
                         segment_colours(':root[data-theme="dark"]'))
        self.assertEqual(segment_colours(":root:is([data-theme], :not([data-theme]))"), light)
