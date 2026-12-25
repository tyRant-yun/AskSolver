"""Deterministic evidence-gate negatives; no solver or external process."""
import copy
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
import unittest

spec=spec_from_file_location("perf",Path(__file__).resolve().parents[2]/"scripts/solver-e2e-perf-gate.py")
perf=module_from_spec(spec); spec.loader.exec_module(perf)


def valid_fixture():
    """Fabricated unit-test record, never an actual benchmark receipt."""
    d="1"*64
    fields=dict(productCommit="a"*40,coreCommit="b"*40,evaluatorSha256=None,
        evaluatorIdentityReason="no evaluator invoked",sourceManifestSha256=d,gameSpecSha256=d,
        rangeSha256=d,legalTreeSha256=d,archiveManifestSha256=d,sourcePolicySha256=d,
        sourceFormat="rlp-physical-frozen-average/1",archiveFormat="policy-lossless-1",
        archiveMode="strategy-only",archiveValueSemantics="fixed-policy-metrics-on-demand",
        sourceRole="frozen-average-not-optimizer-checkpoint",sourceBytes=100,physicalNodes=3,
        physicalActionCells=4,representativeNodes=None,representativeReason="fixture",
        widths=[1,1],workerSha256=None,workerIdentityReason="fixture")
    stages=[]
    for n in perf.STAGES:
        if n in perf.FROZEN_NA or n=="open-first-ev":
            stages.append(dict(stage=n,status="not-applicable",seconds=None,reason="fixture",method="fixture"))
        else:
            stages.append(dict(stage=n,status="measured",seconds=.1,method="fixture"))
    for x in stages:
        if x["stage"] in ("open-first-strategy","turn","river","cache"):x["observationKind"]="policy-only"
        if x["stage"]=="cache":x.update(samples=3,percentiles=None,observationsSeconds=[.001,.001,.001])
        if x["stage"]=="cancel":x.update(scope="archive-checksum-read",acknowledged=True,archiveRetained=True)
    return dict(schema=perf.SCHEMA,tier="T0",method="synthetic-fixture",scope="archive-strategy",
        outcome="saved-verified-strategy-opened",runId="test",identity=fields,stages=stages,
        quality=dict(status="not-observed",unit="half-nashconv-fraction-root-pot",value=None,target=None,actualRounds=None),
        host=dict(platform="fixture",logicalCpu=1),disk=dict(sourceBytes=100,finalBytes=50,sampledPeakBytes=100,limitBytes=1000),
        resources=dict(samples=4,peakRssBytes=100,peakPrivateBytes=150,cpuSeconds=.5,peakVramBytes=None,
            vramStatus="not-applicable-host-only",limitsExceeded=False,memoryLimitBytes=1000,wallSeconds=1,timeLimitSeconds=10),
        verification=dict(checksum=True,sourceBankShaVerified=True,sourceUnchanged=True,archiveReopened=True,
            rootMetricsMaterialized=False,pathsSha256=d))


class EvidenceGate(unittest.TestCase):
    def test_unit_fixture_positive(self):
        r=valid_fixture(); self.assertIs(perf.validate(r,{"sourceBytes":100}),r)

    def test_identity_and_format(self):
        r=valid_fixture()
        with self.assertRaisesRegex(ValueError,"identity mismatch"):
            perf.validate(r,{"sourceManifestSha256":"2"*64})
        for key,value in (("sourceRole","optimizer-checkpoint"),("archiveValueSemantics","precomputed-full-ev"),
                          ("sourcePolicySha256",None),("workerIdentityReason",None)):
            bad=copy.deepcopy(r);bad["identity"][key]=value
            with self.subTest(key=key),self.assertRaises(ValueError):perf.validate(bad)

    def test_stage_absence_fake_time_and_metrics(self):
        r=valid_fixture()
        for change in (
            lambda x:x["stages"].pop(),
            lambda x:x["stages"].append(x["stages"][-1]),
            lambda x:x["stages"][0].update(seconds=float("nan")),
            lambda x:x["stages"][0].update(seconds=-1),
            lambda x:x["stages"][0].update(seconds=100),
            lambda x:x["stages"][8].update(status="measured",seconds=.01),
            lambda x:x["stages"][9].update(observationKind="ev"),
            lambda x:x["stages"][11].update(samples=100),
            lambda x:x["stages"][11].update(observationsSeconds=[10,10,10]),
            lambda x:x["stages"][-1].update(acknowledged=False),
        ):
            bad=copy.deepcopy(r);change(bad)
            with self.assertRaises(ValueError):perf.validate(bad)

    def test_resource_and_quality_false_success(self):
        r=valid_fixture()
        for change in (
            lambda x:x["resources"].update(samples=0),
            lambda x:x["resources"].update(peakVramBytes=0),
            lambda x:x["resources"].update(peakPrivateBytes=1001),
            lambda x:x["resources"].update(limitsExceeded=True),
            lambda x:x["resources"].update(timeLimitSeconds=.1),
            lambda x:x["disk"].update(sampledPeakBytes=10),
            lambda x:x["disk"].update(sourceBytes=200),
            lambda x:x["verification"].update(sourceUnchanged=False),
            lambda x:x["verification"].update(sourceBankShaVerified=False),
            lambda x:x["quality"].update(value=0.0),
            lambda x:x.update(outcome="failed"),
        ):
            bad=copy.deepcopy(r);change(bad)
            with self.assertRaises(ValueError):perf.validate(bad)

class FieldGuard(unittest.TestCase):
    def test_wddm_graphics_contexts_at_idle_are_not_compute_evidence(self):
        details=perf.wddm_processes(r"""
         Process ID : 11
          Type : C+G
          Name : C:\Windows\System32\dwm.exe
          Used GPU Memory : Not available in WDDM driver model
         Process ID : 22
          Type : G
          Name : C:\Programs\chrome.exe
        """)
        self.assertEqual(details[11],{"type":"C+G","name":"dwm.exe"})
        self.assertFalse(perf.wddm_busy({11,22},details,2,set()))
        self.assertTrue(perf.wddm_busy({11,22},details,60,set()))
        self.assertTrue(perf.wddm_busy({11,22,99},details,2,set())) # newly unseen PID
        self.assertTrue(perf.wddm_busy({11,22},details | {22:{"type":"C","name":"chrome.exe"}},2,set()))
        self.assertTrue(perf.wddm_busy({11,22},details | {22:{"type":"C+G","name":"unknown.exe"}},2,set()))
        self.assertTrue(perf.wddm_busy({11,22},details,float("nan"),set()))
