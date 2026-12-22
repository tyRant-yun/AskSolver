# George Li public poker datasets

Author and credit: **George Li, georgelipoker.com**.

Source and download catalogue: <https://georgelipoker.com/data>, retrieved 2026-11-27.
License: [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
The two JSON files retain their original bytes and embedded attribution/license metadata. No endorsement by the author is implied.

| File | SHA-256 |
| --- | --- |
| push-fold-heads-up.json | abdcbc31e4c201ad5210cc94152aee11fe6d7af30e7d05fda2040ec979cf8f1b |
| preflop-equity.json | 997e6d278315f71073d8516c1cc4d942df1a3b4ab1f7a8154f2cdeda02640ef4 |

These are research and validation assets, **not installed product scoring data**. The strategy is HU shove/fold only, no ante, 1–20BB in 0.5BB steps. It cannot evaluate Riverline's current 100BB raise/limp/call game. Its EV origin is before posting blinds; it must not be read directly as current-node sunk-cost EV.

Our separate audit reconstructs physical-card compatibility, recomputes action EV and best-response gaps from the supplied rounded equity matrix, and independently samples three equity matchups. This checks limited-model consistency; it does not independently certify the entire equity matrix or establish general preflop accuracy. See [current data boundaries](../../../docs/data-sources.md) and the [historical acquisition report](https://github.com/tyRant-yun/riverline/blob/f5e16895c583f285c399d578e32e34d4925ffcc4/docs/archive/2026-11-27/riverline-preflop-data-acquisition-2026-11-27.md).

To repeat the audit, copy both JSON files into a fresh output directory. Install the benchmark requirements. Put the directory containing [the pinned `physical_cards.py`](https://github.com/tyRant-yun/riverline-solver/blob/2b5ab132af8bd1a4ec2d4a75ed477c1033f862eb/benchmarks/solver/physical_cards.py) on `PYTHONPATH`, then run `python -B benchmarks/solver/audit_preflop_candidate.py <output-directory>` from the product root. The audit writes its receipt alongside the two input copies. The fixed helper is required for this historical audit; the active product build uses its existing engines.
