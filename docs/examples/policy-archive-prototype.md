# Strategy-first archive: Product interface proposal and proof

**Research-only:** separate writer and consumer experiments. The existing
default save setting and release do not select this profile. The second phase now supports an internally injected trusted reader host and actual managed-library import, workbench navigation and explicit AI value requests; normal launch has no policyHost, so this remains opt-in. The previous Full/Standard/Compact/RLP formats and their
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
native host already authenticated by the product. It has no default route, and it does not let an archive/request select its executable.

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
new layout and GPU quality basis. The second phase below adds controlled real workbench acceptance; not a signed installer. Existing test gate and release pin remain unchanged.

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

## Controlled Workbench slice (phase 2)

The only enabling mechanism is a trusted internal `startRuntime({policyHost})`
injection. Existing desktop launch and Core pin are unchanged; a production
release must independently pin the new reader source and native binary first.
Import continues to require an RLS + receipt pair. A bounded S3 manifest
routing check uses the trusted digest, then the new Core reader verifies
every indexed chunk, original source policy digest and root identity before
managed catalog publication. Old imports continue through their original
bridge. A user-supplied receipt cannot choose code or mark missing values ready.

The managed receipt distinguishes the policy-first profile from legacy Compact;
lazy files are not eligible for legacy GPU Compact recovery/selection. Runtime
registers the new reader on demand, coalesces concurrent attaches, closes idle
strategy/metric interpreters and uses the existing Workbench physical path.
Known strategy/absolute reach display immediately; an EV/EQ request (or a
metric choice) starts the separate value route. Status is deferred/loading/
ready or a safe retryable budget/deadline/failure code. Cancelling the last
subscriber on navigation kills only the read-only evaluator. No 0 padding
for unavailable values. Archive identity, physical path, seat, evaluator
hash and node menu must agree before render. Existing history, both-seat
switching, hand selectors, absolute reach and legacy UI remain.

AI node/range/combo inspection carries the explicit valueStatus; optional
includeValues performs fixed-policy evaluation and returns authenticated
evaluator evidence. Current-view strategy read never computes values just
because the user opened AI. Internal cancellation propagates through the
model's LocalView signal for an explicit value request. Unsupported Node
Lock / bulk attribution / chance EV or EV-breakdown visual reports are gated
rather than pretending to have legacy value planes; strategy navigation and
lineage remain available. This is a capability gap to close separately.

Historical prototype witness (not the current release gate): checkout the
recorded prototype Product/Core identities before reproducing this command.
The manual-click/zero automatic value-read assertions no longer describe the
current auto-EQ/EV and background root lifecycle. For current candidates use
the scoped policy UI journeys and actual native fixture gate in the
[policy-only pre-release review](../research/policy-only-pre-release-review.md).

Run the historical isolated browser acceptance:
`node --import tsx scripts/policy-workbench-acceptance.ts VERIFIED_OLD_CPU_STAGE RESEARCH_CORE FIXTURE_DIR FRESH_QA_DIR PYTHON`
after `VITE_COMPACT_TRIAL=1 npm run build`. The fixture pair is the previously
frozen actual native small CPU policy (87,967 nodes) and same-policy Full;
second authenticated GPU RLP fixture is 14,262 nodes (fixture policy, not a
new GPU solve). Test imports via real library UI, shows 169 cells, compares
physical reach/frequencies/EV/EQ/actionEV with historical Full over 8
flop/turn/river/facing-bet seat observations, screenshots both languages, and
follows the actual Check arrow while root metrics is pending (HTTP aborted;
no late result at new node). After runtime restart the managed archive reopens
deferred, same-node value computation is cold and the other seat uses the
new evaluator's shared cache. Explicit trusted 1-byte evaluator budget proves
real Core rejection leaves both 169-cell strategy and null value planes.
No new solve, GPU work, paid model calls, real installed user data mutation.

### Next production performance and packaging

Core independent partitioned fallback now splits over actual flop→turn
frontier / turn→river leaves and sums centered opponent-weighted contributions
before propagating the prefix, with no decision or chance pruning. Every scratch
partition has dynamic RAM/commit admission and an explicit upper work limit.
The prototype still evaluates intermediate displays inside native partitions;
optimization should avoid those unused outputs and precompute rank boards once
per bank where practical. Historical 52s cold root is still the appropriate
large-scale caution; no wide-user archive has been measured in this batch.
Initial physical maps remain eager, and the evaluator process requires a trusted
source/binary release bundle, cross-platform resource guard, durable cache policy
(if needed), full bulk report/Node Lock integration and release gate. Default
writer selection stays unchanged pending these real acceptance decisions.
