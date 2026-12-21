//! A single funded distribution per policy, with a proof for each actual
//! recipient. Duplicate the last node at odd levels, never mint padding funds.
use super::*;
use crate::router::{Router, MAX, SLOTS};
use serde::Deserialize;
use std::{time::Instant, vec::Vec as List};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Input {
    amounts: List<String>,
    blocked: List<bool>,
    attempts: usize,
    retries: usize,
    // Explicit one-based test schedule, available only for credit recordings.
    dispatch: Option<List<usize>>,
}

fn measure(wasm: &[u8], input: &Input, retries: usize, trace: bool) -> Value {
    let n = input.amounts.len();
    assert!((1..=MAX).contains(&n) && input.blocked.len() == n);
    assert!((1..=SLOTS).contains(&input.attempts));
    if let Some(rows) = &input.dispatch {
        assert!(trace && retries == 0 && rows.len() == input.attempts);
        assert!(rows.iter().all(|row| (1..=n).contains(row)));
    }
    let mut scheduler = Router::new(n, retries);
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = sac.address();
    let admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);
    let funding = Address::generate(&env);
    let owners: List<Address> = (0..n).map(|_| Address::generate(&env)).collect();
    let amounts: List<i128> = input
        .amounts
        .iter()
        .map(|v| {
            let x = v.parse::<i128>().unwrap();
            assert!(x > 0 && x <= i64::MAX as i128);
            x
        })
        .collect();
    let total: i128 = amounts.iter().sum();
    assert!(total <= i64::MAX as i128);
    let leaves: List<Hash> = (0..n)
        .map(|i| {
            let r = Receiver {
                index: i as u32,
                address: owners[i].clone(),
                amount: amounts[i],
            };
            env.crypto().sha256(&r.to_xdr(&env)).to_bytes()
        })
        .collect();
    let mut tree = std::vec![leaves];
    while tree.last().unwrap().len() > 1 {
        let next = tree
            .last()
            .unwrap()
            .chunks(2)
            .map(|p| pair(&env, &p[0], p.last().unwrap()))
            .collect();
        tree.push(next);
    }
    let root = &tree.last().unwrap()[0];
    let digest = root
        .to_array()
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    admin.mint(&funding, &total);
    let vault = env.register(wasm, (root, &asset, total, &funding));
    assert_eq!(token.balance(&vault), total);
    assert_eq!(token.balance(&funding), 0);
    let authorize = |repair: bool| {
        env.mock_all_auths();
        for (i, owner) in owners.iter().enumerate() {
            if input.blocked[i] {
                admin.set_authorized(owner, &repair);
                assert_eq!(admin.authorized(owner), repair);
            }
        }
        env.set_auths(&[]);
    };
    authorize(false);
    let mut cpu = [0i64; 3];
    let mut peak = 0i64;
    let mut paid = std::vec![false;n];
    let mut reserve = total;
    let start = Instant::now();
    // Record only transfers observed in the host. The independent action
    // receives neither our verdict nor the router's expected outcome.
    let mut window = List::new();
    let mut recovery = std::vec![String::from("0");n];
    let mut retry = None;
    let mut submit = |i: usize, phase: usize| {
        let mut proof = Vec::new(&env);
        let mut idx = i;
        for level in &tree[..tree.len() - 1] {
            proof.push_back(level.get(idx ^ 1).unwrap_or(&level[idx]).clone());
            idx >>= 1;
        }
        let args = (i as u32, owners[i].clone(), amounts[i], proof).into_val(&env);
        let response = env.try_invoke_contract::<(), Error>(&vault, &symbol_short!("claim"), args);
        let resources = env.cost_estimate().resources();
        cpu[phase] += resources.instructions;
        peak = peak.max(resources.instructions);
        let success = match response {
            Ok(Ok(())) if phase != 2 && !(phase == 0 && input.blocked[i]) => true,
            Err(Ok(e)) if phase == 0 && input.blocked[i] && e == Error::from_contract_error(11) => {
                false
            }
            Err(Ok(e)) if phase == 2 && e == Error::from_contract_error(1) => false,
            other => panic!("Unexpected claim response at row {}: {other:?}", i + 1),
        };
        let events = transfers(
            &env,
            &asset,
            &vault,
            &soroban_sdk::vec![&env, owners[i].clone()],
        );
        if success {
            assert!(!paid[i]);
            assert_eq!(
                events,
                std::vec![json!({"index":0,"amount":amounts[i].to_string()})]
            );
            reserve -= amounts[i];
            paid[i] = true;
        } else {
            assert!(events.is_empty());
        }
        if trace {
            let credit = events
                .first()
                .map(|event| event["amount"].as_str().unwrap())
                .unwrap_or("0")
                .to_owned();
            match phase {
                0 => window.push(json!({"row":i+1, "credit":credit})),
                1 => recovery[i] = credit,
                2 => retry = Some(credit),
                _ => unreachable!(),
            }
        }
        assert_eq!(
            token.balance(&owners[i]),
            if paid[i] { amounts[i] } else { 0 }
        );
        assert_eq!(token.balance(&vault), reserve);
        success
    };
    let mut order = List::new();
    let mut settled = std::vec![false;n];
    for slot in 0..input.attempts {
        let i = match &input.dispatch {
            Some(rows) => rows[slot] - 1,
            None => {
                let Some(i) = scheduler.current() else { break };
                i
            }
        };
        assert!(!settled[i], "Use the repeat phase to retry paid rows");
        order.push(i);
        settled[i] = submit(i, 0);
        if input.dispatch.is_none() {
            scheduler.record(settled[i]);
        }
    }
    let deadline_ms = start.elapsed().as_millis();
    let held = token.balance(&vault);
    authorize(true);
    for (i, done) in settled.iter().enumerate() {
        if !done {
            assert!(submit(i, 1));
        }
    }
    assert!(!submit(0, 2));
    assert_eq!(reserve, 0);
    for (i, owner) in owners.iter().enumerate() {
        assert_eq!(token.balance(owner), amounts[i]);
    }
    env.as_contract(&vault, || {
        let store = env.storage().instance();
        assert_eq!(store.get::<_, Hash>(&DataKey::RootHash), Some(root.clone()));
        for i in 0..n {
            assert!(store.has(&DataKey::Claimed(i as u32)));
        }
    });
    if trace {
        return json!({"root":digest, "trace":{
            "format":"payoutdiff.credits.v1", "window":window, "held":held.to_string(),
            "recovery":recovery, "finalReserve":token.balance(&vault).to_string(),
            "retry":retry.unwrap()
        }});
    }
    json!({"root":digest,"order":order,"settled":settled,"held":held.to_string(),"cpu":cpu,
      "peak":peak,"windowMs":deadline_ms,"totalMs":start.elapsed().as_millis(),"retry":"already-claimed","finalReserve":"0"})
}

pub fn run(wasm: &[u8], request: Input) -> [Value; 2] {
    [SLOTS, request.retries].map(|cap| measure(wasm, &request, cap, false))
}

pub fn credits(wasm: &[u8], request: Input) -> Value {
    measure(wasm, &request, request.retries, true)
}
