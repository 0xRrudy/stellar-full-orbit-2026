use super::*;
use soroban_sdk::{testutils::Address as _, token::StellarAssetClient, vec};

struct Fixture {
    env: Env,
    asset: Address,
    queue: Address,
    users: Vec<Address>,
}

impl Fixture {
    fn new(batch: u32, atomic: bool, funding: i128) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
        sac.issuer()
            .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
        let asset = sac.address();
        let users = Vec::from_array(
            &env,
            core::array::from_fn::<_, 4, _>(|_| Address::generate(&env)),
        );
        let queue = env.register(
            ReviewQueue,
            (
                &asset,
                &users,
                vec![&env, 10i128, 20, 30, 40],
                batch,
                atomic,
            ),
        );
        StellarAssetClient::new(&env, &asset).mint(&queue, &funding);
        Self {
            env,
            asset,
            queue,
            users,
        }
    }
    fn allow(&self, index: u32, allowed: bool) {
        StellarAssetClient::new(&self.env, &self.asset)
            .set_authorized(&self.users.get_unchecked(index), &allowed);
    }
    fn client(&self) -> ReviewQueueClient<'_> {
        ReviewQueueClient::new(&self.env, &self.queue)
    }
}

#[test]
fn funded_and_idempotent() {
    let f = Fixture::new(4, false, 100);
    for _ in 0..2 {
        let r = f.client().process();
        assert_eq!(r.reserve, 0);
        assert_eq!(r.queue.paid, 15);
        assert_eq!(r.balances, r.queue.amounts);
    }
}

#[test]
fn refusals_at_each_position_and_repair() {
    for i in 0..4 {
        let f = Fixture::new(4, false, 100);
        f.allow(i, false);
        let expected = if cfg!(feature = "fifo") {
            (1 << i) - 1
        } else {
            15 ^ (1 << i)
        };
        for _ in 0..4 {
            let r = f.client().process();
            assert_eq!(r.queue.paid, expected);
            assert_eq!(r.reserve + r.balances.iter().sum::<i128>(), 100);
        }
        f.allow(i, true);
        let r = f.client().process();
        assert_eq!(r.queue.paid, 15);
        assert_eq!(r.balances, r.queue.amounts);
    }
}

#[test]
fn four_calls_are_a_budget() {
    let f = Fixture::new(1, false, 100);
    f.allow(0, false);
    for total in [0, 20, 50, 90] {
        let r = f.client().process();
        assert_eq!(
            100 - r.reserve,
            if cfg!(feature = "fifo") { 0 } else { total }
        );
    }
    f.allow(0, true);
    for _ in 0..4 {
        f.client().process();
    }
    assert_eq!(f.client().process().reserve, 0);
}

#[test]
fn two_calls_keep_the_last_slot_for_d() {
    // Both policies have exactly two calls. A refusal must not silently
    // consume D's slot when independent claims can be processed separately.
    for block_a in [false, true] {
        let f = Fixture::new(2, false, 100);
        f.allow(2, false);
        if block_a {
            f.allow(0, false);
        }
        f.client().process();
        let due = f.client().process();
        let fifo = cfg!(feature = "fifo");
        let a = if block_a { 0 } else { 10 };
        let b = if fifo && block_a { 0 } else { 20 };
        let d = if fifo { 0 } else { 40 };
        assert_eq!(due.balances, vec![&f.env, a, b, 0, d]);
        assert_eq!(due.reserve, 100 - a - b - d);

        f.allow(0, true);
        f.allow(2, true);
        f.client().process();
        let settled = f.client().process();
        assert_eq!(settled.balances, settled.queue.amounts);
        assert_eq!(settled.reserve, 0);
        assert_eq!(f.client().process().balances, settled.balances);
    }
}

#[test]
fn group_rolls_back_on_late_refusal() {
    let f = Fixture::new(4, true, 100);
    f.allow(2, false);
    assert!(f.client().try_process().is_err());
    let token = TokenClient::new(&f.env, &f.asset);
    assert_eq!(token.balance(&f.queue), 100);
    assert_eq!(token.balance(&f.users.get_unchecked(0)), 0);
    f.allow(2, true);
    assert_eq!(f.client().process().queue.paid, 15);
}

#[test]
fn group_waits_for_first_recipient() {
    let f = Fixture::new(4, true, 100);
    f.allow(0, false);
    assert_eq!(f.client().process().reserve, 100);
    f.allow(0, true);
    assert_eq!(f.client().process().reserve, 0);
}

#[test]
fn insufficient_reserve_stops_before_any_payment() {
    let f = Fixture::new(4, false, 99);
    assert!(f.client().try_process().is_err());
    assert_eq!(TokenClient::new(&f.env, &f.asset).balance(&f.queue), 99);
}

#[test]
#[should_panic]
fn rejects_a_payout_to_the_queue_itself() {
    let f = Fixture::new(4, false, 100);
    let queue = Address::generate(&f.env);
    let mut owners = f.users.clone();
    owners.set(2, queue.clone());
    f.env.register_at(
        &queue,
        ReviewQueue,
        (
            &f.asset,
            owners,
            vec![&f.env, 10_i128, 20, 30, 40],
            4_u32,
            false,
        ),
    );
}

#[test]
#[should_panic]
fn rejects_an_unrepresentable_total_before_funding() {
    let f = Fixture::new(4, false, 100);
    f.env.register(
        ReviewQueue,
        (
            &f.asset,
            f.users,
            vec![&f.env, i128::MAX, 1, 1, 1],
            4_u32,
            false,
        ),
    );
}

#[test]
fn accepts_a_representable_total_at_the_boundary() {
    let f = Fixture::new(4, false, 100);
    let amounts = vec![&f.env, i128::MAX - 3, 1, 1, 1];
    let queue = f.env.register(
        ReviewQueue,
        (&f.asset, f.users, amounts.clone(), 4_u32, false),
    );
    f.env.as_contract(&queue, || {
        let state: Queue = f
            .env
            .storage()
            .instance()
            .get(&symbol_short!("queue"))
            .unwrap();
        assert_eq!(state.amounts, amounts);
    });
}
