# Locked comparison scope: HU core, round 1

Version 1. Fix these benchmark cases before timing the new core. This is separate from the original six flop/turn stress fixtures in cases.json, which remain unchanged.

| Case | Starting board | Range |
| --- | --- | --- |
| river-dry | 2c 7d Jh 9s 4c | Symmetric full |
| river-paired | Qs Qd 4c 2s 8c | Weighted IP |
| turn-connected | 8s 7h 2d 6c | Weighted IP |
| turn-monotone | Ts 9s 8s 2h | Symmetric full |
| flop-rainbow | 8s 7h 2d | Symmetric full |
| flop-paired | Qs Qd 4c | Weighted IP |

Both seats include every board-disjoint physical combo. Symmetric full assigns 1 to all combos; weighted IP assigns 1 to IP pocket pairs, 1/4 to other IP combos, and 1 to all OOP combos. Both seats have 2,000 centibb effective stacks and a starting pot of 200. Every street allows both players to open for 50% or 100% pot and raise by an increment of 50% or 100% of pot after matching. Minimal open: 100 centibb. Max raises per street: 2. No rake, locks, lossy quantization or silent action/tree changes. Round monetary amounts half-up to centibb, skip sub-minimum raises except a cap-induced short all-in, cap at effective stack, compare the actual resulting tree before any timing, and don't declare parity if either backend models different legal actions. Lossless isomorphism may be compared in a separately labeled series if the reverse mapping also reproduces every requested row. Fixtures can be infeasible on this laptop; flag those and report capacity separately instead of pruning.

Primary comparison: fastest defensible old product core baseline, starting with the CPU/Rayon build below; include old CUDA on its supported fixtures if faster and exact. Compare same machine, input, tree, output coverage and external half NashConv <= 0.50 centibb. Clock from submission to the first usable root query and a reusable solution artifact. Record builds, roots, output sizes, completion, peak memory, and phase times; test 3 cold and 7 warm paired observations separately. Use cold median as the primary end-to-end ranking, warm results and 1.0/0.10 centibb as separately labeled comparisons. Target geometric mean gain above 1 only when all six matched comparisons exist; disclose any regressions. Timeouts and different trees are never wins. The six cases are not currently runnable on the independent solver.

## Legacy runner discovery (observed, not a matched run)

The old portable CPU package's validate-river subcommand rejects the historical schema-8 streetMenus payload; do not drive that command for this comparison. The old CPU/Rayon build below accepted the unchanged historical wide river payload, produced a root query and native artifact, and reported quality-target after 30 iterations with 0.33597278594970703 centibb. This is a CLI smoke with self-reported quality; it is not an independent timing baseline on any locked case.

- Binary: E:/riverline-solver/.artifacts/cpu-gpu/parallel/release/riverline-solver.exe
- SHA256: e1d30beaf10751d91196649c26c05372f0ea565c5826e58578e98d599e875a37
- Engine commit in report: 9d1509fe5077d019825f833eed04b16d342dfda1
- Interface: measure-general-postflop INPUT.json OUTPUT.json, also emits OUTPUT.json.native.bin
- Smoke input: E:/riverline-solver/benchmarks/solver/native-backends-2026-12-10/river.json (hashed in cases.json).
- Root fields include strategy, action EV, reach/weights, equity, and own legal actions. Real comparison still needs a shared tree attestation and independent policy evaluation for both cores.

## Audited small river pilot (not P1 and not a timing comparison)

Run `python -B benchmarks/legacy_river_pilot.py E:/riverline-solver/.artifacts/cpu-gpu/parallel/release/riverline-solver.exe`. It pins the old binary by SHA256, solves the canonical half-pot case, reopens the artifact with the actual query command, verifies all six public nodes, and independently evaluates both legacy players' strategies. Measured output of the quality audit: OOP EV 33.33274226 and half NashConv 0.32397434 centibb. The old AllIn(100) and new Bet(100) are the same physical action at effective stack. Legacy omits zero-weight private rows. For the timing pilot freeze the equal coverage target explicitly (the same positive hands, full average policy, reusable artifact, and independent audit). The new CPU TSV can be queried for correctness but still lacks a matched timed save/reopen path; no elapsed or speed ratios are claimed.

New CPU artifact diagnostic: `python -B benchmarks/new_river_pilot.py E:/riverline-task-02/src/cpu/target/release/river-export.exe` writes an actual snapshot, then reopens it for a positive-combo root query and separately audits the reopened file. On the pilot it checked 32 quantities and half NashConv 0.18548648 centibb. This is a fixed-iteration test; its trace is not a scored ratio against the legacy quality-stop runner. Match the primary stopping and archive protocols before scoring, including how the benchmark accounts for process startup and independent checking.

The new pilot defaults to the same 0.50 centibb threshold and 100,000 max updates as the legacy pilot. Its snapshot records the actual stop count, and independent exact evaluation of the persisted snapshot is mandatory. New CPU vanilla CFR reached 0.49152606 after 2,200 iterations; legacy DCFR reached 0.32397434 after 120. This is not a fair per-iteration measure or an elapsed-time ratio. Next implement balanced pairs observed by the same outer clock from a fresh process through reopening and the first equal-coverage root query, recording the independent audit separately. The topology proof and zero-weight-row accounting above still apply.
