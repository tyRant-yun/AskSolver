//! Exact strict-rank sweep for the fused turn experiment.
use super::{key, RiverTerminalPlan, TerminalMass, MAX_COMBOS};
use crate::cards::Combo;
use std::cmp::Ordering;

pub(crate) struct SweepPlan {
    hero_order: Vec<(u32, Combo, usize, Option<usize>)>,
}

#[derive(Default)]
pub(crate) struct SweepScratch {
    counts: Vec<[usize; 2]>,
}

struct ReachSum {
    total: f64,
    live: usize,
    cards: [f64; 52],
    card_live: [usize; 52],
}
impl ReachSum {
    fn new() -> Self {
        Self {
            total: 0.,
            live: 0,
            cards: [0.; 52],
            card_live: [0; 52],
        }
    }

    fn add(&mut self, [a, b]: Combo, weight: f64) {
        if weight > 0. {
            self.total += weight;
            self.live += 1;
            let [a, b] = [usize::from(a), usize::from(b)];
            self.cards[a] += weight;
            self.cards[b] += weight;
            self.card_live[a] += 1;
            self.card_live[b] += 1;
        }
    }

    fn without_blockers(&self, [a, b]: Combo, same: f64) -> (f64, usize) {
        let [a, b] = [usize::from(a), usize::from(b)];
        (
            self.total - self.cards[a] - self.cards[b] + same,
            self.live + usize::from(same > 0.) - self.card_live[a] - self.card_live[b],
        )
    }

    fn strict(&self, [a, b]: Combo) -> (f64, usize) {
        let [a, b] = [usize::from(a), usize::from(b)];
        (
            self.total - self.cards[a] - self.cards[b],
            self.live - self.card_live[a] - self.card_live[b],
        )
    }
}

impl SweepPlan {
    pub(crate) fn new(plan: &RiverTerminalPlan) -> Self {
        let mut same = [None; MAX_COMBOS];
        for &(_, [a, b], j) in &plan.opp_sorted {
            same[key(a, b)] = Some(j);
        }
        let mut hero_order: Vec<_> = plan
            .hero
            .iter()
            .enumerate()
            .filter_map(|(i, &(h @ [a, b], rank))| rank.map(|r| (r, h, i, same[key(a, b)])))
            .collect();
        hero_order.sort_unstable_by_key(|row| row.0);
        Self { hero_order }
    }

    pub(crate) fn evaluate(
        &self,
        plan: &RiverTerminalPlan,
        weights: &[f64],
        scratch: &mut SweepScratch,
    ) -> Result<Vec<TerminalMass>, String> {
        if weights.len() != plan.opp_len
            || weights
                .iter()
                .any(|&w| !w.is_finite() || !(0. ..=1.).contains(&w))
        {
            return Err("invalid terminal opponent reach".into());
        }
        if plan.opp_len <= 8 {
            return Ok(plan.evaluate_small(weights));
        }
        let mut out = vec![TerminalMass::default(); plan.hero.len()];
        scratch.counts.resize(plan.hero.len(), [0; 2]);
        let mut low = ReachSum::new();
        let mut forward = plan.opp_sorted.iter().peekable();
        for &(rank, hand, i, _) in &self.hero_order {
            while let Some(&&(other, cards, j)) = forward.peek() {
                if other >= rank {
                    break;
                }
                low.add(cards, weights[j]);
                forward.next();
            }
            (out[i].win, scratch.counts[i][0]) = low.strict(hand);
        }

        // Continue ascending to get compatible mass in the same numerical order.
        for &(_, cards, j) in forward {
            low.add(cards, weights[j]);
        }

        let mut high = ReachSum::new();
        let mut backward = plan.opp_sorted.iter().rev().peekable();
        for &(rank, hand, i, _) in self.hero_order.iter().rev() {
            while let Some(&&(other, cards, j)) = backward.peek() {
                if other <= rank {
                    break;
                }
                high.add(cards, weights[j]);
                backward.next();
            }
            (out[i].loss, scratch.counts[i][1]) = high.strict(hand);
        }

        let error = low.total * (32. * f64::EPSILON * (low.live + 1) as f64);
        for &(rank, hand @ [a, b], i, same) in &self.hero_order {
            let (compatible, count) = low.without_blockers(hand, same.map_or(0., |j| weights[j]));
            let mass = [compatible, out[i].win, out[i].loss];
            let [win_count, loss_count] = scratch.counts[i];
            let counts = [count, win_count, loss_count];
            out[i] = if counts.iter().zip(mass).any(|(&n, w)| n > 0 && w <= error) {
                let mut exact = TerminalMass::default();
                for &(other, cards, j) in &plan.opp_sorted {
                    let w = weights[j];
                    if w <= 0. || cards.contains(&a) || cards.contains(&b) {
                        continue;
                    }
                    exact.compatible += w;
                    match other.cmp(&rank) {
                        Ordering::Less => exact.win += w,
                        Ordering::Greater => exact.loss += w,
                        Ordering::Equal => {}
                    }
                }
                exact
            } else {
                let get = |j: usize| if counts[j] == 0 { 0. } else { mass[j] };
                TerminalMass {
                    compatible: get(0),
                    win: get(1),
                    loss: get(2),
                }
            };
        }
        Ok(out)
    }
}
