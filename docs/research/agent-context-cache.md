# Agent Harness C: authenticated snapshot reuse and bounded public projections

## Boundary and contracts

This is a local research/agent infrastructure addition, not solver training
and not a model quality result. The common identity is
evidenceProjectionKey / harnessNodeIdentity (asksolver-harness/1), not a
second independently invented study identifier. The raw range snapshot
query hash is physical study/path/seat/includeValues; different semantic
group queries have their own full query hashes/proofs and may share the
same authenticated snapshot. No persisted snapshot or hidden continuation
is added to the strict notebook.

- evidence-cache.ts: createRangeSnapshotCache with read(request, hooks).
  Request includes authorization scope SHA, physical target, value intent,
  classifier version and **current trusted** quality revision SHA. Before
  lookup and before returning the operator must revalidate authorization;
  on a hit and before publishing an entry it must independently revalidate
  the current reader/immutable identity, capability, evaluator and quality
  revision. An explicit inability to prove reuse returns false (uncached
  read); a known source mismatch/revocation throws. Never use mere query
  equality or a cached model result as authorization. On source changes
  call invalidateStudy / clear. Attempt ownership and lifecycle are part of
  caller integration; this helper does not implement the access policy.
- Load is from the authenticated reader and **must validate every row and
  complete raw domain** before complete=true; e.g. A's range integrity and
  joint mass check. A complete archive result is not inferred from group
  samples or jointMass alone. If the actual archive omits legal rows with
  no authenticated support-domain proof, return complete=false and do not
  cache. Strategy-only deferred values remain null and can reuse a *proven
  complete strategy snapshot*; explicit value requests reuse only actually
  ready archived/fixed-policy values and exact evaluator identity. A caller
  unable to verify readiness cheaply should decline value reuse. Neither
  error nor incomplete/cancelled/failed load enters the cache.
- The cache is attempt-local, 16 entries, 8 MiB cumulative/2 MiB each
  **UTF-8 serialized logical data estimate**, not guaranteed JS RSS. It
  checks plain finite acyclic bounded data, clones and freezes it, charges
  keys and values, evicts LRU; a noncacheable/oversize fresh trusted read
  continues normally. In-flight invalidation prevents stale insertion.
  Concurrent independent misses are not coalesced (cancellation/authorization
  must not accidentally share a pending side effect). No file or model
  content is written. B must not reuse archive replies by normalized tool
  args alone; a protected cache is inside the authorized execution route.
- For A's saved RangeSnapshot, set cache/read count on a **new object** from
  the helper outcome: reads=0 and cache=verified-reuse only for an actual
  verified cache hit; original frozen object remains unchanged. Otherwise
  preserve reads and cache=read. Do not alter group proof source quality.
- evidence-projection.ts: model-facing public evidence only; source
  ResearchReply, proof, query SHA and archive remain unchanged. Typed
  range results use named column metadata, metric state/value tuples and
  an exact frequency-vector dictionary, no rounding, reweighting or
  missing-to-zero conversion. A complete projection is a lossless
  representation of source fields, not a claim that group coverage is
  complete or values are available. When budget shrinks, omit whole sample
  or action sections, preserving group coverage/identity/proof, then a
  coverage-only marked summary. If even proof+coverage cannot fit, send
  an explicit no-evidence omission marker, never a fabricated subset.
  Legacy replies keep existing whole card/ledger/metric facts when they
  fit, never arbitrary serialized prefix text. Malformed typed evidence
  is an explicit omission, not interpreted as a legitimate value.
- contextProjectionBudget records actual UTF-8 serialized outbound input
  body byte admission (default max 512 KiB per request/2 MiB per turn,
  callers may request stricter limits), projected evidence byte counts and
  declared completion-token reservations separately. Provider output usage/
  charging remain TurnBudget's job; bytes are not a token estimator.
  B is responsible for admission before **actual** network dispatch and
  honest partial stop on refusal. Don't rewrite private continuation
  protocol, delete historical reasoning items or add provider classifier.
  Numeric infra-summary trace optional and sink-side whitelisted; no
  prompt/reasoning/body/secret/archive identity is saved by these counters.
  turnLatency.infraSnapshot is intentionally not in strict Notebook v1.
  Default-off trace still writes no files.

## Reproduce, source scope and performance evidence

```powershell
node --import tsx --test tests/solver/agent-evidence-cache.test.ts tests/solver/agent-evidence-projection.test.ts tests/solver/agent-evidence-archive.test.ts
node --import tsx --test --test-concurrency=1 tests/solver/agent-dev-trace.test.ts tests/solver/agent-latency.test.ts
npx --no-install tsc --noEmit
```

One measured controlled public S1 six-node river freeze uses the real
writeCpuStudy, OfflineStudies and observation reader. It has all 1081
current physical legal combos in both declared ranges, synthetic—not
trained—policy/values, a 102,106-byte archive. Five paired attempts exchange
order, eight identical distinct-combo requests per attempt, matching entire
snapshot and selected-row output hashes. Candidate uses one raw range
read plus fresh cheap node/permission/manifest checks, not a replay of
old model outputs; this tests C's helper directly (A/B wiring is separate).

| Scope | Baseline | Candidate |
|---|---:|---:|
| Actual raw range reads (40 requests) | 40 | 5 |
| Reused / lightweight identity validations | 0 / 0 | 35 / 40 |
| Local all-query p50/p95 ms | 4.124 / 5.732 | 0.113 / 11.436 |
| First read within attempt p50 ms | 4.455 | 11.436 |
| Subsequent read within attempt p50/p95 ms | 4.124 / 5.732 | 0.111 / 0.219 |

First admission costs more than an uncached read; p95 contains first
admissions. This is local process wall (not physical disk cold-cache,
provider latency or current user wide-study performance). No claim of
uniform latency speedup. The complete fixture archive SHA256
8a0824195f38b2adec199114ac09cb7e1f9bdcb741847736437534dc90d470a4 and
manifest 35261a25a860f9e7b6c4097ea7009d43806098cb1552e989bfe56a93d71b7ecb;
exact snapshot fingerprint d9cb616b8f3b7fa91813896cde7b35d7b2d8e2efdb6002d7d6bfcd5ded23c7c7
and selected projection fingerprint 3ff48c439c782a64fad0294bee7dd5e2df03c1c8551f000e3f34be7f5e66fba2
are identical across paired routes.

A sparse synthetic variant of the same tree is 6,334 bytes. It deliberately
omits legal rows without an additional domain support proof. Its raw reads
remain 40→40, 0 reused; exact row/snapshot hashes match. Local p50/p95
0.219/0.331→0.297/0.370ms. Archive SHA256
33077364c2412f6083c0516e565bf9aa03cb61ab13f15e9b53cab655e9f44994,
manifest e0f05106dd3397fa141893190d48db6ebdfe441d90aae3399118d845cbfd7830.
This verifies the conservative refusal, not speedup for real sparse user ranges.
To unlock that class safely, a later scope proof must authenticate an archive's
declared support domain and the completeness of the fetched rows, and visibly
preserve absent legal coverage. The existing public metadata does not expose
the full declared hands domain; don't infer it from the returned rows.

For an independent repeated typed response fixture (8 groups, 8 actions,
12 samples each) exact UTF-8 projection is 53,134→17,675 bytes (-66.7%);
all probability vectors reconstructed with exact equality, source proof
and every group coverage retained. This fixture's repeated data benefits
from exact dictionary encoding; no claim about token cost, rate or every
hand. 4 KB cap preserves proof/coverage while marking omitted metrics;
64 B cap honestly returns no evidence. Tests cover ready zero versus
deferred/absent, invalid identity, corrupt/partial/cancelled reads, scope
and evaluator separation, LRU/oversize, invalidation during authorization,
separate actual input/output-reservation accounting and numeric-only trace.

## Integration and further check

A authenticates, validates and rechecks reader identity/capability; B bounds
and projects public model evidence and handles lifecycle; use cache per
attempt and clear on completion, cancellation or source invalidation. E
must run the integrated service + rendered workbench conversation with
real authorization/refresh and explicit stale/malformed fixtures. The
actual C helper/reader and prior trace/latency checks pass; no paid provider,
new solver job, user workbench, actual wide-tree cache measurements or
installed package acceptance were used. Separate fixture cases, exact
requested operation, raw reads, identity revalidation counts, byte budgets
and output usage must remain visible in any combined experiment.

Human code review: start with read() authorize-before-lookup, revalidation,
identity equality, generation/invalidation and immutable insertion;
inspect the boundedCopy logical-vs-RSS distinction; then read
matrixProjection and coverage-only fallback against source proof, null
semantics and complete marker. Finally review actual outbound byte admission
before network request and dev trace sink allowlist.
