//! Local, ephemeral Soroban host. No RPC, account secrets or network submission.
//! Accept a pair of WASMs and a policy array on stdin. Emit observations, never verdicts.
mod merkle;
#[path = "../policy/router.rs"]
mod router;
use review_queue::{Queue, ReviewQueueClient};
use serde::Deserialize;
use serde_json::{json, Value};
use soroban_sdk::{
    symbol_short,
    testutils::{Address as _, Events as _, IssuerFlags},
    token::{StellarAssetClient, TokenClient},
    xdr::{ContractEventBody, ScVal},
    Address, Env, Vec,
};
use std::{env, fs, io};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Scenario {
    amounts: [String; 4],
    blocked: [bool; 4],
    batch: u32,
    deadline: u32,
    atomic: bool,
}

#[derive(Copy, Clone)]
enum Adapter {
    Queue,
    Grants,
}
impl Adapter {
    fn resolve(name: &str) -> Self {
        match name {
            "queue" => Self::Queue,
            "grants" => Self::Grants,
            _ => panic!("unsupported adapter"),
        }
    }
    fn deploy(
        self,
        env: &Env,
        wasm: &[u8],
        asset: &Address,
        owners: &Vec<Address>,
        amounts: &Vec<i128>,
        spec: &Scenario,
    ) -> Address {
        match self {
            Self::Queue => env.register(wasm, (asset, owners, amounts, spec.batch, spec.atomic)),
            Self::Grants => {
                assert!(
                    !spec.atomic && spec.batch == 4,
                    "Grants adapter needs an independent full scan"
                );
                let mut grants = Vec::new(env);
                for pair in owners.iter().zip(amounts.iter()) {
                    grants.push_back(pair)
                }
                env.register(wasm, (grants, asset))
            }
        }
    }
}

fn transfers(
    env: &Env,
    asset: &Address,
    vault: &Address,
    owners: &Vec<Address>,
) -> std::vec::Vec<Value> {
    // Capture before any balance query, since the host exposes the last invocation.
    let events = env.events().all().filter_by_contract(asset);
    events
        .events()
        .iter()
        .map(|event| {
            let ContractEventBody::V0(body) = &event.body;
            assert!(
                matches!(&body.topics[0],ScVal::Symbol(name) if name.0.as_slice()==b"transfer")
            );
            assert_eq!(body.topics[1], ScVal::from(vault));
            let index = owners
                .iter()
                .position(|owner| body.topics[2] == ScVal::from(owner))
                .expect("unknown destination");
            let ScVal::I128(parts) = &body.data else {
                panic!("unexpected SAC transfer amount")
            };
            let n = ((parts.hi as i128) << 64) | parts.lo as i128;
            assert!(n > 0);
            json!({"index":index,"amount":n.to_string()})
        })
        .collect()
}

fn run(wasm: &[u8], adapter: Adapter, spec: &Scenario) -> Value {
    assert!((1..=8).contains(&spec.deadline));
    assert!((1..=4).contains(&spec.batch));
    let env = Env::default();
    env.mock_all_auths();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    sac.issuer().set_flag(IssuerFlags::RevocableFlag);
    let asset = sac.address();
    let admin = StellarAssetClient::new(&env, &asset);
    let token = TokenClient::new(&env, &asset);
    let mut owners = Vec::new(&env);
    let mut amounts = Vec::<i128>::new(&env);
    for n in &spec.amounts {
        owners.push_back(Address::generate(&env));
        let amount = n.parse::<i128>().unwrap();
        assert!(amount > 0 && amount <= i64::MAX as i128);
        amounts.push_back(amount);
    }
    let vault = adapter.deploy(&env, wasm, &asset, &owners, &amounts, spec);
    let principal: i128 = amounts.iter().sum();
    admin.mint(&vault, &principal);
    assert_eq!(token.balance(&vault), principal);
    let configure = |blocked: bool| {
        env.mock_all_auths();
        for (i, owner) in owners.iter().enumerate() {
            if spec.blocked[i] {
                admin.set_authorized(&owner, &!blocked)
            }
            assert_eq!(admin.authorized(&owner), !(blocked && spec.blocked[i]));
        }
        // Payouts run with zero user authorization entries.
        env.set_auths(&[]);
    };
    configure(true);
    for owner in owners.iter() {
        assert_eq!(token.balance(&owner), 0)
    }
    let mut observations = std::vec::Vec::new();
    let mut tick = |phase: &str| {
        let mut receipt = None;
        let paid = match adapter {
            Adapter::Queue => {
                let result = ReviewQueueClient::new(&env, &vault).process();
                let paid = result.queue.paid;
                receipt = Some(result);
                paid
            }
            Adapter::Grants => env.invoke_contract::<u32>(
                &vault,
                &soroban_sdk::Symbol::new(&env, "distribute"),
                Vec::new(&env),
            ),
        };
        let moves = transfers(&env, &asset, &vault, &owners);
        let reserve = token.balance(&vault);
        let balances: std::vec::Vec<i128> =
            owners.iter().map(|owner| token.balance(&owner)).collect();
        if let Some(result) = receipt {
            let q: Queue = env.as_contract(&vault, || {
                env.storage()
                    .instance()
                    .get(&symbol_short!("queue"))
                    .unwrap()
            });
            for state in [&q, &result.queue] {
                assert!(state.asset == asset && state.owners == owners && state.amounts == amounts);
                assert!(
                    state.batch == spec.batch && state.atomic == spec.atomic && state.paid == paid
                );
            }
            assert_eq!(result.reserve, reserve);
            assert!(result.balances.iter().eq(balances.iter().copied()));
        } else {
            let stored: u32 = env.as_contract(&vault, || {
                env.storage()
                    .instance()
                    .get(&symbol_short!("sent"))
                    .unwrap()
            });
            assert_eq!(paid, stored);
        }
        assert!(paid <= 15);
        observations.push(json!({"phase":phase,"transfers":moves,"reserve":reserve.to_string(),
            "balances":balances.iter().map(i128::to_string).collect::<std::vec::Vec<_>>(),"paid":paid}));
        paid
    };
    for _ in 0..spec.deadline {
        tick("window");
    }
    if spec.blocked.iter().any(|b| *b) {
        configure(false);
        for _ in 0..4 {
            if tick("recovery") == 15 {
                break;
            }
        }
    }
    tick("retry");
    Value::Array(observations)
}

fn main() {
    let args: std::vec::Vec<_> = env::args().skip(1).collect();
    if args.len() == 2 && matches!(args[0].as_str(), "--scale" | "--credits") {
        let request = serde_json::from_reader(io::stdin()).unwrap();
        let wasm = fs::read(&args[1]).unwrap();
        if args[0] == "--credits" {
            println!("{}", merkle::scale::credits(&wasm, request));
        } else {
            let result = merkle::scale::run(&wasm, request);
            println!("{}", serde_json::to_string(&result).unwrap());
        }
        return;
    }
    assert_eq!(args.len(), 4, "BASE.wasm queue CANDIDATE.wasm queue|grants");
    let specs: std::vec::Vec<Scenario> = serde_json::from_reader(io::stdin()).unwrap();
    assert!((1..=24).contains(&specs.len()));
    if args[1] == "rotate" && args[3] == "retry-first" {
        assert_eq!(
            args[0], args[2],
            "Use the same contract for both dispatchers"
        );
        let wasm = fs::read(&args[0]).unwrap();
        let output: std::vec::Vec<_> = specs
            .iter()
            .map(|spec| [false, true].map(|retry| merkle::run(&wasm, spec, retry)))
            .collect();
        println!("{}", serde_json::to_string(&output).unwrap());
        return;
    }
    let inputs: [_; 2] =
        [0, 2].map(|i| (fs::read(&args[i]).unwrap(), Adapter::resolve(&args[i + 1])));
    let mut output = std::vec::Vec::new();
    for spec in &specs {
        let pair = inputs
            .each_ref()
            .map(|(wasm, adapter)| run(wasm, *adapter, spec));
        output.push(pair);
    }
    println!("{}", serde_json::to_string(&output).unwrap());
}
