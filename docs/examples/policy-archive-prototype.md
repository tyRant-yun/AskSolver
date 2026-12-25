# Strategy-first archive: Product interface proposal and proof

**Research-only:** separate writer and consumer experiments. The existing
library import, default save setting, release, UI and agent do not yet select
this profile. The previous Full/Standard/Compact/RLP formats and their
labels, validation and reports must not be reinterpreted.

## Why the old reader cannot simply return nulls

- Core `study/stream_reader.py` `_locate/_strategy` already multiplies
  strategy down a physical path. But `_describe/page/children` immediately
  request value/action-EV planes. Core `study/physical.py`
  `read->_block->_decode` computes bank replay even on a strategy read for
  some existing S3 layouts (river or current group).
- `study/decoded.py:quality` evaluates the **whole** fixed policy and best
  response. It is a quality audit, not a node read or merely parsing.
- `OfflineStudies.addArchive` requests root summary on import,
  `navigateOfflinePosition` requests every ancestor and chance menu,
  `OfflineStudies.view` fetches actor rows; legacy
  `validatedRowAvailability` requires live EV/action EV. Removing these
  requirements globally would hide corrupt Full/Compact files.
- Renderer `archive-query` and `offline-range-details` conflate
  `nonterminalEv=ARCHIVED` with some value capability. AI research,
  comparison, attribution, Node Lock and bulk chance report have different
  requirements and must not treat deferred values as numerical evidence.

## Explicit adapter (implemented)

`runtime/engines/policy-archive-reader.ts` is available only to a trusted
native host already authenticated by the product. It has no discovery/default
route, and it does not let an archive/request select its executable.

- `open(host,entry)`: verified manifest, schema/profile, producer and
  original source policy digests. CPU training-source quality vs GPU
  checkpoint-not-evaluated remain distinct.
- `node(path)`, `range(path,seat)`, `chance(path)`: physical paths,
  board/game/seat identity, strategy/reach and explicit
  `valueStatus=deferred`; all unavailable value fields must remain null.
  No replay. Chance menu probabilities and joint mass are validated.
- `metricRange(path,seat,signal)`: independent reader process, same archive
  and position, fixed-policy evaluator digest, `valueStatus=ready`.
  Same request concurrent subscribers coalesce; seat changes share native
  result cache; queued work is bounded (4/archive, 8 total, one evaluator
  globally). Last subscriber cancellation terminates active read-only metrics
  worker, not navigation. A single idle evaluator releases after 20s.
  Failed or cancelled evaluations do not materialize values. The caller's
  strategy UI remains valid. File identity and prototype evaluator identity
  are rechecked. The strategy child itself remains alive until close; formal
  library registration should enforce one active archive/interpreter or LRU.

## Next production slice and acceptance

1. Product bundle must pin exact Core writer+reader and evaluator native
   binary, include new source files and validate their hashes; then actual
   import/export/catalog attach can explicitly distinguish format/profile
   and source evidence. Keep old handlers unchanged; no fallback to
   legacy decoder if a lazy archive fails integrity.
2. Route the existing workbench regular strategy/lineage/navigation entry
   through the policy adapter only when the explicitly authenticated
   profile is selected. Add a separate node-values request, carrying
   archive/node/seat/evaluator identity; cache and cancel on route changes.
   Only request metrics on value views or explicit user/AI need. Display
   deferred/loading/failed/ready distinctly (not 0, not "unreachable").
   Preserve strategy and reach when evaluation is slow, fails, or is cancelled.
3. Require authority checks for AI/NodeLock. Strategy questions use the
   fast path; value claims require actual metrics; unsupported bulk
   attribution/chance EV or lock reference must say why, not invent values,
   choose a different node or re-solve. Node Lock's exact reference should
   eventually consume saved strategy, not ask every child's old summary EV.
4. Real gates: install candidate then import small authentic CPU/GPU
   archives; view flop→turn→river and facing wager; verify 169-cell matrix,
   absolute/path reach and physical suit rows against same-policy Full.
   Request values, switch path while pending (prior result cannot appear),
   reopen/cache, cancel, low-memory admission failure, corrupted chunk,
   original archive preserved; verify both languages and AI evidence.
   Wide real input: measure archive-open geometry, path query I/O/chunks,
   P50/P95 latency/RSS, then measured on-demand evaluation cost. Do not
   promise root value within the prototype's very conservative caps.

## Already verified

The opt-in adapter integration test starts actual independent Python children,
not a mocked UI or synthetic endpoint response. Real previously frozen CPU
87,967 nodes/16×24, authenticated GPU RLP fixture 14,262 nodes; Core tests
compare all selected physically reached rows against Full. Product test checks
strategy/metrics contracts, concurrent dedup, another seat cache reuse, lossless
read against Full, navigation while an evaluation request is active, cancellation
and recovery, corruption/changed file rejection, historical reader refusing the
new layout and GPU quality basis. It does not claim installed workbench/AI
acceptance. Existing test gate and release pin remain unchanged.

### Existing large-case evidence and reuse

Product PR #55 / commit `8f4e2dd` ("Separate on-demand GPU EV from parallel
Full archival") measured the real 6,586,392-node GPU frozen policy:
cold flop report about 52 s, turn about 2.85 s, repeat flop from cache 27 ms;
no new archive. Parallel Full archival improved 193.05→35.01 s at identical
bytes. These measurements identify the unavoidable cost of a root continuation
and explain why an eager root EV is the wrong default. The small prototype
root 0.4 s is **not** a projection for this workload.

Existing `runtime/engines/resident-live-values.ts` authenticates RLP banks
and uses the native evaluator, but a root/turn EV call still materializes
a whole bank of display/strategy/action data; prior root may not support
strategy-only lazy chunks. `ResidentEvCache` in `resident-evaluation.ts`
serializes per-workbench evaluation, keeps 16 MiB/32 wire report entries,
checks file stamp and source manifest/input/algorithm/rounds. Its dispatcher
is RLP-specific and spawns one process per miss; directly reusing it would
lose the new evaluator's local two-seat binary cache. The experimental adapter
reuses existing StudyReader process/protocol/lifecycle rather than inventing
another JSONL transport, but uses a distinct worker from the strategy stream.
Before shipping, factor one common evaluation coordinator/cache/admission
contract from both; retain existing RLP provenance validation, add reader and
evaluator build identity to the cache key, and choose a source-specific
provider (old authenticated RLP versus authenticated indexed policy archive).
Do not maintain two unrelated global scheduling/memory policies. Large root
EV must remain asynchronous, explicit, cancellable and resource-admitted.
