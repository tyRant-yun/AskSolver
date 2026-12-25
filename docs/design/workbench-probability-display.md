# Probability display and very small reach

This workbench presentation policy is deliberately separate from solver output, archive serialization, Node Lock, and agent evidence.

## Units and denominators

- Research-page preference: percent (%) by default, per mille (‰) optionally, remembered locally. Probabilities remain fractional numbers internally. Positive small values retain significant digits (scientific notation only for exceptionally small values); a missing or invalid value is —, not zero.
- Combo node share is joint compatible hand-pair mass for the combo divided by the total compatible hand-pair mass of this node and seat. Archived node reach is relative to the **current study root**, including chance deals (it is not necessarily source-line reach).
- Action-line reach matrix is conditional on the observed board and root hand class. It excludes probability of dealing that board; its absolute palette thresholds and raw values are unchanged by display units.
- Equity, action probabilities, range weights, and conditional shares switch units together. Bet and raise sizes (% pot), EV (bb), and percentage-point differences remain explicitly distinct.

## Effective zero versus unavailable

- A complete node's unique legal joint rows must corroborate each supplied conditional share with supplied compatible mass and sum to one. Unknown, incomplete, or inconsistent inputs do not trigger muting.
- Positive share strictly below 1e-6 is eligible for presentation muting, in ascending share and stable canonical combination order, up to a cumulative node share of 1e-4. Positive p < 1e-3 otherwise gets a low-reach cue. Physical blockers, outside-range, literal zero reach and unknown remain distinct.
- A positive archived joint node reach below 1e-6 is labeled Rare path (it includes board chance). It does not mute locally meaningful combos.
- The raw display toggle reveals original action strategy, equity and EV. The calculation, stored strategy, aggregate frequencies, and reach data are never replaced or renormalized. Combo selection and agent evidence still refer to original data.
- Where full action EV and normalized strategy are present, a local fixed-policy one-step residual above 0.01bb is shown as a local loss; it is not a bound on global exploitability. Missing values are not estimated.

These visual thresholds are a conservative usability decision supported by a real low-reach example; they are **not** universal solver convergence or quantization guarantees. Any subsequent local re-solve, storage precision policy or mathematical quality gate requires separate validation.

## Acceptance

Unit tests check the full-node mass cap, strict boundaries, stable permutation, missing and inconsistent proof, raw source preservation, local loss, and adaptive nonzero formatting. The targeted Workbench acceptance script reads an existing small Full archive through a fresh isolated runtime and tests actual palette and legend invariance under both units. A labeled synthetic browser response tests two tiny combos, one low-reach combo, and a normal combo in Chinese and English; it does not claim these synthetic EV values were solved. No GPU training, paid provider, or user archive is necessary.
