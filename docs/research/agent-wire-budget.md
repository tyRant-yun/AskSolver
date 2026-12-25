# Verified group-coach wire budget (C follow-up, PR #146)

Base: Product `4e2357c891f63836736da15185cec18910ad4cd9`. Scope: default provider/permission contracts stay as they were; a conservative catalog and lossless initial-view projection for verified explicit group-coach turns only. Not a model-quality or provider-latency verdict.

## Evidence and diagnosis

Independent paid DeepSeek Pro E run 03 on the controlled public policy fixture used low/standard, but its **external experiment guard capped each actual request to 1,800 output tokens** although the product requested 8,192. H01 initial wire 66,885 B, 20,383 provider-reported prompt tokens and 1,800/1,800 reasoning tokens (length). Synthesis 31,469 B / 7,854 input tokens and again length; H03 initial 65,309 B / 20,011 input tokens and length; its remaining attempt stopped with 1,413 completion / 1,237 reasoning, without the required group-proof tool. Across the four actual calls: 55,423 input and 6,813 completion tokens. No claim that the default production budget causes this external truncation, or that less input solves teaching quality automatically.

Same public controlled archive read in the real local `OfflineStudies` / `researchService` and the actual original `runAgent` / `providerRequest` path, with fake localhost HTTP receiving the serialized bytes. The benchmark computes hypothetical candidate request bytes at the transport boundary using this new helper; it is **not** production engine integration evidence. No provider credential, network provider call, user archive or new solve. Pinned public policy archive SHA256 8e94c3d8c74cc566a7f97976904a94956af3b280d948e244db991a903dc92ae0, manifest 60e8ddd6f28afe4b32bed81339b06b1884f8072db5161318eda9ba5e8c2ca2ce, controlled raw source e065908ea72ce21c0e87d5424bb09d73885f486fdc43037a394bdefcf6c45152. Every fixture file hash verified. Controlled outputs are synthetic policy evidence, not GTO.

Exact H01 first-wire partition (UTF-8, includes escaped value bytes where relevant). Compare with paid 66,885 B: this benchmark is 123 B smaller due to public test request context/metadata, not an exact replay of private wire data.

| Bucket | Base bytes | Share |
|---|---:|---:|
| Tool schemas | 28,915 | 43.3% |
| Tool descriptions | 4,882 | 7.3% |
| Tool metadata/framing | 1,836 | 2.8% |
| System message | 19,783 | 29.6% |
| Current evidence (escaped value) | 8,344 | 12.5% |
| Local teaching (escaped value) | 2,603 | 3.9% |
| Current question | 124 | 0.2% |
| History, prior tool replies, continuation | 0 | 0.0% |
| Remaining request/frame bytes | 275 | 0.4% |
| Total | 66,762 | 100% |

Largest tools: solve_preview 8,027 B, range_preview 5,543, range_contrast 5,133, range_analyze 3,073, constraint_preview 1,993. Thus **tool schema bloat is the largest actionable cost**. Retain group schemas exactly; no unproven JSON Schema dialect / $ref substitution. For H03, synthetic public history is 610 B and no localTheory prefetch (base 64,708 B vs actual paid 65,309). The system still repeats coach/read/planning/lock policies; don't abruptly drop correctness instructions for another unmeasured gain.

## Candidate and acceptance

`createCoachWireCatalog(q,evidence,allTools,forceFull)`: only verified same study/path/seat decision actor and explicit current-group read patterns, plus conservative follow-up anchored to group-intent prior question. Negative action/compute/ambiguity patterns yield original full catalog. No model calls to classify. Narrow catalog 16 / 22 names, exact original schemas/descriptions. Read/locate/list/chance/combo/lineage/group analyze and contrast/node compare/theory/display/capabilities stay. Six not advertised: range_preview, solve_preview, constraint_preview, job_get, job_list, job_cancel. A discovery note tells the model to call capabilities_get before another capability; validated discovery or a known omitted request expands the entire unchanged catalog for subsequent exploration. A known omitted call is not silently executed, may be rejected explicitly as catalog-expanded/retry-required; no authorization or compute/final/recovery gate changes. Existing names map still owns operation validation, user approval still owns actions. Host must force full (with the pre-existing read-only restriction) in result/recovery and retain safe unchanged fallback. Never use the router as proof of user intent.

`compactCoachView(projected)` aliases only exact same-name duplicate node/facts fields with explicit `modelViewProjection.factsAliasesInNode`, no round-off, no source proof/change, no missing conflation, no historical/provider continuation rewrite. Reconstruct all field values by following the aliases. It does nothing if no identity, incompatible shapes, no savings or already projected. This is a model-facing lossless shared-reference encoding, not a host receipt or source of authorization. Only apply to the initial current view in narrow mode; do not compress tool response receipts or private continuation.

`wireBreakdown(request)` exact UTF8 JSON partition, only numeric sizes, no stored message data/secrets/system/continuation strings. It is **not** a token estimator. Provider-reported usage is independent. For JSON inside a message string, count escaped value bytes; remainder includes scaffolding. Preserve tool call id/result and DeepSeek reasoning_content on same-turn continuation; Responses encrypted reasoning items remain unmodified. No history slicing in a live provider protocol.

Five paired two-request attempts per H01/H03 using exact current evidence, local actual contrast and local fake HTTP. Both frames reached local endpoint, verified byte lengths and same actual raw contrast SHA 75137edac1f46f1361a5ff8676d12c7fb8f32f59e103f2b071e611f7bcdb2e4f; sentinel reasoning continuation and paired tool ID remained intact. Receipt identity, coverage, frequencies and denominators identical. Model final is an explicit canned synthetic reply, not actual reasoning quality.

| Coach question | First before -> after | Next after group response before -> after | First savings |
|---|---:|---:|---:|
| H01 | 66,762 -> 47,700 | 73,202 -> 54,140 | 28.55% |
| H03 | 64,708 -> 45,646 | 71,148 -> 52,086 | 29.46% |

Without deduplication the scoped catalog alone saves 16,619 B each request (H01 50,143 B, H03 48,089 B). Current evidence 8,344 -> 5,901 B. Both retain system 19,783 B + 410 B explicit discovery note. Local serialization/candidate-processing only P50/P95 over ten serializations/question: H01 base .141/.166 ms -> .323/1.147 ms; H03 .148/.183 -> .255/.299 ms. Additional host CPU <~1.2ms in this run, no claim about provider network or model latency. The output is deterministic bytes, timing isn't.

### Integration seam

B owns agent-engine and embedded. Instantiate after trusted current view with frozen identity, pass `forceFull` for result review or recovery. Add `catalog.notice` to original system only in narrow mode. Initial `question/evidence` context uses `compactCoachView(project(evidence))` only when narrowed. Use `catalog.tools()` when serializing next outgoing request, subject to unchanged final/review/recovery restrictions. On validated successful capabilities_get or an explicitly rejected omitted *known* call, expand catalog; never execute hidden mutation/compute/permission changes or dynamically expose submit tools. Keep actual request call ID continuation and every tool response exactly; no retroactive history rewrite. Any malformed, stale, other intent, cancellation, or permission denial remains original path. Existing full tool catalog still available. Real A/B/E integration and real provider retest required to assess group-intent coverage, discovery behavior and final answer.

### Completion vs input budgets

The product low/none/default-compatible output ceiling is normally 8,192 except high/default thinking 16,384 and highest 24,576. Low final reserve 4,096, high/max 8,192; turn budget reserves one request and elapsed time, not merely an instruction. Existing runAgent actual serialized request cap 320,000 bytes, 2 MiB cumulative independently tracked; avoid truncating native tool continuation or treating bytes as token counts. E's cap 1,800 gross (reasoning plus final text) made three responses all reasoning; don't silently change manual user effort or mislabel production. To isolate next paid gate, one controlled H01 first, per request allow the normal low 8,192 ceiling or at least 4,096 exploration/4,096 final explicit external budget, and cap total requests/official token spend separately. Record actual prompt/cache/completion/reasoning and first visible text. Require verified range contrast (correct path/filters), source and user-readable conclusion; on failure no claim about improvements, no automatic retries. Follow H03 after H01 is actually successful, with bounded total authorized spend. Do not increase output budget merely to create longer answers, use deterministic real evidence early where appropriate. For very long conversations: preserve all live in-turn continuation; outside attempts pre-existing digest/history limits remain; reserve enough cumulative input for final verified-only synthesis or explicitly report partial if cap reached. This reserve is a future integration policy, not changed here.

Prevent regressions: tests include full fallback for action/new solve/mutation/ambiguous language, stale identity/actor/seat/path and missing group APIs, catalog expansion exact schema equality, permission map unchanged, reversible exact duplicate aliases and independent pot mismatch/null preserved, exact UTF8 partition and private continuation unchanged in Chat and Responses. Benchmark command:

```powershell
node --import tsx tests/solver/coach-wire-fixture.mts <sealed-public-stage> <public-controlled-fixture-directory>
node --import tsx --test tests/solver/coach-wire-catalog.test.ts
npx tsc --noEmit
```

Core review: runtime/research/coach-wire-catalog.ts: positive/negative eligibility and forceFull, no new permissions; same-node aliasing; numeric-only wire partition. tests/solver/coach-wire-catalog.test.ts: adversarial fallback and source-preserving semantics; tests/solver/coach-wire-fixture.mts: actual frozen read and simulated localhost provider transport. Gate should map this helper/test to provider/runtime tests; controlled stage benchmark isn't standard unit CI. No provider-visible answer claim or production latency claim. This change will not fix missing group semantics, bad tool choice, referent integrity or poor teaching by itself; A/B/E own those acceptance dimensions. Candidate intentionally does not route vague requests, mixed intent or cross-study experiments.
