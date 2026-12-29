import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allCombos, handClasses } from "../../src/modules/study/domain.ts";
import {
  appendPreflopPage,
  type PreflopStudyQuery,
} from "../../src/modules/analysis/preflop-study.ts";
import {
  queryPreflopStudy,
  handoffPreflopStudy,
} from "../../runtime/analysis/preflop-study-source.ts";
import { queryHuV1 } from "../../runtime/analysis/hu-preflop-v1.ts";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-12, String(a) + " != " + b);
const cards = (c: string) => [c.slice(0, 2), c.slice(2)];
const combos = allCombos.map((c) => cards(c).sort().join(""));
const a = "AhAs",
  b = "AdAs",
  k = "KcKd";
const board = ["2c", "7h", "Js"];
const query = (
  path: number[],
  dataset: PreflopStudyQuery["dataset"] = "existing",
): PreflopStudyQuery => ({ path, dataset, offset: 0, limit: 200 });
function fixture(run: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "hu-study-fixture-"));
  const id = { id: "new-no-rake", version: "isolated-fixture" };
  const before = [
    process.env.ASKSOLVER_STRATEGY_CATALOG,
    process.env.ASKSOLVER_LOCAL_HU_DATA,
  ];
  try {
    process.env.ASKSOLVER_STRATEGY_CATALOG = join(dir, "catalog.json");
    process.env.ASKSOLVER_LOCAL_HU_DATA = dir;
    writeFileSync(
      join(dir, "catalog.json"),
      JSON.stringify({
        schema: "riverline-strategy-installation/1",
        studyPreflop: id,
        packages: [
          { ...id, format: "riverline-hu-blueprint/1", directory: "." },
        ],
      }),
    );
    run(dir);
  } finally {
    for (const [i, key] of [
      "ASKSOLVER_STRATEGY_CATALOG",
      "ASKSOLVER_LOCAL_HU_DATA",
    ].entries()) {
      if (before[i] === undefined) delete process.env[key];
      else process.env[key] = before[i];
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
const sbRoot: Record<string, number> = { [a]: 1, [b]: 0.5, [k]: 0.25 };
type Action = { kind: string; raiseTo?: number };
function example() {
  const call = { kind: "call" },
    fold = { kind: "fold" },
    open = { kind: "raise", raiseTo: 250 },
    three = { kind: "raise", raiseTo: 1000 };
  const path = [{ actor: "SB", ...open }];
  function node(
    sourceOffset: number,
    actor: string,
    path: (Action & { actor: string })[],
    actions: Action[],
    policy: (label: string) => number[],
  ) {
    return {
      sourceOffset,
      actor,
      path,
      actions,
      policy: {
        status: "candidate",
        rows: handClasses.map((h) => policy(h.label)),
      },
    };
  }
  return {
    contract: "riverline-hu-blueprint/1",
    id: "new-no-rake",
    treeHash: "",
    source: {
      sha256: sha("synthetic regression only"),
      kind: "cfr-candidate",
      label: "Isolated test only",
    },
    rules: {
      originPlayers: 2,
      effectiveStack: 10000,
      smallBlind: 50,
      bigBlind: 100,
      ante: 0,
      rake: "zero-assumed",
      amountUnit: "centibb",
      raiseSemantics: "raise-to-current-street",
    },
    comboOrder: [...combos],
    classOrder: handClasses.map((h) => h.label),
    rootRanges: [combos.map(() => 1), combos.map((c) => sbRoot[c] ?? 0)],
    // Deliberately put the root second. Public paths, not array offsets, identify actors.
    nodes: [
      node(2, "BB", path, [call, three, fold], (h) =>
        h === "AKo" ? [0.9, 0.1, 0] : [0.5, 0.25, 0.25],
      ),
      node(1, "SB", [], [open, fold], (h) =>
        h === "AA" ? [0.75, 0.25] : [0, 1],
      ),
      node(3, "SB", [...path, { actor: "BB", ...three }], [call, fold], () => [
        0.8, 0.2,
      ]),
    ],
  };
}
function install(
  dir: string,
  doc = example(),
  badFile = false,
  badTree = false,
) {
  const { contract, rules } = doc;
  const nodes = doc.nodes
    .slice()
    .sort((x, y) => x.sourceOffset - y.sourceOffset)
    .map(({ sourceOffset, actor, path, actions }) => ({
      sourceOffset,
      actor,
      path,
      actions,
    }));
  const canonical = (v: unknown): string =>
    Array.isArray(v)
      ? "[" + v.map(canonical).join(",") + "]"
      : v && typeof v === "object"
        ? "{" +
          Object.entries(v)
            .sort(([x], [y]) => (x < y ? -1 : 1))
            .map(([key, value]) => JSON.stringify(key) + ":" + canonical(value))
            .join(",") +
          "}"
        : JSON.stringify(v);
  doc.treeHash = sha(
    canonical({ contract, rules, nodes }) + (badTree ? "x" : ""),
  );
  const bytes = JSON.stringify(doc);
  writeFileSync(join(dir, "blueprint.json"), bytes + (badFile ? " " : ""));
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify({
      blueprint: {
        id: doc.id,
        sourceSha256: doc.source.sha256,
        treeHash: doc.treeHash,
        sha256: sha(bytes),
      },
    }),
  );
}
function read(q: PreflopStudyQuery) {
  let node = queryPreflopStudy(q);
  while (node.nextOffset !== null)
    node = appendPreflopPage(
      node,
      queryPreflopStudy({ ...q, offset: node.nextOffset }),
    );
  return node;
}
test("100bb HU candidate: independently enumerate blockers, actors, raise-to ledgers, paging and both flop factors", () =>
  fixture((dir) => {
    install(dir);
    const root = read(query([]));
    assert.equal(root.actor, 1);
    assert.equal(root.potBb, 1.5);
    assert.deepEqual(root.investedBb, [1, 0.5]);
    close(root.frequencies[0].frequency!, 9 / 14);
    const bb = read(query([0]));
    assert.equal(bb.actor, 0);
    assert.deepEqual(bb.actions, ["Call", "Raise(1000)", "Fold"]);
    assert.deepEqual(bb.investedBb, [1, 2.5]);
    let total = 0,
      flat = 0;
    const mass = new Map<string, number>();
    for (const c of combos)
      for (const [other, weight] of [
        [a, 0.75],
        [b, 0.375],
      ] as const) {
        if (cards(c).some((x) => cards(other).includes(x))) continue;
        total += weight;
        const ranks = cards(c)
          .map((card) => card[0])
          .sort()
          .join("");
        flat += weight * (ranks === "AK" && c[1] !== c[3] ? 0.9 : 0.5);
        mass.set(c, (mass.get(c) ?? 0) + weight);
      }
    close(total, 1225 * 1.125);
    for (const row of bb.items) {
      close(row.conditionalProbability!, (mass.get(row.combo) ?? 0) / total);
      if (!mass.has(row.combo)) {
        assert.equal(row.availability, "unreachable");
        assert.equal(row.allocation, null);
      }
      assert.equal(row.equity, null);
      assert.equal(row.evBb, null);
    }
    close(bb.frequencies[0].frequency!, flat / total);
    assert.ok(
      read({ ...query([0]), player: 1 }).items.every(
        (r) => r.allocation === null,
      ),
    );
    assert.equal(read(query([0, 1])).actor, 1);
    for (const [path, pot, stack, bbFactor, sbFactor] of [
      [[0, 0], 500, 9750, 0.5, 0.75],
      [[0, 1, 0], 2000, 9000, 0.25, 0.6],
    ] as const) {
      const out = handoffPreflopStudy({ ...query([...path]), board });
      assert.deepEqual([out.pot, out.stack], [pot, stack]);
      close(out.ranges[0]["6c6d"] / 10000, bbFactor);
      close(out.ranges[1][a] / 10000, sbFactor);
    }
    assert.throws(
      () =>
        handoffPreflopStudy({
          ...query([0, 0]),
          board,
          scenario: { potBb: 4, stackBb: 47 },
        }),
      /100BB/,
    );
    assert.throws(
      () =>
        queryPreflopStudy({
          ...query([]),
          scenario: { potBb: 2, stackBb: 50 },
        }),
      /原树/,
    );
    assert.throws(() => queryPreflopStudy(query([0, 8])), /来源树/);
    assert.throws(() => queryPreflopStudy(query([1, 0])), /已结束/);
    const page = queryPreflopStudy(query([]));
    assert.throws(
      () =>
        appendPreflopPage(page, {
          ...queryPreflopStudy({ ...query([]), offset: 200 }),
          source: { ...root.source, blueprintHash: "foreign" },
        }),
      /来源/,
    );
    install(dir, example(), true);
    assert.throws(() => queryPreflopStudy(query([])), /身份/);
  }));
test("HU rejects altered tree digests, actors, depths, units, accidental six-max, duplicate physical hands, illegal menus and invalid mass", () =>
  fixture((dir) => {
    install(dir, example(), false, true);
    assert.throws(() => queryPreflopStudy(query([])), /摘要/);
    for (const mutate of [
      (d: ReturnType<typeof example>) => {
        d.rules.originPlayers = 6;
      },
      (d: ReturnType<typeof example>) => {
        d.rules.effectiveStack = 5000;
      },
      (d: ReturnType<typeof example>) => {
        d.rules.raiseSemantics = "increment";
      },
      (d: ReturnType<typeof example>) => {
        d.source.kind = "synthetic-test";
      },
      (d: ReturnType<typeof example>) => {
        d.nodes[1].actor = "BB";
      },
      (d: ReturnType<typeof example>) => {
        d.nodes[1].actions[0].raiseTo = 199;
      },
      (d: ReturnType<typeof example>) => {
        d.nodes[0].actions[0].kind = "check";
      },
      (d: ReturnType<typeof example>) => {
        d.nodes[0].policy.rows[0][1] += 0.001;
      },
      (d: ReturnType<typeof example>) => {
        d.comboOrder[1] = cards(d.comboOrder[0]).reverse().join("");
      },
      (d: ReturnType<typeof example>) => {
        d.nodes.pop();
      },
    ]) {
      const doc = example();
      mutate(doc);
      install(dir, doc);
      assert.throws(() => queryPreflopStudy(query([])));
    }
  }));
function openFold() {
  const all = Object.fromEntries(combos.map((c) => [c, 10000]));
  const rest = (ranges: Record<string, number>, fraction: number) =>
    Object.fromEntries(
      Object.entries(ranges).map(([c, w]) => [c, w * fraction]),
    );
  const sb = { [a]: 8000 },
    bb = rest(all, 0.25);
  const decisions = (
    parentActorWeights: Record<string, number>,
    player: string,
    next?: string,
    raiseToBb?: number,
  ) => ({
    parentActorWeights,
    player,
    actions: [
      {
        id: "call",
        kind: "call",
        weights: rest(parentActorWeights, 0.5),
        outcome: next ? "flop" : "all-in-runout",
      },
      ...(next
        ? [
            {
              id: "attack",
              kind: raiseToBb ? "raise" : "all-in",
              next,
              raiseToBb,
              weights: rest(parentActorWeights, 0.25),
            },
          ]
        : []),
      {
        id: "fold",
        kind: "fold",
        weights: rest(parentActorWeights, next ? 0.25 : 0.5),
        outcome: "fold",
      },
    ],
  });
  return {
    status: "reference-only-not-certified",
    root: "root",
    sourceSha256: sha("open fold test"),
    nodes: {
      root: {
        player: "SB",
        parentActorWeights: all,
        actions: [
          {
            id: "open",
            kind: "raise",
            raiseToBb: 2.5,
            weights: sb,
            next: "bb",
          },
          {
            id: "fold",
            kind: "fold",
            outcome: "fold",
            weights: { ...all, [a]: 2000 },
          },
        ],
      },
      bb: decisions(all, "BB", "sb", 10),
      sb: decisions(sb, "SB", "four", 24),
      four: decisions(bb, "BB", "jam"),
      jam: decisions(rest(sb, 0.25), "SB"),
    },
  };
}
test("unknown-stack HU stays separate, ignores no blockers and refuses inconsistent outcomes and mismatched root identity", () =>
  fixture((dir) => {
    const doc = openFold();
    const write = () =>
      writeFileSync(
        join(dir, "hu-preflop-open-fold.json"),
        JSON.stringify(doc),
      );
    write();
    const q = query([0], "hu-open-fold");
    const node = read(q);
    assert.equal(node.stackBb, null);
    assert.equal(node.potBb, null);
    assert.equal(node.actor, 0);
    assert.equal(
      node.items.filter((r) => r.availability === "unreachable").length,
      101,
    );
    assert.ok(
      node.items
        .filter((r) => r.availability === "unreachable")
        .every((r) => r.allocation === null),
    );
    close(node.frequencies[0].frequency!, 0.5);
    assert.equal(
      queryPreflopStudy({ ...q, path: [0, 1, 1, 1, 0] }).status,
      "all-in",
    );
    assert.throws(
      () => handoffPreflopStudy({ ...q, path: [0, 0], board }),
      /自行填写/,
    );
    const out = handoffPreflopStudy({
      ...q,
      path: [0, 0],
      board,
      scenario: { potBb: 5, stackBb: 97.5 },
    });
    assert.equal(out.ranges[0]["2c2d"], undefined);
    assert.equal(out.ranges[1][a], 8000);
    assert.throws(() => queryHuV1(query([])), /候选来源/);
    writeFileSync(join(dir, "hu-preflop-v1.json"), JSON.stringify(doc));
    assert.throws(() => queryPreflopStudy(query([], "hu-v1")), /根行动/);
    doc.nodes.bb.actions[0].kind = "check";
    write();
    assert.throws(() => queryPreflopStudy(q), /行动与终点/);
  }));
