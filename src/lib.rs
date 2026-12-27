#![no_std]
//! Bounded four-claim fixture for payout reviews on Stellar Testnet.
//! Anyone can advance the clock. No caller can choose a destination or an amount.
use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, token::TokenClient, Address, Env, Vec,
};

#[contracttype]
#[derive(Clone)]
pub struct Queue {
    pub asset: Address,
    pub owners: Vec<Address>,
    pub amounts: Vec<i128>,
    pub paid: u32,
    pub cursor: u32,
    pub atomic: bool,
    pub batch: u32,
}

#[contracttype]
pub struct Receipt {
    pub queue: Queue,
    pub reserve: i128,
    pub balances: Vec<i128>,
}

#[contract]
pub struct ReviewQueue;

#[contractimpl]
impl ReviewQueue {
    pub fn __constructor(
        env: Env,
        asset: Address,
        owners: Vec<Address>,
        amounts: Vec<i128>,
        batch: u32,
        atomic: bool,
    ) {
        assert!(owners.len() == 4 && amounts.len() == 4);
        assert!((1..=4).contains(&batch) && (!atomic || batch == 4));
        let mut total = 0_i128;
        for i in 0..4 {
            assert!(amounts.get_unchecked(i) > 0);
            assert!(owners.first_index_of(owners.get_unchecked(i)) == Some(i));
            assert!(owners.get_unchecked(i) != env.current_contract_address());
            total = total
                .checked_add(amounts.get_unchecked(i))
                .expect("payout total overflow");
        }
        let q = Queue {
            asset,
            owners,
            amounts,
            batch,
            atomic,
            paid: 0,
            cursor: 0,
        };
        env.storage().instance().set(&symbol_short!("queue"), &q);
    }

    pub fn process(env: Env) -> Receipt {
        let store = env.storage().instance();
        let key = symbol_short!("queue");
        let mut q: Queue = store.get(&key).unwrap();
        let token = TokenClient::new(&env, &q.asset);
        let vault = env.current_contract_address();
        let mut due = 0;
        for i in 0..4 {
            if q.paid & (1 << i) == 0 {
                due += q.amounts.get_unchecked(i);
            }
        }
        assert!(token.balance(&vault) >= due);
        // The cursor wraps so a repaired claim is reachable without a privileged reset.
        for _ in 0..q.batch {
            let i = q.cursor;
            let bit = 1 << i;
            if q.paid & bit == 0 {
                let owner = q.owners.get_unchecked(i);
                let amount = q.amounts.get_unchecked(i);
                match token.try_transfer(&vault, &owner, &amount) {
                    Ok(Ok(())) => q.paid |= bit,
                    Ok(Err(_)) => panic!("invalid transfer result"),
                    Err(_) if q.atomic => {
                        // A refusal later in the group must roll back earlier transfers.
                        assert!(q.paid == 0);
                        break;
                    }
                    Err(_) if cfg!(feature = "fifo") => break,
                    // A refusal consumes one slot, not the rest of the batch.
                    Err(_) => (),
                }
            }
            q.cursor = (i + 1) % 4;
        }
        store.set(&key, &q);
        let mut balances = Vec::new(&env);
        for owner in q.owners.iter() {
            balances.push_back(token.balance(&owner));
        }
        Receipt {
            queue: q,
            reserve: token.balance(&vault),
            balances,
        }
    }
}

#[cfg(test)]
mod test;
