# Flop196 / batch library planning foundation (v1, dry run)

This is a **no-training planning tool**, not a shipped "solve 196" button. It does not probe a GPU, send network requests, reserve storage, create studies, or call a model. No real user's range, directory or job is installed as a default.

## Panel design

The default research panel is `flop196-texture/1`, defined in [flop-batch-panel.ts](../../src/modules/analysis/flop-batch-panel.ts). Its design deliberately covers multiple textures rather than optimizing a distance metric over solved strategies.

| Group | Selected rank patterns | Variants | Jobs |
|---|---|---|---:|
| Unpaired | AKQ AJT AK7 AT6 A72 A54 A32 KQJ KJ8 KQ4 K83 QJT Q95 Q72 JT9 J96 J73 T98 T85 T62 987 975 942 876 852 765 742 654 642 432 | Rainbow, monotone, high+middle suited, high+low suited, middle+low suited | 150 |
| Paired | AAK AA7 AA2 KK8 QQJ JJ3 TT9 998 774 442; AKK AQQ A77 A22 KJJ K55 QTT 988 866 433 | Rainbow or singleton shares suit with one of the pair | 40 |
| Trips | AAA KKK JJJ 888 555 222 | Three suits | 6 |

The high-card patterns probe rank leverage and overcards; connected patterns from AKQ/JT9 through 987/654/432 probe different nut and draw distributions; gapped and disconnected patterns probe straight density and lower-card clusters; paired samples vary the outstanding card, pair rank and their order. Trips sample across six ranks. Distinguishing the **location** of the two-tone pair matters: high/high two-tone is not equivalent to high/low on different ranks. These are reasons to include a diverse panel, not proof that any specific preflop range has the most representative EVs.

The existing geometry catalog enumerates 22,100 physical flops and 1,755 full-suit orbits. This panel covers 196 distinct geometric orbits (11.17% of canonical jobs), which contain 2,424 physical flops under **unconstrained global** suit permutation. 199 is a separately opted-in extension adding **exact** 8h7d2c, 9c6s2d and Qs8h4d; its geometry count is 2,496 physical boards. J97 remains held out; do not use the holdout to tune the panel.

A geometric orbit says nothing about the player's range. We accept one simultaneous permutation of the board and both original physical range weight maps, not one per player, not equal hand-class labels, and not a mapping that preserves only post-blocking weights by chance. Missing combo and zero weight are equivalent; every positive weight is compared exactly. Locks are explicitly excluded from this initial profile; a future lock-aware planner needs the same transform to preserve each node's identity and combination constraint. Outside the proven invariant subgroup, solve the actual different board or show it as unsupported. Existing files need independent matching of spec, worker, precision/quality, and publication receipt; matching a board/orbit is not enough. No actual suit-based archive transformation/reconstruction is implemented.

For each exact board B, the conditional physical deal chance under the frozen ranges is

`compatible pair weight avoiding B / (original compatible pair weight × C(48,3))`.

The planner computes the numerator without inventing strategy values, using card marginals and a cancellation-safe positive fallback. All four private cards must be disjoint. It weights only physical boards provably equivalent under the same invariant permutation. It does **not** claim equal texture probabilities, estimate unselected outcomes, or multiply file counts by suit-orbit size. Selected exact coverage is not the same as representative statistical accuracy; a proper population estimator needs an explicit sampling design and validated error. Even an orbit with zero reach is a geometrical orbit; its plan row is zero-reach and cannot become a job.

## Try the actual dry-run entry point

Use the [public synthetic fixture](../../tests/fixtures/flop-batch-dry-run.json) to test the planner, not to price poker workload. Use a new host-owned temporary directory and do not pass the installed research data directory.

    node --import tsx scripts/flop-batch-plan.ts plan tests/fixtures/flop-batch-dry-run.json PLAN_DIR
    node --import tsx scripts/flop-batch-plan.ts inspect PLAN_DIR/PLAN_ID.json
    node --import tsx --test tests/solver/flop-board-catalog.test.ts tests/solver/flop-batch-library.test.ts tests/solver/flop-batch-plan.test.ts
    npm run typecheck

The recipe requires both original ranges, pot/effective stack, all street menus, iteration/preflight limits and VRAM cap; it does not infer an approved HU 8 bb case. Current foundation supports only GPU-only current resident DCFR, Direct Full, no locks. The 199 extension must be requested explicitly. A null worker-build digest deliberately permits planning but not binding a real preflight. Each row with nonzero joint support freezes the **same existing Product request contract** as a single-board solve (uses residentSettings and freezeResidentFlop). A changed tree rules source, worker pin, Study source pin, board, constraint, range, pot, storage profile or stopping policy yields a different plan identity. An old manifest is preserved, never silently rewritten by an updated planner.

Actual Windows execution on original Product baseline with the AA/KK, pot 2 bb, stack 4 bb fixture: 196 rows, 194 needs-preflight and 2 zero-reach; 2,424 geometric/invariant physical boards of which 2,416 reachable. Exact conditional chance 0.10800185013876067. CLI create → independent-process inspect → repeated create produced identical plan ID and counts. That means plan persistence works, **not that any of the 194 rows fits**. Tests exercise durable receipt records using a synthetic in-process host preflight only; no real device resource or solver result is implied.

## Resource and durable execution boundary

The old HuFlopBatchRunner is a four-board, anchored legacy fixed-range tool; preflight creates real case/spec artifacts and state resides in browser localStorage. Do not increase its cap, invent an anchor, or start a second scheduler. Desktop local ports can change; localStorage alone is not a durable batch ledger.

The new planner supplies a host-only adapter contract: bind a real `residentApi({ op: "plan", directFull: true, request })` result from the pinned installed worker, checking board input hash, worker build and resource kinds (VRAM, host commit, encoding, disk, library). The caller measures the installed build identity through existing authentication; only the in-process host may invoke this binding. Public JSON files, GUI input and test fixtures are never admission evidence. Binding rejects contradictory supported/resource flags. Observations are immutable records keyed to plan/input/build, fsynced before exclusive local publication, with no automatic resume or replacement. Unknown temporary storage keeps capacity incomplete.

A serial estimate must count initial free space separately from pre-existing retained library files, sum the distinct retained output estimates, reserve explicit user-specified headroom, and bound the peak of accumulated archives + current final file + its own extra temporary/work/validation bytes. In Direct Full the temporary archive becomes the final file; do not count the same allocation twice, but do count any coexisting staging copy, quarantine or retained RLP on a failure. Do not count RAM decode scratch as disk; the separate host-commit result must pass. Also compare total retained bytes with library remaining quota. Missing board observations, unsupported resources, unknown temporary disk, or changed build leave the aggregate estimate incomplete. Estimate is advisory: at actual dispatch recheck live commit/free VRAM/free disk/other reservations, because a device probe is not a reservation. No silent CPU fallback, smaller menus, dropped river branches or lowered precision.

### Executor sequencing, required before enabling any batch button

| State | Transition and evidence |
|---|---|
| Draft → paused plan | User supplies explicit settings; immutable plan ID, row input hashes and build contract persisted |
| Needs preflight → observed | Real API call, authenticated worker identity, per-board measurement, durable observation. A rejected row is blocked; an observation can expire. |
| Observed → admitted | User confirms resource/pilot scope; shared solver-wide lease, fresh preflight and quota checks. Only one row active. |
| Admitted → submitting | Persist deterministic key from planId+board input+execution recipe before dispatching |
| Submitting → running | Atomically bind key to native job UUID and authoritative worker receipt with same full physical input identity |
| Running → publishing | Preserve real staged bytes, worker/save status and recovery markers |
| Publishing → completed | Register and reread using existing managed-study transaction and exact manifest digest; root + representative non-root/river query when applicable. Then record index of published artifact and actual bytes/quality, never a placeholder. |
| Failure / interrupted / unknown | Classify VRAM, commit, disk/quota, timeout, device, rejection, busy, cancellation, save failure, quality and publication/recovery separately. Preserve the candidate/receipt. If submission is ambiguous never automatically train again. |
| Pausing / restart | Pause after the current durable board boundary. Existing job may continue; no new launch until exact job and publication reconciliation completes. Cancel only through worker-supported states; save/recovery may be noncancellable. |

The current resident API creates its own job UUID on solve; it does not accept the durable caller's idempotency key and cannot promise exactly-once dispatch on response loss. Existing `canReadPolicy`, recoverFull, managed-study publication and worker locks each cover specific boundaries, not this new cross-job identity. Hence this PR does **not** implement a running/completed state or wire launch buttons. Before solving, add explicit host-owned mapping from deterministic row key to worker UUID, reconcile old exact receipts, enforce one writer shared with single-study GPU + CPU resource admission, and use server-owned durable state instead of one browser tab. Test process loss before/after dispatch and during pending publication. Unknown owner/recovery leases must fail closed. Never treat residual Full or a same-size file as a completed result.

## Measured pilot proposal

Do not start 196 or 199 solves. First settle the user-approved profile. Preflight selected boards without training to understand topology/memory spread; compare on the same per-board physical ranges and stop conditions. Use only 6–8 selected pilot boards at first, with the heaviest predicted member included if affordable. Initial candidates: AKQ rainbow (broadway wet), A72 rainbow/two-tone/monotone (suit contrast), 876 two-tone (low/middle connected), 442 rainbow or A22 two-tone (paired), a trips board; substitute within strata based on actual predicted live cells/peak. Keep J97 separate for evaluating any abstraction recommendation; do not tune on it.

If explicitly authorized, solve each pilot serially. Freeze each policy once. Compare actual Full bytes and, where a compatible frozen source exists, Standard/Compact from that same policy separately, not separately trained results. Direct Full cannot necessarily recreate a missing frozen RLP; do not promise conversions it cannot perform. Record per-board:
- exact request/build/algorithm/menu/storage hashes, live weighted ranges, action cells and nodes;
- preparation, train-only, periodic/final quality, save, byte verification vs semantic verification, first real readback; report peak RSS/VRAM and free disk nadir;
- retained file byte size, every simultaneous temporary/copy, final verified manifest and actual quality/stop cause;
- blocked/unsupported/error codes and resource estimates vs actuals.

Use stratified per-job sizes and their ranges, with unmeasured strata clearly flagged. One observation per stratum does not establish confidence intervals and 196×mean from a different profile is not a fact. Observe suit-reuse safety and conditional weights separately from archive economics. Stop on any budget mismatch, admission failure, checksum/identity/quality inconsistency or inability to reopen. Reassess storage tiers, estimated total duration and whether the batch is worth running only after the paired pilot. No batch autosubmission is authorized by this read-only plan.

## Next review

Review `runtime/analysis/flop-batch-library.ts` (recipe, physical probability, exact freeze identity, immutable records, resource estimates), `src/modules/analysis/flop-batch-panel.ts` (selection and two-range invariants) and the entry point/tests. The CLI and tests are sufficient to accept the planning foundation, not the user-facing scheduler. Later UI is one explicit batch setup alongside the existing workbench, with visible estimated versus measured counts, blocked rows and pause/reconcile state. It must not disrupt the single-study workflow or make all rows default-ready. No user archives, release payload, Core files or live native solver were changed in this task.
