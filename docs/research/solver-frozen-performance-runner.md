# Frozen-policy performance gate: executable host benchmark

Entry point: `scripts/solver-e2e-perf-gate.py`. This is an independent host-side archive benchmark, not the production UI, not a CFR benchmark, and not a substitute for signed-release acceptance. It deliberately does not train, restart a solve, import a user library, call GPU compute, or copy the source. An RLP is an authenticated **frozen physical average policy**, not an optimizer checkpoint.

## Tiers, evidence and limitations

- `--fixture`: public deterministic synthetic RLP, no training, expected 16,666 physical nodes. Real serializer, reader, checksum and cancellation, not a fabricated result. Fixture training metadata is not reported as actual training rounds.
- `--source`: T2 requires separate authorization, expected source size and manifest digest; use only an immutable source while no other solver/host conversion is active. Input is opened read-only and consumed in place. The expected digest authenticates the manifest; each input bank SHA is validated as consumed. This is not a second arbitrary whole-file hash scan.
- `--mode strategy-only`: new `save_rlp_policy`, lossless policy archive `policy-lossless-1`, root/turn/river strategy/reach from `policy_summary/page`; EV/EQ must explicitly be unavailable. Output full chunk and decoded-policy SHA is verified against the consumed source hash. No evaluator is invoked or pinned, and root EV is deliberately N/A. This receipt certifies archive and first strategy, not the complete metrics pipeline.
- `--mode standard|compact|full`: old shared physical S3 writer benchmark, independent checksum, fresh host reader root strategy and separate root EV, turn/river metrics and warm same-reader queries. The older block may decode value planes even for a strategy read. S3 Full's river policy is raw and river values are reconstructed on access; it is **not** evidence of precomputed all-river EV. Compact/Standard use their respective residual records. Shared Full is not the distinct fast-Full producer.
- Stage `train/check/freeze/transfer` are explicitly N/A in frozen runs, not zero-duration measurements. Source precision/checkpoint/target/stop conditions that the RLP does not authenticate remain unknown. No representative-node count is invented. T3 installed UI/render/actual training and GPU transfer require an independent true production driver; the schema may accept such stage evidence, but this runner does not claim to generate it.
- Fresh means a new reader (cold application-level cache), not a purged OS page cache. First strategy stage includes actual root policy rows and excludes deterministic path discovery, which has separate timing. Report three warm observations, not statistically unjustified P50/P95.
- Controlled cancellation exercises **actual archive checksum read**, then verifies fresh reopening. It is not a solver cancellation latency or lazy EV cancellation benchmark. A real external cancellation/timeout writes a private marker and gives two seconds grace, then kills only the benchmark worker; the original source is not deleted.
- Resource sampling is observational: 50ms process RSS/high-water (Windows also private commit high-water), isolated file-length peak, exact output size, CPU time. Limits trigger cooperative cancellation and kill if exceeded; no claim of instantaneous OS-enforced RAM/disk ceiling. Node count is checked after opening the produced archive (postcondition), not an independently enforced pre-write cap. Strategy-only writer validates source geometry internally. No host-only VRAM value is fabricated.
- Windows field admission distinguishes common confirmed WDDM G/C+G graphical contexts with low GPU utilization from actual C-type/unknown compute. N/A GPU memory is not evidence of compute or non-compute. Refuse unknown noticed contexts, high GPU utilization, concurrent Python/native solver processes, and monitoring loss. TCC/Linux use strict compute-PID guard. A background watch checks competition every two seconds without blocking RSS sampling. This cannot prove absence of all competing system work; operator must also avoid new solves.
- Exact Product/Core checkout SHA, source and archive manifests, normalized game/range/legality SHA, physical geometry, output semantics, evaluator identity or explicit N/A, host context, all 13 phase statuses, quality/unit and gate status are mandatory. A new lazy metrics or packed-native driver can emit the same schema without implying old format equivalence. `validate` fails closed on absent/duplicated phase, incompatible identity, invalid numeric values, fake quality, missing cancellation/readback, or resource exceedance.

## Exact safe field command (Windows)

From `E:/AskSolver/repos/.worktrees/1225-solver-e2e-gate`, with source and trusted digest already bound to the owner's receipt **and explicit T2 permission**:

```powershell
python -B scripts/solver-e2e-perf-gate.py run `
  --source "$rlp" --allow-field-read --source-manifest "$digest" `
  --expected-source-bytes 8807699603 `
  --core E:/AskSolver/repos/.worktrees/policy-lossless-prototype `
  --core-commit 05ba540d1783243f2cb304939da43bb6fc5e024b `
  --product-commit d6f076612d34acab7e12d3f73807abcf2e47e955 `
  --mode strategy-only `
  --output E:/AskSolver/deliverables/1225-solver-e2e-gate/field `
  --max-memory-mib 4096 --max-disk-mib 12288 --max-seconds 900 --max-nodes 6000000 `
  --cancel-file E:/AskSolver/deliverables/1225-solver-e2e-gate/cancel-field `
  --keep-output
```

Do not fabricate `$rlp` or `$digest`; use the exact authorized existing field artifact and its recorded manifest SHA. Verify cancellation marker is absent initially. Each invocation creates a fresh isolated subdirectory, so no prior archive or user source is overwritten. The working-set/disk bounds above are proposed for this already-known 8.8GB source, not a universal budget. Drop `--keep-output` to remove the benchmark output after verification; never remove the original. The source is independently stat-checked before and after the run. Local worker log and receipt remain even on failure; no source filesystem path is exported in the receipt. To compare on another exact Core candidate, set its exact clean checkout SHA instead of reusing the prototype name without verification.

## Local evidence and offline verification

```text
python -B -m unittest discover -s tests/solver -p test_solver_e2e_perf_gate.py -v
python -B scripts/solver-e2e-perf-gate.py validate <receipt.json>
python -B scripts/solver-e2e-perf-compare.py <baseline.receipt.json> <candidate.receipt.json> --out comparison.json
```

The actual public T1 pair (16,666 nodes, same source manifest `ae863981f73a0a5f24c9e4877170498630e07c84d269ba012efcdde639c164f4`, 91,640-byte source) was accepted on Product runner `a1b092b`, before WDDM guard refinement. Sample values:

| Same frozen input | Legacy Standard, Core a208e34 | Strategy-only, Core 05ba540 |
|---|---:|---:|
| Save wall | 0.3188s | 0.0326s |
| Output bytes | 271,060 | 13,531 |
| Independent verification | 0.0307s | 0.0284s |
| First strategy (host, fresh reader) | 0.0033s | 0.0069s |
| Root EV (host, fresh reader) | 0.0033s | not measured |
| Turn / river query | 0.0034 / 0.0041s metrics | 0.0075 / 0.0082s strategy-only |
| Sampled peak RSS | 44.66 MiB | 42.97 MiB |

Different storage/value semantics are deliberate. Do not advertise these values as equivalent-quality whole-product speedups or extrapolate from this tiny fixture. WDDM guard refinement later passed simulated C/G/C+G/unknown/high-utilization negatives and a real idle read-only probe (21 recognized C+G contexts, 2% GPU utilization). The two original tiny receipts and comparison are in the local evidence directory `1225-solver-e2e-gate/tiny-final/`. The T2 field run is separate and should be reported from its own actual receipt, never from these tiny figures.
