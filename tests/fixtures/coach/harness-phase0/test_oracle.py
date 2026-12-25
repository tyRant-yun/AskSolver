"""Phase-0 oracle checks; executable with stdlib, no application imports."""
import hashlib
import json
import os
from fractions import Fraction as F
from pathlib import Path
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent

def read(name):
    return json.loads((HERE/name).read_text(encoding="utf8"))

class IndependentOracle(unittest.TestCase):
    def test_frozen_bytes(self):
        subprocess.run([sys.executable, "-B", str(HERE/"oracle.py")], check=True)

    def test_coach_holdout_and_fault_inventory(self):
        h, faults = read("holdout-zh.json"), read("failure-matrix.json")
        bank = HERE.parent/"question-bank.zh.json"
        self.assertEqual(hashlib.sha256(bank.read_bytes()).hexdigest(), h["baseBankSha256"])
        self.assertEqual(h["baseBankCount"],32)
        self.assertEqual([x["id"] for x in h["cases"]],[f"H{i:02}" for i in range(1,19)])
        self.assertEqual([x["id"] for x in faults["cases"]],[f"F{i:02}" for i in range(1,21)])

    def test_weight_conservation(self):
        a=read("range-golden.json")
        self.assertEqual(F(a["wholeRangeMass"]),F(2390761,500000))
        self.assertEqual(sum(F(v["mass"]) for v in a["full"].values()),F(a["wholeRangeMass"]))
        self.assertEqual(sum(F(v["share"]) for v in a["full"].values()),1)
        for v in a["full"].values():
            self.assertEqual(sum(map(F,v["frequencies"])),1)
        for i in range(3):
            self.assertEqual(sum(F(v["wholeRangeBranchContribution"][i]) for v in a["full"].values()),F(a["wholeRange"]["frequencies"][i]))
        self.assertEqual(a["matched"]["pairCount"],4)
        self.assertEqual(F(a["matched"]["commonMass"]),F(496261,500000))
        self.assertEqual(sum(x["legal"] for x in a["legalCoverage"].values()),1128)
        self.assertEqual(a["legalCoverage"]["frontdoor-current-direct"]["legal"],55)
        self.assertEqual(F(a["incomplete"]["observedFraction"]),F(2058261,2390761))
        self.assertFalse(a["incomplete"]["exact"])
        self.assertEqual(F(a["zeroCompatible"][0]["jointMass"]),0)
        self.assertGreater(F(a["zeroCompatible"][1]["jointMass"]),0)
        # W=0 in observed archive is not proof missing legal combos also carry zero.
        self.assertGreater(a["legalCoverage"]["frontdoor-current-direct"]["absentLegal"],0)

    def test_draw_card_enumeration(self):
        a={x["id"]:x["facts"] for x in read("range-golden.json")["drawCases"]}
        self.assertEqual(a["FD-02"]["origin"],[{"suit":"h","kind":"backdoor"}])
        self.assertEqual(a["FD-02"]["current"],[{"suit":"h","kind":"direct"}])
        self.assertEqual(a["FD-03"]["current"],[])
        self.assertEqual(a["FD-04"]["current"],[{"suit":"s","kind":"direct"}])
        self.assertEqual(a["FD-05"]["current"],[{"suit":"s","kind":"made"}])
        self.assertEqual(a["FD-08"]["boardOnlyFlushSuits"],["h"])
        self.assertEqual(a["FD-16"]["boardOnlyStraightCompletionRanks"],["5","T"])
        self.assertEqual(len(a["FD-17"]["nominalCombinedCompletionCards"]),15)

    @unittest.skipUnless(os.environ.get("ASKSOLVER_HARNESS_FIXTURE_ROOT"),"explicit tiny public fixture root only")
    def test_frozen_public_archive_identity(self):
        d=read("archive-index.json")
        root=Path(os.environ["ASKSOLVER_HARNESS_FIXTURE_ROOT"])
        for row in d["files"]:
            p=root/row["name"]
            self.assertEqual(p.stat().st_size,row["bytes"])
            self.assertEqual(hashlib.sha256(p.read_bytes()).hexdigest(),row["sha256"])

if __name__=="__main__":
    unittest.main(verbosity=2)
