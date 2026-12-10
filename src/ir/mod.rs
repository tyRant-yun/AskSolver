//! All monetary fields are integer centibb. Bet and Raise specify total commitments.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Action {
    Check,
    Bet(u32),
    Fold,
    Call,
    Raise(u32),
}
#[derive(Debug)]
pub enum Kind {
    Decision(usize),
    Folded(usize),
    Showdown,
}
#[derive(Debug)]
pub struct Node {
    pub kind: Kind,
    pub paid: [u32; 2],
    pub edges: Vec<(Action, usize)>,
}
pub struct Rules {
    pub pot: u32,
    pub stacks: [u32; 2],
    pub minimum: u32,
    pub raise_cap: u32,
    /// Per-seat fractions in basis points of the pot after matching any outstanding bet.
    pub bets: [Vec<u32>; 2],
    pub raises: [Vec<u32>; 2],
}
pub struct Tree {
    pub(crate) nodes: Vec<Node>,
    pub(crate) pot: u32,
}
impl Tree {
    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }
    pub fn build(r: &Rules) -> Result<Self, String> {
        if r.pot == 0 || r.minimum == 0 || r.stacks.contains(&0) {
            return Err("positive pot, stacks and minimum required".into());
        }
        for sizes in r.bets.iter().chain(&r.raises) {
            if sizes.contains(&0)
                || sizes
                    .iter()
                    .collect::<std::collections::BTreeSet<_>>()
                    .len()
                    != sizes.len()
            {
                return Err("zero or duplicate size".into());
            }
        }
        let mut tree = Self {
            nodes: vec![],
            pot: r.pot,
        };
        tree.branch(r, 0, [0, 0], false, r.minimum, 0)?;
        Ok(tree)
    }
    fn node(&mut self, kind: Kind, paid: [u32; 2]) -> usize {
        let id = self.nodes.len();
        self.nodes.push(Node {
            kind,
            paid,
            edges: vec![],
        });
        id
    }
    fn branch(
        &mut self,
        r: &Rules,
        p: usize,
        paid: [u32; 2],
        checked: bool,
        last: u32,
        raises: u32,
    ) -> Result<usize, String> {
        if self.nodes.len() > 250_000 || raises > 128 {
            return Err("reference tree resource limit".into());
        }
        let id = self.node(Kind::Decision(p), paid);
        let q = 1 - p;
        let high = paid[q];
        let facing = high > paid[p];
        let mut edges = Vec::new();
        if facing {
            edges.push((Action::Fold, self.node(Kind::Folded(p), paid)));
            edges.push((Action::Call, self.node(Kind::Showdown, [high; 2])));
        } else {
            let next = if checked {
                self.node(Kind::Showdown, paid)
            } else {
                self.branch(r, q, paid, true, last, raises)?
            };
            edges.push((Action::Check, next));
        }
        let cap = r.stacks[0].min(r.stacks[1]);
        if high < cap && (!facing || raises < r.raise_cap) {
            let sizes = if facing { &r.raises[p] } else { &r.bets[p] };
            let pot = r.pot as u128 + 2 * high as u128;
            let mut targets = std::collections::BTreeSet::new();
            for &size in sizes {
                let increment = (pot * size as u128 + 5000) / 10000;
                let target = (high as u128 + increment).min(cap as u128) as u32;
                if target == cap || target - high >= last {
                    targets.insert(target);
                }
            }
            for target in targets {
                let mut next = paid;
                next[p] = target;
                let child =
                    self.branch(r, q, next, false, target - high, raises + u32::from(facing))?;
                edges.push((
                    if facing {
                        Action::Raise(target)
                    } else {
                        Action::Bet(target)
                    },
                    child,
                ));
            }
        }
        self.nodes[id].edges = edges;
        Ok(id)
    }
}

pub mod three_street;
pub mod two_street;
