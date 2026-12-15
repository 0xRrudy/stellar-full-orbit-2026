//! Exercise the unmodified Stellar Merkle distribution WASM with two local
//! dispatchers. A slot here is a claim attempt, including a token refusal.
pub mod scale;
use super::{transfers, Scenario};
use serde_json::{json, Value};
use soroban_sdk::{
    contracttype, symbol_short,
    testutils::{Address as _, IssuerFlags},
    token::{StellarAssetClient, TokenClient},
    vec,
    xdr::ToXdr,
    Address, Bytes, BytesN, Env, Error, IntoVal, Vec,
};

#[contracttype]
struct Receiver {
    index: u32,
    address: Address,
    amount: i128,
}
#[contracttype]
enum DataKey {
    RootHash,
    TokenAddress,
    Claimed(u32),
}

type Hash = BytesN<32>;

fn pair(env: &Env, a: &Hash, b: &Hash) -> Hash {
    let mut nodes = [a.to_array(), b.to_array()];
    nodes.sort();
    let mut bytes = Bytes::new(env);
    for n in nodes {
        bytes.extend_from_slice(&n);
    }
    env.crypto().sha256(&bytes).to_bytes()
}

pub(super) fn run(wasm: &[u8], spec: &Scenario, retry_first: bool) -> Value {
    assert!(spec.batch == 1 && !spec.atomic && spec.deadline == 4);
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = sac.address();
    let admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);
    let funding = Address::generate(&env);
    let owners = Vec::from_array(
        &env,
        core::array::from_fn::<_, 4, _>(|_| Address::generate(&env)),
    );
    let amounts = spec.amounts.each_ref().map(|n| n.parse::<i128>().unwrap());
    let capital: i128 = amounts.iter().sum();
    let leaves = core::array::from_fn::<_, 4, _>(|i| {
        let node = Receiver {
            index: i as u32,
            address: owners.get_unchecked(i as u32),
            amount: amounts[i],
        };
        env.crypto().sha256(&node.to_xdr(&env)).to_bytes()
    });
    let parents = [
        pair(&env, &leaves[0], &leaves[1]),
        pair(&env, &leaves[2], &leaves[3]),
    ];
    let root = pair(&env, &parents[0], &parents[1]);
    let digest = root
        .to_array()
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect::<String>();
    admin.mint(&funding, &capital);
    let vault = env.register(wasm, (&root, &asset, capital, &funding));
    assert_eq!(token.balance(&funding), 0);
    assert_eq!(token.balance(&vault), capital);
    let mask = || {
        env.as_contract(&vault, || {
            let store = env.storage().instance();
            assert_eq!(store.get::<_, Hash>(&DataKey::RootHash), Some(root.clone()));
            assert_eq!(
                store.get::<_, Address>(&DataKey::TokenAddress),
                Some(asset.clone())
            );
            (0..4).fold(0u32, |bits, i| {
                bits | ((store.has(&DataKey::Claimed(i)) as u32) << i)
            })
        })
    };
    assert_eq!(mask(), 0);
    let authorize = |repair: bool| {
        env.mock_all_auths();
        for (i, owner) in owners.iter().enumerate() {
            if spec.blocked[i] {
                admin.set_authorized(&owner, &repair);
            }
            assert_eq!(admin.authorized(&owner), repair || !spec.blocked[i]);
        }
        env.set_auths(&[]);
    };
    authorize(false);
    let mut steps = std::vec::Vec::new();
    let mut attempt = |phase: &str, i: usize| {
        let proof = vec![&env, leaves[i ^ 1].clone(), parents[(i / 2) ^ 1].clone()];
        let owner = owners.get_unchecked(i as u32);
        let authorized = admin.authorized(&owner);
        let args = ((i as u32), owner, amounts[i], proof).into_val(&env);
        let result = env.try_invoke_contract::<(), Error>(&vault, &symbol_short!("claim"), args);
        let status = match result {
            Ok(Ok(())) if authorized && phase != "retry" => "paid",
            Err(Ok(e))
                if !authorized && phase == "window" && e == Error::from_contract_error(11) =>
            {
                "blocked"
            }
            Err(Ok(e)) if phase == "retry" && e == Error::from_contract_error(1) => {
                "already-claimed"
            }
            other => panic!("Unexpected claim outcome {other:?}"),
        };
        let events = transfers(&env, &asset, &vault, &owners);
        let bits = mask();
        let balances: std::vec::Vec<_> = owners
            .iter()
            .map(|id| token.balance(&id).to_string())
            .collect();
        steps.push(json!({"phase":phase,"transfers":events,"reserve":token.balance(&vault).to_string(),
             "balances":balances,"paid":bits,"claim":{"index":i,"status":status,"authorized":authorized,"root":digest}}));
        bits
    };
    let mut bits = 0u32;
    for slot in 0..4 {
        let i = if retry_first {
            bits.trailing_ones() as usize
        } else {
            slot
        };
        bits = attempt("window", i);
    }
    if spec.blocked.iter().any(|b| *b) {
        authorize(true);
        for i in 0..4 {
            if bits & (1 << i) == 0 {
                bits = attempt("recovery", i);
            }
        }
    }
    assert_eq!(bits, 15);
    attempt("retry", 0);
    Value::Array(steps)
}
