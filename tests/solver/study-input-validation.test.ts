import { test } from "node:test";
import assert from "node:assert/strict";
import { newStudyDraft, restoreStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import { studySpotIssues, validateStudySpot } from "../../src/modules/analysis/study-input-validation.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import { residentSettings } from "../../src/modules/analysis/gpu-adapter.ts";
const valid = { ...newStudyDraft, board: "2c 3d 7h", pot: "7.25", stack: "92", oop: "AcAd:37.125", ip: "KhKd:100" };

test("new drafts require physical inputs; both adapters fail closed", () => {
  assert.deepEqual([newStudyDraft.pot, newStudyDraft.stack, newStudyDraft.board], ["","",""]);
  assert.deepEqual(studySpotIssues(newStudyDraft), ["pot","stack","board","ranges"]);
  assert.deepEqual([newStudyDraft.oop,newStudyDraft.ip,newStudyDraft.name],["","",""]);
  for (const ranges of [{oop:""},{ip:""},{oop:"2c2d"},{ip:"AcAd"}]) {
    const spot={...valid,...ranges};
    assert.deepEqual(studySpotIssues(spot),["ranges"]);
    assert.throws(()=>compactFrame(spot));
    assert.throws(()=>residentSettings(spot,4,2048,true,""));
  }
  assert.throws(() => compactFrame(newStudyDraft));
  assert.throws(() => residentSettings(newStudyDraft, 4, 2048, true,""));
  const frame = compactFrame(valid).split("\n");
  assert.deepEqual(frame.slice(1,4), ["2c,3d,7h","725","9200"]);
  assert.equal(residentSettings(valid, 4, 2048, true,"").input.pot, 725);
});
test("wrong amount, duplicate card and wrong model street do not pass", () => {
  for(const override of [{pot:" "},{pot:"0"},{stack:"0"},{pot:"8.123"},{board:"2c 2c 7h"},{board:"2c 3d"},{board:"2c 3d 7h bad"},{model:"turn"},{oop:""}]){
    assert.ok(studySpotIssues({...valid,...override}).length);
    assert.throws(() => validateStudySpot({...valid,...override}));
  }
  for(const board of ["2c 3d 7h","2c 3d 7h 9s","2c 3d 7h 9s Jc"])
    assert.deepEqual(studySpotIssues({...valid,board}),[]);
});
test("a saved partial draft stays blank and explicit existing values survive restore", () => {
  const blank = restoreStudyDraft({ board:"", pot:"", stack:"", model:"compressed" });
  assert.deepEqual([blank.board,blank.pot,blank.stack],["","",""]);
  const absent = restoreStudyDraft({model:"compressed"});
  assert.deepEqual([absent.name, absent.pot, absent.stack, absent.board, absent.oop, absent.ip], ["","","","","",""]);
  const recovered = restoreStudyDraft({board:"Ah 9d 5s",pot:"14.5",stack:"88",model:"compressed"});
  assert.deepEqual([recovered.board,recovered.pot,recovered.stack],["Ah 9d 5s","14.5","88"]);
});
