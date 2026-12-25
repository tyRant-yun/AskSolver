# Storage decision: strategy-first default candidate

Status: accepted research direction, not yet a shipped default (2026-12-25).

## Context and why

- Core #18: physical FP32 RLP was an interoperability/reference format for independent strategy validation and experiments.
- Core #33/#34: common physical strategy input made CPU/GPU S3 reader and numerical verification possible; Standard/Compact encode river strategy and value residuals. These choices preserve reproducibility but are not necessarily the fastest user-facing path.
- Core #38 established GPU direct Full benefit by avoiding the extra physical RLP write and duplicate representative readback. Product #55 separated fixed-policy on-demand EV from optional whole-tree archives. Product #135 subsequently exposed GPU Reduced conversion using the older serial S3 route, with functional but not wide-tree performance evidence.
- The old API requires values when querying a node, so simply skipping archive evaluation would move the full replay cost into navigation and could make an uncomputed number look available. This is a capability boundary, not a cosmetic UI issue.

## Decision

Research a common strategy-priority storage profile: keep solver source identity, legal tree, weights, actual final average strategy, authenticated chunk index, and truthful source quality. Preserve the producer encoding and representative mappings where exact, otherwise choose lossless physical strategy until the mapped reader is proven. Permit a separate bounded query for fixed-policy metrics and cache them using archive/evaluator/node identity. Strategy navigation must not wait for a cold EV calculation.

Old RLP and S3 layouts remain readable and their semantics remain frozen. Legacy flop-start S3 Full persists front-street values and raw river strategy; explicit legacy Standard/Compact correct displayed values against quantized river policy. Do not call any of those a new all-value layout. A source RLP can be needed for reference GPU NodeLock: keep it until the replacement preserves that specific capability. Neither RLP nor the proposed policy archive is an optimizer checkpoint.

## Alternatives and consequences

- More threads in the old serial encoder: useful for admitted moderate banks, insufficient for wide trees with limited RAM, and does not eliminate redundant computation. Keep bounded concurrency and exact byte-preserving optimization for legacy users.
- Quantize again to reduce file size: separate opt-in profile only. Positive support, measured EV/action EV/EQ errors, quality, and stability must pass; no second hidden precision loss.
- Save all values by default: rejected as the default direction because it blocks usability for wide trees even after training ends. It remains a possible expert/preset option with explicit cost and scope.
- Store policy only and compute all EV synchronously on open: rejected because that simply shifts the wait into first access.
- Strip all checks: rejected. Only remove a redundant operation within a proven immutable identity boundary. Keep data authentication, legal topology, finite/normalization checks, atomic publication, compatible readback and honest quality semantics.

## Changing this decision

A production default change requires the [end-to-end gate](../research/solver-end-to-end-performance-gate.md), artifact identity and paired frozen-input measurements, plus a real rendered wide strategy-first open and independently evaluated cold/warm metrics; new native layout export needs its own measured comparison. An exception must record why the existing evidence is inapplicable, the expected user-visible tradeoff, and the test that demonstrates it. Do not replace a missing result with zero or a prototype with a shipping claim.
