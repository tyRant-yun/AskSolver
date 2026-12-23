"""Run with the compact Python runtime, -I -B and the pinned solver root as argument."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve(strict=True)))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "desktop"))

from research_lock import handle
from study import archive, compact, store
from study.replay import Layout, Replay


# Synthetic, nonuniform combo weights with a blocker and a possible re-raise.
FRAME = b"""riverline-flop-capacity/1
2c,7d,Jh,9s,4c
2000
8000
100
AcAd:1,QcQd:0.5
KcKd:1,AcAh:1
-
-
1/7500/7500/jam/jam
"""


class RiverLock(unittest.TestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(TemporaryDirectory()))
        source = self.folder / "source.rls"
        game, tree = compact.geometry(FRAME)
        top = np.ones(tree.units[0], dtype="<f4")
        meta = compact.metadata(game, tree, dict(inputSha256="1" * 64, rounds=0))
        values, actions = Replay(game, tree, top).run(Layout(tree, trunk=True), 0, top)
        receipt = archive.save_banks(source, game, tree, meta, top, [(0, values, top, actions)])
        digest = receipt["manifestSha256"]
        self.source = self.enterContext(store.open_study(source, digest))
        self.plan = dict(studyId=digest, root=[], path=[1], mode="equilibrium", rounds=4,
                         rule=dict(kind="aggregate", action="fold", deltaPp=10))

    def test_aggregate_and_reopen(self):
        plan = dict(self.plan, path=[0, 1])
        preview = handle(self.source, dict(plan, action="preview"))
        self.assertEqual(preview["frozenAncestors"], [[]])
        self.assertAlmostEqual(preview["target"], 1/3 + .10)
        output = self.folder / "locked.rls"
        result = handle(self.source, dict(plan, action="solve", output=str(output)))
        self.assertEqual(result["reportSha256"], preview["reportSha256"])
        self.assertEqual(output.read_bytes()[-8:], b"RLSTUDY1")
        with store.open_study(output, result["manifestSha256"]) as derived:
            self.assertTrue(derived.verify())
            for evidence in (preview, result, derived.meta["provenance"]):
                self.assertEqual(evidence["referencePolicy"], "exact")
                self.assertEqual(evidence["referenceEncoding"], "raw-average-fp32")
            self.assertEqual(derived.meta["provenance"]["referencePath"], [0, 1])
            self.assertEqual(derived.meta["quality"], result["quality"])
            quality = result["quality"]["solution"]
            self.assertAlmostEqual(quality["targets"][0]["onReference"], preview["target"])
            self.assertEqual(quality["frozenAncestors"], [[]])
            self.assertEqual(derived.summary([])["frequencies"], [.5, .5])
            # Re-root inside the explicit S1 at a raising decision.
            sub = dict(self.plan, studyId=result["manifestSha256"], root=[1], path=[1],
                       action="preview", rule=dict(kind="ev", action="fold", deltaPp=0,
                                                   temperature=.05))
            reopened = handle(derived, sub)
            self.assertEqual(reopened["path"], [])
            self.assertEqual(reopened["referencePolicy"], "exact")
            self.assertEqual(reopened["referenceEncoding"], "explicit")
            with self.assertRaises(ValueError):
                handle(derived, dict(sub, referencePolicy="decoded"))
        self.assertAlmostEqual(self.source.summary([0, 1])["frequencies"][0], 1/3)

    def test_manual_response_and_refund(self):
        output = self.folder / "response.rls"
        plan = dict(self.plan, mode="response", root=[1],
                    rule=dict(kind="manual", rows={"KcKd": {"fold": .2}}))
        result = handle(self.source, dict(plan, action="solve", output=str(output)))
        self.assertEqual(result["affectedCombos"], 1)
        self.assertAlmostEqual(result["affectedMass"], .75)
        self.assertEqual(result["rounds"], 1)
        self.assertEqual(result["quality"]["solution"]["responseComparison"]["seat"], 0)
        with store.open_study(output, result["manifestSha256"]) as derived:
            self.assertEqual(derived.meta["provenance"]["referenceRoot"], [1])
            self.assertEqual(derived.summary([])["potBb"], 35)
            self.assertEqual(derived.summary([0])["potBb"], 20)
            self.assertEqual(derived.summary([1])["potBb"], 50)
            row = next(r for r in derived.page([], 1)["rows"] if r["combo"] == "KcKd")
            self.assertAlmostEqual(row["strategy"][0], .2)

    def test_refuse_invalid_plans(self):
        for changes in (dict(root=[0]), dict(mode="response"), dict(rounds=1001),
                        dict(path=[1, 0]), dict(studyId="2" * 64),
                        dict(rule=dict(kind="aggregate", action="fold", deltaPp=80)),
                        dict(rule=dict(kind="manual", rows={"KcKd": {"check": 1}}))):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                handle(self.source, dict(self.plan, action="preview", **changes))

    def test_decoded_reference_requires_known_encoding_and_opt_in(self):
        # Simulate the reader's post-decode interface on the small synthetic
        # window. The product archive integration exercises the codec itself.
        plan = dict(self.plan, referencePolicy="decoded")
        for version in (1, 2):
            encoding = f"river-positive-simplex/{version}"
            with self.subTest(encoding=encoding), patch.dict(self.source.meta, strategyEncoding=encoding):
                with self.assertRaisesRegex(ValueError, "量化"):
                    handle(self.source, dict(self.plan, action="preview"))
                for invalid in ("exact", "auto", None):
                    with self.assertRaises(ValueError):
                        handle(self.source, dict(plan, action="preview", referencePolicy=invalid))
                preview = handle(self.source, dict(plan, action="preview"))
                output = self.folder / f"decoded-{version}.rls"
                result = handle(self.source, dict(plan, action="solve", output=str(output)))
                self.assertEqual(result["reportSha256"], preview["reportSha256"])
                with store.open_study(output, result["manifestSha256"]) as derived:
                    for evidence in (preview, result, derived.meta["provenance"]):
                        self.assertEqual(evidence["referencePolicy"], "decoded")
                        self.assertEqual(evidence["referenceEncoding"], encoding)
        with self.assertRaises(ValueError):
            handle(self.source, dict(plan, action="preview"))
        with patch.dict(self.source.meta, strategyEncoding="river-positive-simplex/3"):
            for request in (self.plan, plan):
                with self.assertRaises(ValueError):
                    handle(self.source, dict(request, action="preview"))

    def test_decoded_reference_still_checks_other_branches(self):
        original = self.source.summary

        def inconsistent(path):
            node = original(path)
            if list(path) == [0]:  # Sibling of the lock point [1].
                node["ev"][0] += .01
            return node

        output = self.folder / "invalid.rls"
        with patch.dict(self.source.meta, strategyEncoding="river-positive-simplex/2"), \
                patch.object(self.source, "summary", inconsistent):
            for action in ("preview", "solve"):
                with self.subTest(action=action), self.assertRaisesRegex(ValueError, "重算结果不一致"):
                    handle(self.source, dict(self.plan, referencePolicy="decoded",
                                             action=action, output=str(output)))
        self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
