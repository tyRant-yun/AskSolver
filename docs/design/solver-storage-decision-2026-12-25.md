# Storage decision: strategy-only production writes

Status: owner-approved production direction (2026-12-25), implementation and release gates pending. This decision supersedes the earlier optional strategy-first proposal; it does not change the already published v0.3.8 behavior. See [observed incident](../postmortems/2026-12-25-valued-writer-retirement.md) and [writer retirement inventory](strategy-writer-retirement.md).

## Context and why

- Core #18: physical FP32 RLP was an interoperability/reference format for independent strategy validation and experiments.
- Core #33/#34: common physical strategy input made CPU/GPU S3 reader and numerical verification possible; Standard/Compact encode river strategy and value residuals. These choices preserve reproducibility but are not necessarily the fastest user-facing path.
- Core #38 established GPU direct Full benefit by avoiding the extra physical RLP write and duplicate representative readback. Product #55 separated fixed-policy on-demand EV from optional whole-tree archives. Product #135 subsequently exposed GPU Reduced conversion using the older serial S3 route, with functional but not wide-tree performance evidence.
- The old API requires values when querying a node, so simply skipping archive evaluation would move the full replay cost into navigation and could make an uncomputed number look available. This is a capability boundary, not a cosmetic UI issue.

## Decision

All fresh CPU/GPU solves in the next production contract must write only a complete strategy archive, not a valued archive or RLP. Enable no silent compatibility fallback. Retain the common strategy-priority storage contract: keep solver source identity, legal tree, weights, actual final average strategy, authenticated chunk index, and truthful source quality. Preserve the producer encoding and representative mappings where exact, otherwise choose lossless physical strategy until the mapped reader is proven. Automatically request fixed-policy EV/EQ for the selected node through a separate bounded query and cache them only using exact archive/evaluator/node identity. Strategy navigation must not wait for a cold EV calculation.

Existing RLP, S1/S2 and S3 files must not be proactively deleted or rewritten; preserve compatible readers and their frozen semantics, and explicitly refuse unknown or unsupported formats. Remove or block every old production writer and menu, including legacy compatibility and archive conversions, without blindly deleting shared reader/math/research dependencies. Legacy flop-start S3 Full persists front-street values and raw river strategy; explicit legacy Standard/Compact correct displayed values against quantized river policy. Do not call any of those a new all-value layout. A source RLP can be needed for reference GPU NodeLock: keep it until the replacement preserves that specific capability. Neither RLP nor the proposed policy archive is an optimizer checkpoint.

## Alternatives and consequences

- More threads in the old serial encoder: useful for admitted moderate banks, insufficient for wide trees with limited RAM, and does not eliminate redundant computation. Keep completed measurements and byte-preserving research optimization as historical evidence, not as an additional production save mode.
- Quantize again to reduce file size: independent future research only, not an additional current production profile. Positive support, measured EV/action EV/EQ errors, quality, and stability must pass; no second hidden precision loss.
- Save all values in production: rejected because it blocks usability for wide trees even after training ends, including as an expert or compatibility menu option. Retain existing format semantics and reproducible research, not a normal new writer.
- Store policy only and compute all EV synchronously on open: rejected because that simply shifts the wait into first access.
- Strip all checks: rejected. Only remove a redundant operation within a proven immutable identity boundary. Keep data authentication, legal topology, finite/normalization checks, atomic publication, compatible readback and honest quality semantics.

## Production integration and verification

The production write-path replacement requires the [end-to-end gate](../research/solver-end-to-end-performance-gate.md), artifact identity and paired frozen-input measurements, plus a real rendered wide strategy-first open and independently evaluated cold/warm metrics; new native layout export needs its own measured comparison. An exception must record why the existing evidence is inapplicable, the expected user-visible tradeoff, and the test that demonstrates it. Do not replace a missing result with zero or a prototype with a shipping claim.
