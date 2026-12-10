//! Fixed-profile and best-response evaluation for small exact turn trees.
use crate::cards::{mask, rank, Card, Combo};
use crate::ir::two_street::TurnTree;
use crate::ir::{Action, Kind, Tree};
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub enum PublicNode {
    Turn(usize),
    River {
        turn_terminal: usize,
        card: Card,
        node: usize,
    },
}
#[derive(Debug)]
pub struct Values {
    pub ev: [f64; 2],
    pub best_response: [f64; 2],
    pub half_nashconv: f64,
}
type Hand = (Combo, f64);
type Policy<'a> = dyn Fn(PublicNode, usize, Combo, &[(Action, usize)]) -> Vec<f64> + 'a;

pub(crate) fn checked_hands(input: &[Hand], board_mask: u64) -> Result<Vec<Hand>, String> {
    let mut keys = BTreeSet::new();
    let max = input.iter().map(|h| h.1).fold(0., f64::max);
    let mut result = Vec::new();
    for &(mut cards, w) in input {
        cards.sort_unstable();
        if cards[1] >= 52
            || cards[0] == cards[1]
            || !w.is_finite()
            || w < 0.
            || mask(cards) & board_mask != 0
            || !keys.insert(cards)
        {
            return Err("invalid combo or weight".into());
        }
        if w > 0. {
            let scaled = w / max;
            if scaled == 0. {
                return Err("scaled positive hand weight underflow".into());
            }
            result.push((cards, scaled));
        }
    }
    Ok(result)
}
struct Walk<'a> {
    model: &'a TurnTree,
    policy: &'a Policy<'a>,
    hero: usize,
    own: Combo,
    best: bool,
}
impl Walk<'_> {
    fn row(
        &self,
        node: PublicNode,
        actor: usize,
        hand: Combo,
        edges: &[(Action, usize)],
    ) -> Result<Vec<f64>, String> {
        let p = (self.policy)(node, actor, hand, edges);
        if p.len() != edges.len()
            || p.iter().any(|x| !x.is_finite() || *x < 0.)
            || (p.iter().sum::<f64>() - 1.).abs() > 1e-12
        {
            return Err(format!("invalid policy row at {node:?}"));
        }
        Ok(p)
    }
    fn run(&self, location: PublicNode, tree: &Tree, villains: &[Hand]) -> Result<f64, String> {
        if villains.is_empty() {
            return Ok(0.);
        }
        let idx = match location {
            PublicNode::Turn(i) | PublicNode::River { node: i, .. } => i,
        };
        let n = &tree.nodes()[idx];
        let half = f64::from(tree.pot) / 2.;
        match n.kind {
            Kind::Folded(folder) => {
                let s = if folder == self.hero { -1. } else { 1. };
                Ok(s * (half + f64::from(n.paid[folder]))
                    * villains.iter().map(|x| x.1).sum::<f64>())
            }
            Kind::Showdown => match location {
                PublicNode::River { card, .. } => {
                    Ok(self.showdown(card, half + f64::from(n.paid[0]), villains))
                }
                PublicNode::Turn(turn_terminal) => {
                    let mut total = 0.;
                    for card in 0..52 {
                        let Some(edge) = self.model.river_edge(turn_terminal, card) else {
                            continue;
                        };
                        if mask(self.own) & (1u64 << card) != 0 {
                            continue;
                        }
                        let compatible: Vec<_> = villains
                            .iter()
                            .filter(|(hand, _)| mask(*hand) & (1u64 << card) == 0)
                            .map(|(hand, m)| (*hand, *m / 44.))
                            .collect();
                        total += if let Some(river) = edge.betting {
                            self.run(
                                PublicNode::River {
                                    turn_terminal,
                                    card,
                                    node: 0,
                                },
                                river,
                                &compatible,
                            )?
                        } else {
                            self.showdown(card, half + f64::from(edge.matched_turn), &compatible)
                        };
                    }
                    Ok(total)
                }
            },
            Kind::Decision(actor) => {
                let next = |i| match location {
                    PublicNode::Turn(_) => PublicNode::Turn(i),
                    PublicNode::River {
                        turn_terminal,
                        card,
                        ..
                    } => PublicNode::River {
                        turn_terminal,
                        card,
                        node: i,
                    },
                };
                if actor == self.hero {
                    // Each child value already integrates all compatible hidden
                    // opponent hands. Never choose an action per hidden deal.
                    if self.best {
                        let mut peak = f64::NEG_INFINITY;
                        for &(_, i) in &n.edges {
                            peak = peak.max(self.run(next(i), tree, villains)?);
                        }
                        Ok(peak)
                    } else {
                        let p = self.row(location, actor, self.own, &n.edges)?;
                        let mut value = 0.;
                        for (&(_, i), p) in n.edges.iter().zip(p) {
                            if p > 0. {
                                value += p * self.run(next(i), tree, villains)?;
                            }
                        }
                        Ok(value)
                    }
                } else {
                    let mut branch = vec![Vec::new(); n.edges.len()];
                    for &(hand, w) in villains {
                        for (list, p) in branch
                            .iter_mut()
                            .zip(self.row(location, actor, hand, &n.edges)?)
                        {
                            if p > 0. {
                                list.push((hand, w * p));
                            }
                        }
                    }
                    let mut value = 0.;
                    for (&(_, i), posterior) in n.edges.iter().zip(branch) {
                        value += self.run(next(i), tree, &posterior)?;
                    }
                    Ok(value)
                }
            }
        }
    }
    fn showdown(&self, river: Card, half: f64, villains: &[Hand]) -> f64 {
        let [a, b, c, d] = self.model.board;
        let full = [a, b, c, d, river];
        let own = rank(full, self.own);
        half * villains
            .iter()
            .map(|&(v, w)| match own.cmp(&rank(full, v)) {
                std::cmp::Ordering::Greater => w,
                std::cmp::Ordering::Less => -w,
                std::cmp::Ordering::Equal => 0.,
            })
            .sum::<f64>()
    }
}

/// Evaluate a pure fixed-policy lookup. A policy is keyed only by public node,
/// acting seat and own hand. The budget bounds this diagnostic, not memory bytes.
pub fn evaluate(
    model: &TurnTree,
    ranges: [&[Hand]; 2],
    policy: &Policy<'_>,
    pair_node_budget: usize,
) -> Result<Values, String> {
    let board_mask = model.board.iter().fold(0u64, |m, c| m | (1u64 << c));
    let rows = [
        checked_hands(ranges[0], board_mask)?,
        checked_hands(ranges[1], board_mask)?,
    ];
    let ops = rows[0]
        .len()
        .checked_mul(rows[1].len())
        .and_then(|n| n.checked_mul(model.expanded_nodes))
        .ok_or("pair-node count overflow")?;
    if ops > pair_node_budget {
        return Err("fixed-policy pair-node budget exceeded".into());
    }
    let mut mass = 0.;
    for &(a, wa) in &rows[0] {
        for &(b, wb) in &rows[1] {
            if mask(a) & mask(b) == 0 {
                let joint = wa * wb;
                if joint == 0. {
                    return Err("positive joint reach underflow".into());
                }
                mass += joint;
            }
        }
    }
    if mass <= 0. {
        return Err("no compatible positive deal mass".into());
    }
    let mut out = Values {
        ev: [0.; 2],
        best_response: [0.; 2],
        half_nashconv: 0.,
    };
    for hero in 0..2 {
        for &(own, w) in &rows[hero] {
            let villain: Vec<_> = rows[1 - hero]
                .iter()
                .copied()
                .filter(|(v, _)| mask(own) & mask(*v) == 0)
                .collect();
            let mut walk = Walk {
                model,
                policy,
                hero,
                own,
                best: false,
            };
            out.ev[hero] += (w / mass) * walk.run(PublicNode::Turn(0), &model.turn, &villain)?;
            walk.best = true;
            out.best_response[hero] +=
                (w / mass) * walk.run(PublicNode::Turn(0), &model.turn, &villain)?;
        }
    }
    out.half_nashconv = (out.best_response[0] + out.best_response[1]) / 2.;
    Ok(out)
}
