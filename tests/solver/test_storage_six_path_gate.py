"""Contract negatives only: fabricated unit evidence is never runtime acceptance."""
import copy
from hashlib import sha256
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

spec = spec_from_file_location("gate", Path(__file__).resolve().parents[2]/"scripts/storage-six-path-gate.py")
gate = module_from_spec(spec); spec.loader.exec_module(gate)
P, C = 'a'*40, 'b'*40
D = lambda c: c*64


def canonical(obj):
    return sha256(json.dumps(obj, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


class GateContract(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.manifests = {}
        self.batch = dict(schema=gate.SCHEMA, scope="frozen-product", candidate=dict(productCommit=P, coreCommit=C),
                          batchId="UNIT-ONLY", sources={}, routes=[])
        stage = dict(schema="asksolver-storage-stage/1",productCommit=P,coreCommit=C,platform="UNIT",engines={})
        for b, c in (("cpu", "1"), ("gpu", "2")):
            data = self.raw(f"{b}/policy.data", b.encode())
            stage["engines"][b] = dict(sourceCommit=C,producerBuildSha256=D(c),sourceBuildSha256=D("4" if b=="cpu" else c),studySourceSha256=D(c),supportedProfiles=[x[0] for x in gate.MODES.values()],
                abiProbePassed=True,sourceManifestVerified=True,artifacts=[self.raw(f"{b}/UNIT-engine.bin",b.encode())])
            src = dict(format="asksolver-frozen-policy-source/1", backend=b,
                       encoding="physical-average/2" if b == "cpu" else "research-gpu-packed-native/1",
                       sourceCommit=C, buildSha256=stage["engines"][b]["sourceBuildSha256"], gameId=D(c), policySha256=data["sha256"] if b == "cpu" else None,
                       artifactSha256=data["sha256"], artifactBytes=data["bytes"], logicalPolicyBytes=4,
                       sourceQualitySha256=canonical({}), qualityBasis="not-evaluated")
            pin = canonical(src); policy = src["policySha256"] or D("9")
            self.batch['sources'][b] = dict(descriptor=self.json(f"{b}/source.json",src), sourceQuality=self.json(f"{b}/source-quality.json",{}), rawFiles=[data], origin="controlled-frozen-fixture")
            for j, (mode, (profile, layout, encoding)) in enumerate(gate.MODES.items()):
                key = f"{b}/{mode}"; m = sha256(key.encode()).hexdigest()
                self.manifests[m] = dict(layout=layout,storageMode=mode,blocks=[{}],meta=dict(gameId=src["gameId"],strategyEncoding=encoding,
                                    provenance=dict(frozenSource=src,frozenSourceSha256=pin,physicalPolicySha256=policy)))
                archive = self.raw(key+"/archive.rls", key.encode())
                phases=[dict(stage=s,status="measured",seconds=.01,method="unit fabricated") for s in gate.STAGES]
                r=dict(schema=gate.ROUTE_SCHEMA,status="succeeded",backend=b,productCommit=P,coreCommit=C,
                       requestedMode=mode,actualMode=mode,targetProfile=profile,frozenSourceSha256=pin,gameId=src["gameId"],
                       physicalPolicySha256=policy,archiveManifestSha256=m,jobId=key,logicalPolicyBytesConsumed=src["logicalPolicyBytes"],
                       targetIntent=dict(profile=profile,audit="writer-and-index",qualityAudit=False),
                       targetWitness=dict(profile=profile,mode=mode,layout=layout,strategyEncoding=encoding,valueCoverage="unit",
                           frozenSourceSha256=pin,physicalPolicySha256=policy,
                           verification=dict(byteScope="writer-index",numericAudit="not-independent",rootReadback=True,indexedOnAccess=True)),
                       dispatch=dict(entry="/api/compact" if b=="cpu" else "/api/analysis/resident-flop",producer="UNIT producer",productionPath=True,mode=mode,trainingStarted=False,
                           producerBuildSha256=D(c),request=dict(mode=mode,targetIntent=dict(profile=profile,audit="writer-and-index",qualityAudit=False)),
                           response=dict(status=200,jobId=key,archiveManifestSha256=m)),
                       verification=dict(sourceComplete=True,byteReadback="writer-index",rootSemantic=True,qualityBasis="not-evaluated",qualityTargetMet=None,independentNumericAudit=False),
                       inventory=dict(durableIntermediateRlpBytes=0,partialAfter=0),
                       catalog=dict(published=True,studyId=m,mode=mode,integrity="writer-index"),
                       performance=dict(saveSeconds=.2,sampledTempPeakBytes=100,sampledPeakRssBytes=200,archiveBytes=archive['bytes'],resourceSamples=3,limitsExceeded=False,
                           stages=phases,defaultPasses=dict(independentFp64Audit=0,fullByteReadback=0)))
                rows=[dict(board=["2c","7d","Jh","9s","4c"][:n],archiveManifestSha256=m,gameId=src['gameId'],freshReader=True,
                           kind="decision",actions=["check"],path=[],seat=0,
                           summary=dict(board=["2c","7d","Jh","9s","4c"][:n],actions=["check"]),page={}) for n in (3,4,5)]
                oracle=dict(source="independent-fixed-policy-oracle",frozenSourceSha256=pin,archiveManifestSha256=m,
                    scope="complete-blocks-sampled-values",archivedSourceTripleVerified=True,archivedPhysicalPolicySha256=policy,
                    missingArchivedBindingFieldsRejected=3,authenticatedBlocks=1,semanticBlocks=1,physicalRowsCompared=40,
                    rowsCompared=10,actionsCompared=12,supportMismatches=0,identityMismatches=0,
                    sampledPaths=[[],[0,0,"9s"],[0,0,"9s",0,0,"4c"]],frontPolicyExact=True,rawPolicyExact=True,
                    codecMaximumError=dict.fromkeys(gate.ERROR_LIMITS[mode],0),maximumError=dict.fromkeys(gate.ERROR_LIMITS[mode],0),
                    display=dict(reachDefinition="joint-mass",nearZeroJointMassThreshold=1e-12,reachableRows=7,nearZeroRows=2,blockedOrAbsentRows=1,
                                 evBb=0,actionEvBb=0,frequency=0,eq=0))
                faults=[]
                for fault in gate.FAULTS:
                    item=dict(fault=fault,observedRoute="product-save",frozenSourceSha256=pin,requestedMode=mode,sourceRetained=True,
                        retrained=False,catalogBefore=1,catalogAfterFailure=1,terminal="failed",partialAfter=0)
                    if fault=="cancel-save":item.update(observedStage="saving",terminal="cancelled")
                    if fault=="corrupt-unread-block":item.update(observedStage="before-catalog",corruptedBlock="unread-river",integrityVerified=False,
                        defaultGrade="writer-index",defaultReadRejected=True,explicitFullRejected=True)
                    if fault=="restart-recovery":item.update(freshProcess=True,recoveredSourceSha256=pin,recoveredArchiveOpened=True,recoveredArchiveByteVerified=True)
                    if fault=="budget-admission":item.update(terminal="blocked",encoderStarted=False)
                    faults.append(item)
                self.batch['routes'].append(dict(backend=b,mode=mode,route=self.json(key+"/route.json",r),archive=archive,
                    readback=self.json(key+"/readback.json",dict(jobId=key,rows=rows)),oracle=self.json(key+"/oracle.json",oracle),
                    faults=self.json(key+"/faults.json",faults),limits=dict(maxSaveSeconds=10,maxTempBytes=1000,maxRssBytes=1000)))
        self.batch["runtimeStage"]=self.json("UNIT-stage.json",stage)

    def raw(self,path,content):
        p=self.root/path;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(content)
        return dict(file=path,bytes=len(content),sha256=sha256(content).hexdigest())

    def json(self,path,obj):return self.raw(path,json.dumps(obj).encode())

    def edit(self,route,kind,fn):
        path=route[kind]['file']; obj=json.loads((self.root/path).read_text()); fn(obj);route[kind]=self.json(path,obj)

    def validate(self,batch=None):
        # A stub manifest reader is confined to this fabricated unit test.
        return gate.validate_batch(batch or self.batch,gate.Evidence(self.root,1000000),P,C,canonical,
            lambda _path,pin,_rows: self.manifests[pin],canonical,self.verify_target)

    @staticmethod
    def verify_target(intent, actual, source, *, start_street, consumed_policy_sha256, consumed_policy_bytes, release_gate):
        # Stub restricted to unit tests; production CLI imports actual Core.
        gate.require(intent["profile"]==actual["profile"] and source["logicalPolicyBytes"]==consumed_policy_bytes and
                     actual["physicalPolicySha256"]==consumed_policy_sha256 and
                     actual["frozenSourceSha256"]==canonical(source) and
                     actual["verification"]["byteScope"]==("full-readback" if release_gate else "writer-index"), "unit target mismatch")

    def test_unit_positive_six_and_scope(self):
        r=self.validate();self.assertEqual(len(r['routes']),6);self.assertIn('live GPU transfer',r['excludes']);self.assertEqual(r['acceptanceByteReadback'],'full-independent-lab-only')

    def test_missing_duplicate_or_wrong_candidate_fails_batch(self):
        for change in (lambda x:x['routes'].pop(),lambda x:x['routes'].__setitem__(0,copy.deepcopy(x['routes'][1])),lambda x:x['candidate'].update(coreCommit='c'*40)):
            b=copy.deepcopy(self.batch);change(b)
            with self.assertRaises(ValueError):self.validate(b)

    def test_profile_or_producer_or_mixed_source(self):
        for change in (lambda r:r.update(actualMode='compact'),lambda r:r['dispatch'].update(productionPath=False),lambda r:r.update(frozenSourceSha256=D('f')),lambda r:r.update(physicalPolicySha256=D('e')),lambda r:r['dispatch'].update(trainingStarted=True)):
            with self.subTest(change=change):
                e=self.batch['routes'][0];p=self.root/e['route']['file'];old=p.read_bytes();self.edit(e,'route',change)
                with self.assertRaises(ValueError):self.validate()
                e['route']=self.raw(e['route']['file'],old)

    def test_source_build_manifest_and_native_producer_are_not_interchangeable(self):
        # Positive fixture CPU source pin differs from executable pin; GPU may be equal.
        self.assertEqual(len(self.validate()['routes']),6)
        stage_ref=self.batch['runtimeStage'];old=(self.root/stage_ref['file']).read_bytes()
        stage=json.loads(old);stage['engines']['cpu']['sourceBuildSha256']=stage['engines']['cpu']['producerBuildSha256']
        self.batch['runtimeStage']=self.json(stage_ref['file'],stage)
        with self.assertRaisesRegex(ValueError,'frozen source producing build'):self.validate()
        self.batch['runtimeStage']=self.raw(stage_ref['file'],old)
        e=self.batch['routes'][0];self.edit(e,'route',lambda x:x['dispatch'].update(producerBuildSha256=D('4')))
        with self.assertRaisesRegex(ValueError,'actual staged frozen-source Product route'):self.validate()

    def test_default_must_not_claim_full_or_duplicate_expensive_audit(self):
        for change in (lambda r:r['verification'].update(byteReadback='full'),lambda r:r['catalog'].update(integrity='verified'),lambda r:r['verification'].update(independentNumericAudit=True),lambda r:r['performance']['defaultPasses'].update(independentFp64Audit=1),lambda r:r['performance']['defaultPasses'].update(fullByteReadback=1),lambda r:r['verification'].update(qualityTargetMet=True)):
            e=self.batch['routes'][0];old=(self.root/e['route']['file']).read_bytes();self.edit(e,'route',change)
            with self.assertRaises(ValueError):self.validate()
            e['route']=self.raw(e['route']['file'],old)

    def test_cancel_recovery_and_unread_river_negative(self):
        e=self.batch['routes'][0];old=(self.root/e['faults']['file']).read_bytes()
        for fault,change in (("cancel-save",dict(observedStage="checksum-post-save")),("corrupt-unread-block",dict(defaultReadRejected=False)),("corrupt-unread-block",dict(defaultGrade="verified")),("corrupt-unread-block",dict(explicitFullRejected=False)),("restart-recovery",dict(retrained=True)),("budget-admission",dict(encoderStarted=True))):
            self.edit(e,'faults',lambda arr:next(x for x in arr if x['fault']==fault).update(change))
            with self.assertRaises(ValueError):self.validate()
            e['faults']=self.raw(e['faults']['file'],old)

    def test_archived_mode_and_provenance_rechecked(self):
        m=list(self.manifests.values())[0];m['layout']='physical-2'
        with self.assertRaisesRegex(ValueError,'archive layout'):self.validate()
        m['layout']='physical';m['meta']['provenance']['physicalPolicySha256']=D('f')
        with self.assertRaisesRegex(ValueError,'policy pin'):self.validate()

    def test_semantics_and_resource_limits_and_no_intermediate(self):
        e=self.batch['routes'][0];self.edit(e,'oracle',lambda x:x.update(supportMismatches=1))
        with self.assertRaisesRegex(ValueError,'oracle'):self.validate()
        self.edit(e,'oracle',lambda x:x.update(supportMismatches=0));self.edit(e,'route',lambda r:r['inventory'].update(durableIntermediateRlpBytes=1))
        with self.assertRaisesRegex(ValueError,'intermediate'):self.validate()
        self.edit(e,'route',lambda r:r['inventory'].update(durableIntermediateRlpBytes=0));self.edit(e,'route',lambda r:r['performance'].update(sampledPeakRssBytes=1001))
        with self.assertRaisesRegex(ValueError,'budget'): self.validate()

    def test_actual_archive_source_triple_and_all_missing_fields_negatives_required(self):
        e=self.batch['routes'][0];old=(self.root/e['oracle']['file']).read_bytes()
        for change in (lambda x:x.pop('archivedSourceTripleVerified'), lambda x:x.update(archivedPhysicalPolicySha256=D('f')),lambda x:x.update(missingArchivedBindingFieldsRejected=2)):
            self.edit(e,'oracle',change)
            with self.assertRaisesRegex(ValueError,'actual archived provenance'):self.validate()
            e['oracle']=self.raw(e['oracle']['file'],old)

    def test_full_codec_exact_and_independent_float_error_are_distinct(self):
        e=self.batch['routes'][0]
        self.edit(e,'oracle',lambda x:x['maximumError'].update(evBb=1e-7))
        self.assertEqual(len(self.validate()['routes']),6)
        self.edit(e,'oracle',lambda x:x['codecMaximumError'].update(evBb=1e-7))
        with self.assertRaisesRegex(ValueError,'profile codec error'):self.validate()
        self.edit(e,'oracle',lambda x:x['codecMaximumError'].update(evBb=0))
        self.edit(e,'oracle',lambda x:x.update(rawPolicyExact=False))
        with self.assertRaisesRegex(ValueError,'lossless'):self.validate()
        self.edit(e,'oracle',lambda x:x.update(rawPolicyExact=True,semanticBlocks=0))
        with self.assertRaisesRegex(ValueError,'block coverage'):self.validate()

    def test_cached_evidence_same_size_and_mtime_replacement_is_rejected(self):
        item=self.raw('cached.bin',b'good')
        witness=gate.Evidence(self.root,1000)
        path=witness.resolve(item);st=path.stat()
        replaced=self.root/'replacement.bin';replaced.write_bytes(b'evil')
        os.utime(replaced,ns=(st.st_atime_ns,st.st_mtime_ns))
        os.replace(replaced,path)
        with self.assertRaisesRegex(ValueError,'artifact changed during batch'):
            witness.resolve(item)

    def test_actual_raw_artifact_tamper_or_path_escape_rejected(self):
        e=self.batch['sources']['cpu']['rawFiles'][0];(self.root/e['file']).write_bytes(b'bad')
        with self.assertRaises(ValueError):self.validate()
        e['file']='../other.data'
        with self.assertRaisesRegex(ValueError,'unsafe evidence path'):self.validate()


if __name__ == '__main__':
    unittest.main()
