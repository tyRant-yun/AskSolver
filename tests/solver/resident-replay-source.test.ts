import { test } from "node:test";
import assert from "node:assert/strict";
import { assertSameReplayInput, parseReplayJson } from "../../runtime/engines/resident-replay-source.ts";

test("freeze rebinding permits formatting and order, not a changed value or dropped source field", () => {
  const wire = '{"format": "one", "pot": 200, "ranges": [{"AA": 0.5}, {"QQ": 1}]}';
  const rebuilt = '{"ranges":[{"AA":0.5},{"QQ":1}],"pot":200,"format":"one"}';
  assert.doesNotThrow(() => assertSameReplayInput(Buffer.from(wire), rebuilt));
  for (const invalid of [
    wire.replace("200","300"), wire.replace("0.5","0.6"), wire.replace('"one"','"two"'),
    wire.replace('"pot": 200','"pot": 200, "unknown": 0'),
  ]) assert.throws(() => assertSameReplayInput(Buffer.from(invalid),rebuilt), /CUDA_REOPEN_FAILED/);
});

test("duplicate keys do not become valid by overwriting a value, including escaped key spelling", () => {
  for(const raw of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"a":{"x":1,"x":1}}'])
    assert.throws(() => parseReplayJson(raw), /CUDA_REOPEN_FAILED/);
  assert.deepEqual(parseReplayJson('{"x": "colon: and \\"escaped\\"", "n":0}'), {x:'colon: and "escaped"',n:0});
});
