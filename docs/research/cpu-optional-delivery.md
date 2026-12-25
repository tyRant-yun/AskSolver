# CPU optional native freeze and adaptive cadence delivery contract

These are independent opt-ins, tied to exact staged Core capabilities, not new defaults.

| Option | Effect | Risk boundary |
|---|---|---|
| Native-width freeze | 8/16-bit trained averages are exported as native code, then normalized with the same existing physical layout; the existing writer receives exact decoded float32 values in bounded chunks. | Does not change training precision or final archive codec. Does not guarantee faster whole save or smaller final archive. Packed8 remains experimental. |
| Adaptive quality checks (experimental) | Same solver and error target; less frequent intermediate quality checks within a bounded gap, final quality check or audited reuse of exact final round. | May alter early-stop timing/round count. Not a precision or convergence promise; positive target required. |

Legacy physical FP32 spool, fixed quality cadence, existing Compact/Standard/Full archive codecs and unselected defaults remain available. Old split-pin worker deployments do not advertise either option. These methods are not an archive-format migration.

## Provenance and execution

The distribution manifest's optional CPU capability proof is emitted only after compiling the exact pinned worker and staging the candidate Python module, frozen-policy reader and actual stream evaluator DLL from the same Core source. Each declared protocol binds the actual SHA-256 inventory entries. Runtime validates these, exact worker source and the separately probed native command descriptors before advertising capabilities. The broker rejects unsupported requests and unexpected/mismatched publication receipts before catalog publication. The option-specific descriptor includes dtype, slots, bytes, order, normalization, raw hash, descriptor hash and logical policy hash. Adaptive receipt includes exact fractional cbb target, time limit, check rounds, triggers and final quality evidence. Old manifests remain valid without a feature proof.

The desktop compute form exposes the options only when that proof is available. It invalidates the previous resource preflight when either option changes. Choosing 32-bit resets native-width opt-in (no reduced spool); adaptive with nonpositive target is disabled. Preflight reports actual temporary policy estimate separately from archive estimate. Product public Research API keeps the old defaults rather than silently opting in. Neither feature changes native GPU options.

## Local evidence on exact candidate

- Product worktree after source changes; temporary Product CPU and Study pins both Core `58fa06c59a9cbb1661672bdd6581f6b28211e076`; the temporary pin is **not** included in this change. Integrator must re-pin after Core merge and stage from the approved final source, not copy this candidate.
- Actually compiled the release native Rust target (22.06 seconds); staged manifest SHA-256 `c6c1e7f202a600a904e5a7451553497ffd8baf854ef76bd977d35887425e8b01`; real evaluator `stream-e0ec0b7d2f684effdb39caf4ba12088cd916d138ef3fc78878f224fb348d7f95.dll`.
- Deterministic protocol and receipt rejection tests: 6/6. Typecheck and Vite production client build passed.
- Real isolated Product runtime `/api/compact`: four independent plans on the same 14,262-node true flop tree, both players two combos, one thread. Only one actual small solve, both opt-ins, eight rounds, 16-bit, Compact. Legacy/adaptive plan physical spool 87,248 B; packed/both 43,624 B. Maximum temporary decode allowance 8,389,576 B is included in admission; do not confuse this with observed small fixture peak.
- Actual frozen descriptor 21,812 slots, 43,624 B raw, 87,248 B logical; archive 245,286 B. Freeze 0.826 ms, train 3.889 ms, writer 280.220 ms, fresh readback 14.472 ms. These timings are diagnostic of a tiny fixture, not wide-tree throughput gains. SHA-256 evidence follows the exact native source and actual normalized logical policy.
- Adaptive checks [1,8] (initial/final); half NashConv 8.496725082 cbb vs 0.5 cbb requested. **Not achieved**. The archive remains readable for research.
- Actual runtime was restarted. First smoke encountered stale HTTP connection reuse after same-port restart; the archive already saved and was never solved again. Resumed in another runtime and cold-opened this exact stored study on flop, turn, river. Research combo evidence was finite; river AcAd EV 4.365290641784668 bb and strategy [0.0003820247877012046,0.9996179752122988]. All three rendered product workbenches and no browser errors. The actual setup form also showed the two separate options unchecked by default. Its initial incomplete input deliberately keeps them disabled until valid.
- Evidence JSON and screenshots were produced in an isolated QA directory. This gate does not validate a native installer, Windows without NVIDIA hardware, wide solve speed, or user-initiated GUI click-through solve. It uses the actual same Product desktop HTTP path and authenticated staged binary, then the actual workbench UI. Separate Core native-gate tests cover all four flag combinations and the exact old-vs-native logical policy equivalence. Product smoke does not repeat the four solves.

## Repeatable gate

After both Product pins are updated to the approved merged Core and a fresh stage is built:

1. `node --import tsx --test tests/solver/cpu-optional.test.ts`.
2. Set `VITE_COMPACT_TRIAL=1`; run `npm run build`.
3. Set `CPU_OPTIONAL_STAGE` to an isolated actual stage directory and `CPU_OPTIONAL_OUTPUT` to a new evidence directory. Run `node --import tsx tests/solver/cpu-optional-product-smoke.mts`; optionally `CPU_OPTIONAL_UI=1` to render setup.
4. For a transient post-publication environment error, keep original JSON and set `CPU_OPTIONAL_RESUME` to it; its saved stage, matching manifest and bridge hashes, and isolated data directory are revalidated. This resumes *readback only* without a new solve.

No real-model calls or real user studies are needed. Do not enable either default in a release until there is a separate measured medium/wide validation and clear release decision.
