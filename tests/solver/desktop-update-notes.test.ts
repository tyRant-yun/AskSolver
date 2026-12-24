import test from "node:test";
import assert from "node:assert/strict";
import { updateNotes } from "../../src/app/desktop-update-notes.ts";

test("release change notes are textual, capped and backward compatible",()=>{
  assert.deepEqual(updateNotes(undefined,"old bridge"),["old bridge"]);
  assert.deepEqual(updateNotes([], "<script>bad</script>"),[]);
  assert.deepEqual(updateNotes([7,"<b>x</b>","a://x","[x](url)", "hidden\u202E", "New", "New", "Fix", "UX", "Speed", "Other", "Six"], "fallback"),["New","Fix","UX","Speed","Other"]);
  const result=updateNotes(["A".repeat(300)],"legacy");
  assert.equal(result[0].length,120);
  assert.ok(result[0].endsWith("…"));
});
