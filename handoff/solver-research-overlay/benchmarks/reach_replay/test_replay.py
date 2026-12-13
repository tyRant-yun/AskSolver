"""Small synthetic checks. No research archive, driver, network or device required."""
from array import array
from math import fsum
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

from batch import Audit
from game import CFG, HERE, compatible, joint, mask, normalize, targets
from metrics import assess, decisions, quantile, rollup


class Rules(unittest.TestCase):
    def test_chips_not_labels(self):
        sizes = [400, 660, 1000, 1500, 2000, 2400]
        self.assertEqual(targets(2000, 9000, 0, 100, 0), sizes)
        self.assertEqual(targets(2000, 3000, 0, 100, 0), sizes + [3000])
        self.assertEqual(targets(2000, 3001, 0, 100, 0), sizes)
        self.assertEqual(targets(2000, 9000, 400, 400, 0), [1800, 2360])
        self.assertEqual(targets(2000, 9000, 1800, 1400, 1), [4600, 5720, 9000])
        self.assertEqual(targets(2000, 9000, 4600, 2800, 2), [9000])
        self.assertEqual(targets(2000, 9000, 9000, 4400, 2), [])
        self.assertEqual(targets(11200, 4400, 0, 100, 0), [2240, 3696, 4400])
        self.assertEqual(targets(2000, 90000, 4600, 2800, 2), [])

    def test_blockers_and_joint_reach(self):
        seats = [list(map(mask, z)) for z in [["AsAd", "TcKh", "9s7s"], ["AdAs", "KhAh", "2dTc"]]]
        w = [[1., 3., 5.], [2., 4., 6.]]
        self.assertEqual(compatible(*seats, w[1]), [10, 2, 12])
        self.assertEqual(joint(seats, w), 76)
        self.assertEqual(joint(seats[::-1], w[::-1]), 76)
        with self.assertRaises(ValueError):
            mask("AsAs")

    def test_average_policy_only(self):
        self.assertEqual(normalize([0, 1, 0, 3], 2, 2), [[.5, .25], [.5, .75]])
        for flat in ([1, -1], [float("nan"), 2], [1.]):
            with self.assertRaises(ValueError):
                normalize(flat, 1, 2)

    def test_runout_and_missing_card(self):
        g = SimpleNamespace(chances={7: (400, 400), 9: (9000, 9000)},
                            nodes={7: {"actions": [{"card": i} for i in range(48)]}})
        values = {(7, c): ([[0 if c < 4 else 2], [0 if c < 4 else -2]], None) for c in range(48)}
        self.assertEqual(rollup(g, values), {7: [[2], [-2]]})
        g.nodes[7]["actions"][-1]["card"] = 0
        with self.assertRaisesRegex(ValueError, "missing runout"):
            rollup(g, values)

    def test_parent_decision_loss_and_extra_jam(self):
        # The first hand never calls in the stored policy. Its call must still be evaluated.
        g = SimpleNamespace(masks=[[mask("2c2d")], [mask("AsAd"), mask("KsKd")]],
                            nodes={1: {"actor": 1, "actions": [
                                {"action": "Fold"}, {"action": "Call", "toCbb": 400},
                                {"action": "Raise", "toCbb": 1800},
                                {"action": "Raise", "toCbb": 9000}]}},
                            weights={1: [[1.], [9., 1.]]}, turn_mass=20.,
                            turn_policy={1: [[0., 0.], [0., 0.], [1., 1.], [0., 0.]]})
        truth = [[0., 0.], [1., .875], [1.125, .75], [.25, 1.25]]
        candidate = [[0., 0.], [1.25, .875], [1.125, 1.], [.25, .125]]
        result = decisions(g, 1, candidate, truth, truth)
        self.assertEqual(result["near_hands"], 1)
        self.assertEqual(result["near_pct"], 90.)
        self.assertEqual(result["danger_pct"], 100.)
        self.assertEqual(result["loss_p99_bb"], .5)
        self.assertAlmostEqual(result["mean_loss_bb"], .1625)
        self.assertAlmostEqual(result["mae_bb"], .025)
        self.assertAlmostEqual(result["near_call_vs_ordinary_loss_bb"], .125)
        self.assertEqual(quantile([1., 2., 8.], [96., 4., 0.], .95), 1.)

    def test_pilot_is_bounded(self):
        self.assertLessEqual(CFG["budget_wall_s"], 540)
        self.assertLessEqual(CFG["refresh_limit"], .2)
        self.assertEqual(CFG["turn_bet_cbb"], [400, 2400])
        self.assertEqual(CFG["menu"]["maxOrdinaryRaises"], 2)
        self.assertEqual(CFG["menu"]["automaticJamSPR"], 1.5)


class Native(unittest.TestCase):
    def test_independent_ev_br(self):
        # Loading a DLL in a short-lived process allows Windows to remove it on exit.
        with tempfile.TemporaryDirectory(prefix="replay-toy-") as temp:
            dll = Path(temp) / "oracle.dll"
            subprocess.run(["g++", "-std=c++20", "-O3", "-Wall", "-Wextra", "-Werror",
                            "-ffp-contract=off", "-static", "-shared", HERE / "oracle.cpp",
                            "-o", dll], check=True, timeout=45)
            subprocess.run([sys.executable, "-B", HERE / "test_replay.py", "--toy", dll],
                           check=True, timeout=15)


def analytic(dll):
    t = unittest.TestCase()
    audit = Audit(dll)
    # OOP checks for a 100 cbb showdown or bets. IP can fold for -100 or call for +/-200.
    shape = SimpleNamespace(count=5, sizes=[2, 2], kids=array("i", [1, 2, 3, 4]),
                            meta=array("i", [0, 2, 0, 0, -1, -1, 0, 200, 1, 2, 2, 0,
                                             -1, 1, 0, 200, -1, -1, 0, 400]))
    masks = [array("Q", [mask(hand)]) for hand in ("AsAd", "KsKd")]
    weights = [[.4], [.7]]
    for direct in (False, True):
        for r, mix, ev0, br0, br1 in [(2, [1, 3], 137.5, 150., -100.),
                                     (1, [0, 0], -75., -50., 150.)]:
            ranks = [array("i", [r]), array("i", [3-r])]
            policy = [array("f", mix), array("f", [1., 1.])]
            result = audit.run(shape, masks, ranks, weights, policy, direct)
            ev, br = result
            t.assertAlmostEqual(ev[0][0], .7 * ev0)
            t.assertAlmostEqual(ev[1][0], -.4 * ev0)
            t.assertAlmostEqual(br[0][0], .7 * br0)
            t.assertAlmostEqual(br[1][0], .4 * br1)
            t.assertAlmostEqual(assess(result, weights, joint(masks, weights))["half_cbb"],
                                (br0 + br1) / 2)
        for blocked, dead in [(masks, True), ([masks[0]] * 2, False)]:
            ranks = [array("i", [0 if dead else 1]), array("i", [1])]
            values = audit.run(shape, blocked, ranks, weights, policy, direct)
            t.assertEqual(fsum(abs(v) for cols in values for col in cols for v in col), 0.)
        with t.assertRaisesRegex(ValueError, "truncated"):
            audit.run(shape, masks, ranks, weights, [array("f", [1.])] * 2, direct)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--toy":
        analytic(Path(sys.argv[2]))
    else:
        unittest.main()
