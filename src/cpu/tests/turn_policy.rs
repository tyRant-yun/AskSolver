use riverline_river_cpu::{
    cards::{card, combo},
    ir::{two_street::TurnTree, Action, Rules},
    turn_policy::{evaluate, PublicNode},
};
fn rules(bet: bool) -> Rules {
    Rules {
        pot: 200,
        stacks: [300, 300],
        minimum: 10,
        raise_cap: 0,
        bets: [if bet { vec![5000] } else { vec![] }, vec![]],
        raises: [vec![], vec![]],
    }
}
fn board() -> [u8; 4] {
    ["2c", "3d", "7h", "9s"].map(|c| card(c).unwrap())
}
fn near(a: f64, b: f64) {
    assert!((a - b).abs() < 1e-10, "{a} != {b}");
}

#[test]
fn checkdown_equals_two_outs_analytic() {
    let t = TurnTree::build(board(), &rules(false), &rules(false), 20000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.)];
    let k = [(combo("KcKd").unwrap(), 1.)];
    let got = evaluate(&t, [&a, &k], &|_, _, _, _| vec![1.], 20000).unwrap();
    near(got.ev[0], 100. * 40. / 44.);
    near(got.ev[1], -got.ev[0]);
    near(got.best_response[0], got.ev[0]);
    near(got.best_response[1], got.ev[1]);
    near(got.half_nashconv, 0.);
}

#[test]
fn folded_river_bet_does_not_change_turn_net_investment() {
    let t = TurnTree::build(board(), &rules(true), &rules(true), 20000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.)];
    let k = [(combo("KcKd").unwrap(), 1.)];
    let got = evaluate(
        &t,
        [&a, &k],
        &|node, actor, _, edges| {
            edges
                .iter()
                .map(|(a, _)| {
                    let pick = match (node, actor) {
                        (PublicNode::Turn(_), 0) => matches!(a, Action::Bet(_)),
                        (PublicNode::Turn(_), 1) => *a == Action::Call,
                        (PublicNode::River { .. }, 0) => matches!(a, Action::Bet(_)),
                        (PublicNode::River { .. }, 1) => *a == Action::Fold,
                        _ => false,
                    };
                    if edges.len() == 1 || pick {
                        1.
                    } else {
                        0.
                    }
                })
                .collect()
        },
        20000,
    )
    .unwrap();
    near(got.ev[0], 200.);
    near(got.ev[1], -200.);
    near(got.best_response[0], 200.);
    near(got.best_response[1], -100.); // Calling then choosing yields -1900/11, worse than folding.
}

#[test]
fn best_response_cannot_see_hidden_hand() {
    let t = TurnTree::build(board(), &rules(false), &rules(true), 20_000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.), (combo("QcQd").unwrap(), 1.)];
    let k = [(combo("KcKd").unwrap(), 1.)];
    let got = evaluate(
        &t,
        [&a, &k],
        &|_, _, _, edges| {
            edges
                .iter()
                .map(|(a, _)| {
                    if edges.len() == 1 || matches!(a, Action::Bet(_) | Action::Fold) {
                        1.
                    } else {
                        0.
                    }
                })
                .collect()
        },
        20_000,
    )
    .unwrap();
    near(got.ev[0], 100.);
    near(got.ev[1], -100.);
    near(got.best_response[0], 100.);
    near(got.best_response[1], 75. / 11.);
    near(got.half_nashconv, (100. + 75. / 11.) / 2.);
    assert!(got.best_response[1] < 50.); // Opponent private cards would wrongly increase BR to 50.
}
