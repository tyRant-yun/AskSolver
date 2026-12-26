# CPU save/readback: keep the trust boundary

The Product bridge receives the authenticated compact CPU candidate writer's receipt, independently opens the published S3 archive, reads its root, checks finite root values, and binds mode, manifest identity, size, game and node count to the writer receipt. Fresh publications already avoid a second whole-archive scan; imports explicitly run the full reader verification. The library checks the file length again at publication and atomically renames the verified pending file. These are not interchangeable checks.

A duplicate import with the same claimed digest and file size is not proof that the *previous* copy is still intact. It remains a bounded byte-for-byte comparison; a known corrupted copy is quarantined instead of silently replacing an unknown archive. A new, unique archive does not take that path.

The fresh root readback rebuilds the reader's geometry; it is measurable overhead but cannot be dropped on the basis of a writer receipt or checksum alone. The current pinned writer provides no independent decoded-root readback witness. Future reuse would need a verified same-file identity and a root semantic receipt that is equivalent to the current check. In contrast, the calculation panel only needs the CPU thread limit: it now uses a capabilities request rather than enumerating every archive and reading its bookmark.

## Diagnostics

The bounded local last-cpu-timings record distinguishes a completed save, a genuine failure, and an acknowledged cancellation. It records storage mode, precision, thread/round limit, failed phase, actual observed phase durations, the native timing fields received so far, and the time since training finished. Native timing fields can overlap. Product observed wall times include delivery and process overhead; they are not kernel spans or predicted time remaining.

Completed writer spans are sent before root readback, so a readback failure or late cancellation does not erase measured writer evidence. An interrupted writer with no terminal writer receipt has no invented writer duration or detailed spans. The existing last-failure record remains the latest genuine failure; inspect the current job identity and outcome in last-cpu-timings rather than interpreting an old failure record as the outcome of a cancelled job.

A user cancel retains the current actual phase while acknowledgement is pending. A failed terminal result displays the phase and elapsed wall time. Successful archive navigation is only after a matching terminal saved receipt. The signed installation and release policy are unchanged.

The new shared writer can report typed progress for the physical S3 bank groups: prepared, evaluating, quantizing/replaying, encoding, writing, checking root and flushing. Group progress is *not* physical block count, bytes written, training iterations or finalization progress. It is only determinate once the real group count is known. Partial observations and native timings travel with failed/cancelled jobs; ETA remains absent until three groups are committed and is only a rough estimate of remaining group writes (not root checking or publication). Memory headroom changes may reduce the admitted encoding width immediately before save: the UI distinguishes the preflight plan from the actual width and states when memory requires a single encoder. The Full fast path and older workers without group events retain their actual block-based or indeterminate status. The user interface never indicates publication from an all-groups-written event.

## Acceptance

Run the tight timing/phase-contract tests and the small product path below against a trusted pinned CPU payload copied to a disposable workspace (no resident GPU backend is configured). Build the compact production UI first.

```text
node --import tsx --test tests/solver/compact-job-progress.test.ts tests/solver/compact-job-state.test.ts tests/solver/cpu-timing-contract.test.mjs tests/solver/cpu-save-progress.test.ts
node --import tsx scripts/check-cpu-save-lifecycle.mjs <isolated-launch.json> <pinned-cpu-payload> <evidence>
```

The real integration solves six-node river fixtures in Compact/Standard/Full with Packed8, imports a duplicate, rejects a same-manifest damaged upload, requests cancellation during a bounded check-only flop save, and reopens all three successfully saved archives in a fresh CPU-only runtime. A fast fixture that never exposes a saving state is not counted as a successful save-phase cancellation. No wide-range benchmark or real user's study is involved. Set `ASKSOLVER_EXPECT_SAVE_GROUPS=1` when using the paired updated Core writer; the same gate instead uses bounded flop fixtures with a real betting decision for the three modes to verify the final group telemetry, new timing fields, and cancellation before publication. It must not be set on legacy workers.

## Separate follow-up: crash recovery

The ordinary CPU rename→catalog publication rolls back in-process exceptions, but a killed process between filesystem rename and catalog replacement can leave an unregistered archive. A future durable intent should record the pending filename, exact file identity, authenticated receipt/digest and publication state before rename. On restart, validate the same file and actual root again (full verification if identity cannot be established) before idempotent catalog registration. Quarantine conflicts; do not silently infer trust from matching length or reuse GPU's existing size-only journal recovery. This is a persistence enhancement, not a save-performance shortcut.

The valued writer may additionally report source_logical_bank_bytes (decoded source strategy extent), dense_evaluation_bytes (logical dense EV/EQ/strategy/action-EV output), owned_policy_banks (count), policy_copy_bytes (copied extent), policy_copy_wall_s (seconds), and archive_packet_bytes (packet bytes submitted to the writer, not the total archive length). These are logical extents, not SSD traffic or measured physical disk throughput. Old writers omit unavailable fields; they are not synthetic zeroes.
