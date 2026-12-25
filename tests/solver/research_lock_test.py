"""Run with the compact Python runtime, -I -B and the complete pinned Study source (or packaged study-runtime) as argument."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(sys.argv.pop(1)).resolve(strict=True)))
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "desktop"))

from research_lock import handle as budgeted_handle
from study import archive, compact, store
from study.evaluate import reports as evaluate
from study.rlp import from_spec
from research_lock import UNITS
from study.replay import Layout, Replay


def handle(db, plan):
    return budgeted_handle(db, plan, memory_bytes=1 << 30)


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

    def test_memory_change_blocks_solver_and_keeps_reference(self):
        from research_lock import LockMemoryError, MIB, OS_RESERVE
        plan = dict(self.plan, action="solve", output=str(self.folder / "locked.rls"))
        # First admit reconstruction; after reference evaluation finish,
        # another process consumes the free headroom.
        from research_lock import _request
        with patch("research_lock._available", return_value=4 << 30) as available:
            def changed(*args):
                result = _request(*args)
                available.return_value = OS_RESERVE + MIB
                return result
            with patch("research_lock._request", side_effect=changed), \
                 patch("research_lock.solve", side_effect=AssertionError("must not train")), \
                 self.assertRaises(LockMemoryError):
                handle(self.source, plan)
        self.assertFalse(Path(plan["output"]).exists())
        self.assertGreater(self.source.summary([])["absoluteReach"], 0)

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


class StreetLock(unittest.TestCase):
    def test_turn_bet_call_resets_river_bet_to_not_the_pot(self):
        menus = {s: [{"bet":"", "raise":""}, {"bet":"", "raise":""}]
                 for s in ("flop","turn","river")}
        menus["turn"][0]["bet"] = "50%"
        menus["river"][0]["bet"] = "50%"
        game, policy = from_spec(dict(format="riverline-resident-flop/1",
                 board=["2c","7d","Jh"], pot=200, stack=1000, minBet=100, streetMenus=menus,
                 ranges=[{"AcAd":1, "QcQd":.3}, {"KcKd":1, "AcKh":.6}]), [0,0,"9s"])
        with TemporaryDirectory() as folder:
            base = Path(folder)/"turn.rls"
            meta=dict(scope="complete-subtree", currency="bb", units=UNITS, gameId=game.identity(),
                      contextId="4"*64, game=dict(board=game.root.board, hands=game.hands), provenance=game.source)
            digest=store.write(base, meta, evaluate(game, policy))
            with store.open_study(base,digest) as db:
                lock=dict(studyId=digest, root=[], path=[1,1,"4c",1], rounds=1, mode="equilibrium",
                          rule=dict(kind="aggregate",action="fold",deltaPp=10), action="preview")
                preview=handle(db,lock)
                self.assertEqual(preview["board"],["2c","7d","Jh","9s","4c"])
                self.assertEqual(preview["actor"],1)
                self.assertAlmostEqual(preview["target"],db.summary(lock["path"])["frequencies"][0]+.1)
                self.assertIn([1],preview["frozenAncestors"])
                # Even a corrupted non-target chance sibling invalidates the experiment.
                summary=db.summary
                def bad(path):
                    row=summary(path)
                    if list(path)==[1,1,"4s",1]:
                        row["potBb"]+=1
                    return row
                with patch.object(db,"summary",bad), self.assertRaisesRegex(ValueError,"不一致"):
                    handle(db,lock)
                # No private row should be read for an archive whose bare runouts
                # alone exceed the budget.
                with patch.dict(db.meta["game"],hands=[["AA"]*1326,["KK"]*1326]), \
                     patch("research_lock.reports._rows",side_effect=AssertionError("unexpected private row read")), \
                     self.assertRaisesRegex(ValueError,"预算"):
                    handle(db,lock)

    def test_turn_facing_and_flop_facing_complete_allin_runout(self):
        deck = [r+s for r in "23456789TJQKA" for s in "cdhs"]
        for street, prefix in (("turn", [0, 0, "9s", 1]), ("flop", [1])):
            with self.subTest(street=street), TemporaryDirectory() as tmp:
                menus = {s: [{"bet":"", "raise":""}, {"bet":"", "raise":""}]
                         for s in ("flop", "turn", "river")}
                menus[street][0]["bet"] = "jam"
                spec = dict(format="riverline-resident-flop/1", board=["2c","7d","Jh"],
                            pot=200, stack=400, minBet=100, streetMenus=menus,
                            ranges=[{"AcAd":1, "QcQd":.2}, {"KcKd":1, "AcKh":.5}])
                game, baseline = from_spec(spec, prefix)
                game_id = game.identity()
                meta = dict(scope="complete-subtree", currency="bb", units=UNITS,
                            gameId=game_id, contextId="3"*64, game=dict(board=game.root.board,
                            hands=game.hands), provenance=game.source)
                base = Path(tmp)/"base.rls"
                digest = store.write(base, meta, evaluate(game, baseline))
                original = base.read_bytes()
                with store.open_study(base, digest) as db:
                    plan = dict(studyId=digest, root=[], path=[], rounds=1, mode="response",
                                rule=dict(kind="manual",rows={"KcKd":{"call":.8}}))
                    preview = handle(db, dict(plan, action="preview"))
                    self.assertEqual(preview["board"], list(game.root.board))
                    output = Path(tmp)/"derived.rls"
                    result = handle(db, dict(plan, action="solve", output=str(output)))
                    # Isolate lock effect from solver drift by comparing to the original
                    # with identical response privileges and the reference frequency.
                    null = Path(tmp)/"control.rls"
                    ctrl = handle(db, dict(plan, action="solve", output=str(null),
                                           rule=dict(kind="manual", rows={"KcKd":{"call":.5}})))
                    with store.open_study(output,result["manifestSha256"]) as derived, \
                         store.open_study(null,ctrl["manifestSha256"]) as control:
                        node = derived.summary([])
                        self.assertEqual(derived.meta["provenance"]["referenceStudyId"], digest)
                        self.assertEqual(node["actions"], db.summary([])["actions"])
                        self.assertEqual(node["potBb"], db.summary([])["potBb"])
                        self.assertEqual(node["potBb"], 6)
                        self.assertEqual(derived.meta["game"]["weights"], [v.tolist() for v in game.weights])
                        self.assertEqual(set(n["board"][-1] for n in derived.children([1])),
                                         set(deck)-set(node["board"]))
                        self.assertTrue(derived.verify())
                        self.assertTrue(control.verify())
                        p = next(r for r in derived.page([],1)["rows"] if r["combo"]=="KcKd")
                        self.assertAlmostEqual(p["strategy"][1],.8)
                        self.assertEqual(control.summary([])["frequencies"],db.summary([])["frequencies"])
                    self.assertEqual(base.read_bytes(),original)


# Worker must reject a tiny or absent trusted budget before opening private rows.
class MemoryAdmission(unittest.TestCase):
    def test_budget_is_required_and_precedes_source_access(self):
        from research_lock import handle, LockMemoryError
        from unittest.mock import Mock
        db = Mock()
        for value in (None, True, -1, float('nan'), 1024):
            with self.subTest(value=value), self.assertRaises(LockMemoryError):
                handle(db, {}, memory_bytes=value)
        db.summary.assert_not_called()

    def test_archive_reader_budget_before_open(self):
        from research_lock import reader_reservation, LockMemoryError, MIB
        with TemporaryDirectory() as directory, patch("research_lock._available", return_value=4 << 30):
            path = Path(directory) / "source.rls"
            path.write_bytes(b"{}" + (2).to_bytes(8, "little") + b"RLSTUDY1")
            for count in (None, True, -1, 1_000_000):
                with self.subTest(count=count), self.assertRaises(LockMemoryError):
                    reader_reservation(path, count, 300*MIB)
            self.assertGreater(reader_reservation(path, 10, 300*MIB), 256*MIB)

if __name__ == "__main__":
    unittest.main()
