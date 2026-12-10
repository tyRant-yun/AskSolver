use riverline_river_cpu::{
    cards::{card, combo},
    flop_policy::{evaluate_flop, FlopSite},
    ir::{three_street::FlopTree, Action, Rules},
    turn_policy::PublicNode,
};

fn setup(bet: u32) -> Rules {
    Rules {
        pot: 200,
        stacks: [300; 2],
        minimum: 10,
        raise_cap: 0,
        bets: [if bet == 0 { vec![] } else { vec![bet] }, vec![]],
        raises: [vec![], vec![]],
    }
}
fn near(x: f64, y: f64) {
    assert!((x - y).abs() < 1e-8, "{x} != {y}");
}
fn board() -> [u8; 3] {
    ["2c", "3d", "7h"].map(|s| card(s).unwrap())
}

#[test]
fn all_in_profile_and_both_information_set_responses_match_fraction_oracle() {
    let m = FlopTree::build(board(), &setup(15000), &setup(0), &setup(0), 20_000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.), (combo("QcQd").unwrap(), 0.5)];
    let b = [(combo("KcKd").unwrap(), 1.), (combo("AcKs").unwrap(), 0.25)];
    let policy = |_: FlopSite, _: usize, _: [u8; 2], actions: &[Action]| {
        actions
            .iter()
            .map(|x| {
                if actions.len() == 1 || matches!(x, Action::Bet(_) | Action::Call) {
                    1.
                } else {
                    0.
                }
            })
            .collect()
    };
    assert!(evaluate_flop(&m, [&a, &b], &policy, 1).is_err());
    let v = evaluate_flop(&m, [&a, &b], &policy, 100_000).unwrap();
    near(v.ev[0], 16800. / 143.);
    near(v.ev[1], -16800. / 143.);
    near(v.best_response[0], 6040. / 33.);
    near(v.best_response[1], -100.);
    near(v.half_nashconv, 1370. / 33.);
}

#[test]
fn fixed_policy_tracks_betting_on_all_three_streets() {
    let m = FlopTree::build(board(), &setup(5000), &setup(2500), &setup(2500), 100_000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.)];
    let b = [(combo("KcKd").unwrap(), 1.)];
    let v = evaluate_flop(
        &m,
        [&a, &b],
        &|site, seat, _, actions| {
            let river = matches!(
                site,
                FlopSite::AfterTurnCard {
                    site: PublicNode::River { .. },
                    ..
                }
            );
            actions
                .iter()
                .map(|x| {
                    let pick = match (seat, river) {
                        (0, _) => matches!(x, Action::Bet(_)),
                        (1, true) => *x == Action::Fold,
                        _ => *x == Action::Call,
                    };
                    if actions.len() == 1 || pick {
                        1.
                    } else {
                        0.
                    }
                })
                .collect()
        },
        100_000,
    )
    .unwrap();
    near(v.ev[0], 300.);
    near(v.ev[1], -300.);
    assert!(v.best_response[0] >= 300. - 1e-8 && v.best_response[1] >= -100. - 1e-8);
}

#[test]
fn audited_average_converges_on_a_real_three_street_betting_tree() {
    use riverline_river_cpu::flop_train::FlopTrainer;
    let m = FlopTree::build(board(), &setup(5000), &setup(2500), &setup(2500), 100_000).unwrap();
    let a = [(combo("AcAd").unwrap(), 1.), (combo("QcQd").unwrap(), 0.5)];
    let b = [(combo("KcKd").unwrap(), 1.), (combo("AcKs").unwrap(), 0.25)];
    assert!(FlopTrainer::new(&m, [&a, &b], 1).is_err());
    let mut s = FlopTrainer::new(&m, [&a, &b], 500_000).unwrap();
    let before = s.audit().unwrap().half_nashconv;
    assert!(before > 0.2);
    let mut after = before;
    for _ in 0..40 {
        s.train(100).unwrap();
        let v = s.audit().unwrap();
        near(v.ev[0], -v.ev[1]);
        assert!(v.best_response[0] + 1e-8 >= v.ev[0] && v.best_response[1] + 1e-8 >= v.ev[1]);
        after = v.half_nashconv;
        if after <= 0.2 {
            break;
        }
    }
    assert!(
        after >= -1e-8 && after <= 0.2,
        "{} rounds: {before} => {after}",
        s.rounds()
    );
    println!(
        "{} nodes, {} rounds: {before:.10} => {after:.10} cbb",
        m.expanded_nodes,
        s.rounds()
    );
    if let Some(path) = std::env::var_os("RIVERLINE_FLOP_RECEIPT") {
        let f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .unwrap();
        s.write_reference(std::io::BufWriter::new(f)).unwrap();
    }
}
