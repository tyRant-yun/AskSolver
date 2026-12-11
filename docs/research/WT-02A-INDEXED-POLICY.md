# WT-02A: borrowing packed policy rows

## Question
Does reading packed policy rows directly, without allocating and filling a dense strategy row at each visited decision, improve the focused DCFR traversal? The candidate also changes the common row accessor; this experiment does not isolate validation from index conversion.

## Methods
The single-threaded independent control was `a900581`; the candidate was `d26d810`. Both used the same 576 × 407 weighted turn request, two opening sizes, one raise, an 11,115-node arena, 1 GiB process cap and 2 cbb target. Order was AB then BA; the predeclared third pair was not started after a 100 s timeout. The native save clock is not product reopen latency. Private commit is sampled every 100 ms. Raw receipts and failure trace remain on the benchmark host, not in the repository.

## Observations
| Pair | Engine | Wall to TSV (s) | Training (s) | Sampled private commit (bytes) |
|---|---|---:|---:|---:|
| 1 | Control | 69.04 | 60.88 | 159,047,680 |
| 1 | Borrowed rows | 70.94 | 60.92 | 162,770,944 |
| 2 | Borrowed rows | 80.15 | 69.30 | 160,395,264 |
| 2 | Control | >100, timeout | 90.54 at round 140 | Not scored |
All successes took 180 rounds, returned 1.9975773135 cbb and wrote identical 138,638,748 byte TSVs. An independent reopen recomputed both seat EV and BR values from 2,033,827 rows. The timed-out run produced zero bytes.

## Conclusion and limits
The change preserved results. It did not demonstrate a performance or memory improvement; the first pair's training time was virtually unchanged and sampled memory increased. One complete pair cannot estimate the effect under the host variability shown. Do not adopt the candidate or score the timed-out pair as a win. Possible mechanisms to distinguish next: dense copies removed vs extra mapped access/validation; no claim about their individual costs.

## Reference breakdown, separate from WT-02A
A fresh run of the pinned historical Riverline wrapper `bd9205ec…` (based on postflop-solver) on the same request measured 101.94 ms for a separate preflight invocation, 10,495 ms in the solve report (build, allocation, training and quality work not separated), 10,528.48 ms through native save and 84.15 ms for a fresh root query. It reached 1.8644742966 cbb in 210 rounds and wrote 21,341,653 B. The 43,866,152 B engine estimate is not sampled process memory. An archived phase probe refused this fixture's `@1:2.5x` capped raise notation before solving, so its current executable cannot yield a fair breakdown of this exact tree. Do not strip raises from the primary fixture to claim parity. Next compare the bounded no-raise fixture as a separately named module case and add trace-only timings to an isolated cap-aware reference build, validating physical tree and exact quality before comparing.
