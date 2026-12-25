import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptCpuSaveProgress, cpuSaveResourcesSchema } from "../../contracts/solver/cpu-save-progress.ts";

const prepare = { phase:"prepare-frozen", group:null, completedGroups:0, totalGroups:null,
  encoderWorkers:2, elapsedSeconds:0, estimatedRemainingSeconds:null };
const writing = { ...prepare, phase:"write-bank", group:3, completedGroups:3, totalGroups:50,
  elapsedSeconds:20, estimatedRemainingSeconds:313.33 };

test("optional save-group telemetry validates native phase, typed counts and ETA threshold", () => {
  assert.deepEqual(acceptCpuSaveProgress(prepare),prepare);
  assert.deepEqual(acceptCpuSaveProgress(writing),writing);
  assert.equal(acceptCpuSaveProgress({...writing,completedGroups:2}), undefined);
  assert.equal(acceptCpuSaveProgress({...writing,group:"3"}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,totalGroups:2}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,elapsedSeconds:Infinity}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,estimatedRemainingSeconds:-1}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,encoderWorkers:9}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,phase:"fake-phase"}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,localFile:"C:/secret"}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,phase:"root-check",group:null}),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,totalGroups:49},acceptCpuSaveProgress(writing)),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,completedGroups:1,estimatedRemainingSeconds:null},acceptCpuSaveProgress(writing)),undefined);
  assert.equal(acceptCpuSaveProgress({...writing,phase:"flush-manifest",group:null,completedGroups:50,estimatedRemainingSeconds:0})?.completedGroups,50);
  assert.equal(acceptCpuSaveProgress({...writing,phase:"flush-manifest",group:null,completedGroups:1,totalGroups:1,estimatedRemainingSeconds:null})?.completedGroups,1);
});

test("save resource fallback cannot invent parallel workers or expose machine details", () => {
  const value = {encoderWorkers:1, encoderFallback:"memory-headroom"};
  assert.deepEqual(cpuSaveResourcesSchema.parse(value),value);
  assert.equal(cpuSaveResourcesSchema.safeParse({...value,encoderWorkers:2}).success,false);
  assert.equal(cpuSaveResourcesSchema.safeParse({...value,memory:1234}).success,false);
  assert.deepEqual(cpuSaveResourcesSchema.parse({encoderWorkers:2}),{encoderWorkers:2});
});
