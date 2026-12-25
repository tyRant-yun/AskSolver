# Desktop computation continuity (P0)

## Contract

The product shell exposes an engine-job panel from Study and Practice. The local runtime, rather than a mounted React component or the GPU streaming response, owns the job snapshot. The task card shows the immutable frozen input digest, public cards, pot, stack, actual engine, storage mode, round/group counts, elapsed time, engine phase and the exact server job identity. Opening a result explicitly uses the returned study digest or original RLP identity; clicking a recovery entry with no verified digest opens the library, not a guessed study.

A page change or browser reload does not cancel the CPU run or GPU solve. Starting a new job remains subject to the existing engine admission/ownership lock. Closing/restarting the runtime is different: its old in-flight snapshot becomes interrupted (not running, not resumable). The last twelve recent task summaries persist in the user data directory, with no private cards/range text or local paths. Disk writes occur at phase boundaries and terminal events, not every iteration. The previous RLP recovery and CPU research catalog remain the authorities for archives; this summary does not guarantee a previously crashed CPU training can resume.

The existing research/AI job journal is independent and still exposes its own exact status and recovery via the research tools. The older case-bound solver jobs already use their own journal and `?job=` route. Neither is relabeled as a desktop CPU/GPU job by this panel. The new panel covers desktop Compact CPU runs, GPU Resident solves and explicit GPU policy archive conversion. User drafts are not overwritten by an old job card; previous auto-opening remains limited to the originating mounted solve panel. No default, physics, precision, artifact format, or native computation change is bundled.

## Evidence and how to run

- Deterministic history, owner-scoped cancel, failure, identity, old runtime interruption: [desktop-compute-jobs test](../tests/solver/desktop-compute-jobs.test.ts).
- [Resident test](../tests/solver/resident-flop.test.ts) proves invalid admission and duplicate requests cannot impersonate the tracked active job.
- [Controlled worker test](../tests/solver/resident-training-cancel.test.ts) exercises the actual resident worker process launcher and cancel markers, including a solve with no caller progress consumer. It uses a tiny Python fixture, not GPU computation; cancellation during protected save stays rejected.
- Build the compact frontend (`VITE_COMPACT_TRIAL=1`), then use [check-compute-continuity.mjs](../scripts/check-compute-continuity.mjs) with a pinned CPU payload and a new disposable evidence directory. The test starts a 14,412-node 4×4 Compact CPU solve (one thread), checks actual bilingual Study→Practice→reload→same job→exact archive open, failed input, scoped cancel, and closed/reopened runtime. It never uses the user's active workspace. On exceptionally fast hardware the tiny job may complete before the click; the report records whether the running state and cancellation were actually observed, not a simulated pass.

Observed on the isolated Windows candidate: actual running before leaving and after Practice reload (473/1000 rounds rendered), actual cancellation, actual failure, exact result and restart history verified, zero browser errors. Five screenshots and JSON report in the acceptance evidence directory. No real CUDA run or full signed Product release claimed. The next production gate should bind the integrated frontend/runtime, GPU worker, and signed launcher's actual behavior, without repeating an expensive real wide-tree solve.

The separate [test impact planner](../scripts/test-impact-plan.mjs) now selects a small CPU continuity witness for touched job paths and during release, and the deterministic [product contracts](../scripts/product-contracts.mjs) include the history/identity test. No wide benchmark is needed for this UI change.
