import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";

const [exe, source, memoryArg = "2147483648"] = process.argv.slice(2);
assert.ok(exe && source, "usage: node hu_wide_v1_gate.mjs SOLVER_EXE LOCAL_HU_REFERENCE_JSON [MEMORY_BYTES]");
const memory = Number(memoryArg);
assert.ok(Number.isSafeInteger(memory) && memory >= 128 * 1024 ** 2 && memory <= 3 * 1024 ** 3);
const sha = data => createHash("sha256").update(data).digest("hex");
const raw = readFileSync(source);
assert.equal(sha(raw), "e27c7dff45c60195c7bd6c5336c4bebac012f571bf81c7003e09773cae26fa0c");
const ref = JSON.parse(raw);
const board = ["8h", "7d", "2c"];
const open = ref.nodes.root.actions.find(a => a.id === "raise-to-2.5");
const call = ref.nodes[open.next].actions.find(a => a.id === "call");
assert.equal(ref.nodes.root.player, "SB");
assert.equal(ref.nodes[open.next].player, "BB");
assert.equal(call.outcome, "flop");
const weights = [call, open].map(a => Object.entries(a.weights).filter(([h,w]) => {
    assert.match(h, /^(?:[2-9TJQKA][cdhs]){2}$/);
    assert.ok(h.slice(0, 2) !== h.slice(2) && Number.isInteger(w) && w > 0 && w <= 10_000);
    return !board.includes(h.slice(0, 2)) && !board.includes(h.slice(2));
}));
assert.deepEqual(weights.map(r => r.length), [730, 1004]);
const ranges = weights.map(r => r.map(([h,w]) => h + ":" + w / 10_000).join(","));
const run = (args, input) => {
    const result = spawnSync(exe, args, { input, encoding: "utf8", windowsHide: true, timeout: 20_000, maxBuffer: 128 * 1024 });
    assert.ifError(result.error);
    return { code: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
};
const identity = run(["--describe"]);
assert.equal(identity.code, 0);
const engine = JSON.parse(identity.stdout);
assert.equal(engine.protocol, "riverline-independent-cli/1");
assert.match(engine.sourceCommit, /^[a-f0-9]{40}$/);

for (const [name, onlyCheck, expected] of [
    ["100bb-symmetric", false, [4929966, 3777210348]],
    ["100bb-bb-check", true, [857466, 596208852]],
]) {
    const menus = ["3300,7500", "5000,7500", "5000,10000"]
        .map(w => "1/" + (onlyCheck ? "-" : w) + "/" + w + "/@1:25000x/@1:25000x");
    const frame = ["riverline-flop-capacity/1", board.join(","), "500", "9750", "100", ...ranges, ...menus].join("\n") + "\n";
    const counts = run(["--memory-limit", String(128 * 1024 ** 2), "flop-capacity-compact-stdin"], frame);
    assert.equal(counts.code, 0);
    const [schema, ...fields] = counts.stdout.split("\t");
    assert.equal(schema, "flop-capacity/1");
    const stats = Object.fromEntries(fields.map(x => {
        const [key, value] = x.split("=");
        assert.match(value, /^\d+$/);
        return [key, Number(value)];
    }));
    assert.deepEqual([stats.nodes, stats.live_actions], expected);
    // Existing diagnostic progress entry: trace exactly where it rejects, never
    // try allocating a whole state bank or bypassing the Windows Job limit.
    const reject = run(["--memory-limit", String(memory), "flop-wide-progress-stdin", "2"], frame);
    assert.notEqual(reject.code, 0);
    assert.equal(reject.stdout, "");
    assert.match(reject.stderr, /memory-limit\t\d+/);
    const memoryFloor = {
        twoF64Banks: stats.live_actions * 16,
        threeF64Banks: stats.live_actions * 24,
        twoF32Banks: stats.live_actions * 8,
        peakTurnChildTwoF64Banks: stats.peak_turn_subtree_live_actions * 16,
        peakRiverTileTwoF64Banks: stats.peak_river_tile_live_actions * 16,
    };
    console.log(JSON.stringify({
        name, frameSha256: sha(frame), sourceCommit: engine.sourceCommit,
        capBytes: memory, stats, memoryFloor, failure: reject.stderr.split(/\r?\n/).at(-1),
        status: "capacity-diagnostic-only", solved: false,
    }));
}
