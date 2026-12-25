# Solver end-to-end performance gate

Status: P0 plan and acceptance contract; the research storage profiles are not production defaults yet. Do not infer completion from a small fixture or from a successful archive checksum. Keep user-specific range data, exact local paths and live diagnostics out of public artifacts.

For the strategy-only production cutover, see [candidate pre-release evidence matrix](policy-only-pre-release-review.md): exact integration, actual tiny native flows, identity/recovery, EV/EQ and installed gates are separate from representative wide-source performance.

## 1. One immutable evidence identity

Each performance sample binds Product/Core/worker/evaluator versions and digests, CPU/GPU device/OS/runtime, legal GameSpec and action/raise rules, board, two weighted ranges, physical and canonical node/action-cell counts, precision of regrets/averages and archive codec, target (half NashConv as fraction of **root** pot), round/schedule/time limits, actual stop reason, archive digest, and run context (cold/warm, concurrent load, RAM/VRAM/commit/disk budgets). A benchmark compares identical legal inputs and precision unless the difference is the subject of the experiment; log it explicitly. Never compare 8-bit experimental training with 16-bit or FP32 as if the quality were interchangeable.

## 2. Stage ledger and measurements

| Stage | Observe | Acceptance / optimization |
| --- | --- | --- |
| Preflight & geometry | wall time by tree/weighted orbit/legality/device probe; physical vs representative nodes/slots; predicted peak memory by phase | Exact menu and legal action coverage; do not silently reduce branches, share invalid suits, or hide resource refusal. CPU/GPU legacy profiles remain reproducible. New common JAM profile is a separate migration and differential test. |
| Training | actual wall, pure training wall, checks wall, rounds/second, per-seat passes, quality curve, best observed/final, target reached, thread/core utilization, memory locality, RAM/VRAM peaks | Compare time-to-quality (not just throughput); 16-bit/FP32 reference, 8-bit experimental, no silent precision/quality changes. Adaptive check scheduling is initially explicit and preserves truthful final evaluation. |
| Freeze/export | wall, bytes read/expanded/written, avg vs regret, canonical/forced/blocked slots, GPU actual D2H bytes, CPU staging peak | Retain only needed average encoding plus validated mappings; avoid physical FP32 expansion where exact rules permit. Keep original readback until new writer is verified. No duplicated representative transfer or forced action allocation where unnecessary. |
| Archive | raw/packed bytes, codec, hash/quantization/replay work, group queue + bounds, wall per phase, fsync, peak RAM/temporary disk/total persistent bytes | Default candidate writes authenticated indexed strategy without full-tree EV/EQ. Full/standard explicitly choose their defined precomputed metrics (legacy flop-start S3 Full stores front-street values and lossless river policy, not all river values; river metrics are replayed at read time). If a policy is saved losslessly, archive bytes/decoded probabilities must be exactly equivalent; if an approximate codec is explicitly requested, preserve positive support and report measured error. |
| Publication / validation / reopen | write and fsync, manifest/block verification, registry commit, fresh vs import path, cold and warm time | Same-file identity, checksum and required numerical invariants, no repeated full scan of a just-authenticated file absent a trust boundary; atomic catalog and recovery, corruption/cancel/timeouts fail closed. One final archive per solve where capability parity is proved; do not discard existing RLP reference-bound GPU NodeLock inputs or source recovery artifacts before a verified durable replacement can serve the same operations. RLP is frozen strategy, not an optimizer checkpoint. |
| Time to first strategy | time from opening archive/navigation to first rendered strategy, independently of EV work; page responsiveness | Show actual strategy/reach while values are pending, never display fabricated zero/unavailable as data; no first-screen full replay, avoid reading every bank for one node. |
| Fixed-policy metrics | cold/warm root/flop/turn/river latency, compute scope, queue depth, cache memory, cancellation, first value render, report fully calculated | Use targeted continuations and bounded streaming; share cache by authenticated identity + evaluator + node, deduplicate requests, cancel stale requests. On wide roots report latency; do not imply root is as cheap as river. Strategy navigation remains usable. |
| Job lifecycle | stage transitions, elapsed per stage, exact work/job IDs, user-visible recovery after navigation/reload and process death | One click return to active job, no duplicate solver start, clear true running vs interrupted. Terminal results open exact archive; failed or canceled results not presented as success. |

## 3. Tiered evidence: exact, comparative, field

- T0 deterministic: unit/contract invariants, malformed input, checksums, stale identity, partial file, cancel, low resource, old archive compatibility. No hidden skip or unsupported pass.
- T1 paired same frozen small/medium policy, no solver rerun: codec byte equality or explicit bounded error, first strategy and metrics, measured all phase spans and disk/RAM. Check equal legal action order, conditional reach, blocked combos, root/turn/river including facing bet and terminal all-in. Distinguish source training quality from independently evaluated stored policy.
- T2 representative wide frozen CPU/GPU artifact: use a pre-existing exact immutable archive/source; no new training required for save/open/metrics comparison. This establishes conversion and read latency only, not the speed of eliminating physical export/D2H: that requires paired exports from the same native frozen state or clearly labelled separate controlled runs. Measure first strategy independently, actual output sizes and peak temporary storage, no repeated RLP copy, one-node and root query, cancel and reopen. P50/P95 only when there are enough repeat observations; no extrapolation from small samples. No real-user data in published evidence. Do not benchmark while the user's active solve or conversion is consuming the same machine.
- T3 production CPU-only (ideally hardware with no NVIDIA, or explicitly label simulation) and GPU: same actual installed candidate baseline, a bounded representative wide case with legal input, admission, training, archive, fresh open, preflight/render/cancel/reload, quality target explicit. A new real wide solve is a separate controlled run, not required for every UI tweak. Record machine and exact release artifacts; no formal release claim from prototype alone.
- T4 signed distribution: old official launcher to new signed candidate, first run / actual practice, two cold restarts, unchanged sealed payload and original research; signed full + delta validation. No build pin mismatch across native Rust, CUDA, and evaluator. Actual UI Chinese and English, representative viewport.

## 4. Field incidents & comparison anchors (2026-12-25)

CPU approximately 8.03M physical nodes, 381/515 effective combinations, Packed8/28 logical threads. Actual training 300.605s including 41.091s in periodic quality checks; final audit 2.716s, physical FP32 freeze 22.957s, 12,614,633,472B. Compact saving exceeded 448s, worker used about one logical core, and the operation eventually recorded a saving termination. Training quality remained far above target. These are field observations, not a completed benchmark.

GPU approximately 5.62M physical nodes, 515/381 hands. E6M9 plus representative sharing; physical FP32 average payload 8,807,682,060B, resident two-table payload 4,625,974,736B, actual RLP 8,807,699,603B. Average-only resident representation approximately 2,312,987,368B prior to mapping/index/compression (73.7% fewer bytes than the RLP, **not measured net archive size or whole-pipeline speedup**). Resident conversion S3 Compact had completed 5/50 groups after 124s, CPU Python worker. The two field cases use different input/menus and are not identical CPU/GPU comparisons.

Historical evidence: Core #38 direct Full 10M-node fixed-work end-to-first-query 230.58→158.04s; Product #55 frozen 6.59M-node Full 193.05→35.01s with identical blocks, root cold value about 52s, turn 2.85s, warm report ~27ms; Product #135 reduced-mode functionality checked on 204,495 nodes but no large performance run. Retain these as context and reproduce relevant actual endpoints, not as claims about current candidates.

Current research evidence: Core e4570a9 same frozen 87,967-node 64/96 combo Standard 1.011→0.652s and Compact 0.991→0.667s, identical archive SHA. New 20.16MB frozen strategy-only prototype 0.062s/2.87MB; strategy pages cold ~2.87ms, exact policy. Separate reader small-source root ~388ms, turn ~4ms, river ~0.48ms, fixed-policy metrics within 2e-6bb vs existing Full. None are wide-case throughput guarantees. Exact source and accepted build must be confirmed before use in release notes.

### T2 field witness: strategy-only archive

A read-only host-only run of an existing 5,619,442-node GPU frozen average (2,201,920,515 physical action cells, 8,807,699,603 bytes), using independent research Core 05ba540 and Product benchmark runner d6f0766, retained the original source unchanged and produced a separately authenticated 3,137,957,184-byte policy-lossless-1 archive (64.37% fewer bytes). These are an observed single field run on Windows, 28 logical CPU cores. No CFR, GPU transfer, or EV/EQ evaluation ran.

| Phase | Seconds |
| --- | ---: |
| Save, including original bank authentication and durable publication | 49.191 |
| Geometry preparation / source raw read / source validation and hash | 1.564 / 3.384 / 8.629 |
| Compression / file writes / fsync | 33.562 / 1.125 / 0.560 |
| Independent full output decompression and policy SHA verification | 35.134 |
| Fresh root strategy / turn strategy / river strategy | 1.595 / 1.592 / 1.656 |
| Warm river summary, 3 reads (same reader) | 0.000794–0.000823 |
| Actual checksum-read cancellation and reopen | 3.257 |
| Full harness wall | 96.047 |

Peak private committed memory 1,097,281,536 B; peak RSS 299,737,088 B; sampled temporary output peak 3,137,966,003 B. The 4 GiB private/RSS, 12 GiB output, 900 s supervisor limits were not exceeded. The output policy was verified, and three physical paths reopened with value fields still deferred. The stored-policy global quality was not independently evaluated; source training receipt remains distinct. A prior attempt was stopped by the concurrency guard and did not publish an artifact. The full output decompression pass here is an independent field test, not automatically a required synchronous fresh-save operation.

This is not a paired GPU native export measurement, an installed UI verification, a full root EV benchmark, or evidence for all CPU trees. The actual source is local field data, not included in this repository. A later release proof must reuse its claim only for identical source/reader/codec scope and separately validate any changed native export, reader, or default.

## 5. Release decision

A default is acceptable only if the real product admits the exact requested tree, completes with honest quality status, writes a single trusted intended artifact without whole-tree value recomputation, renders the strategy independent of expensive value evaluation, and preserves compatible existing research. Full precomputed-value mode remains a distinct opt-in. The measurement receipt must make all stage costs visible, including failure/cancel. A calculated training budget is not an end-to-end time limit. No performance percentage is a universal guarantee; compare actual phase budgets on each target hardware. Block distribution on P0 correctness, operability, or a known severe regression; label unsupported hardware/cases instead of claiming universal support.
