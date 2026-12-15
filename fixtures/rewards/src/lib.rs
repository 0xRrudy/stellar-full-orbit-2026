#![no_std]
//! Independent grant example with a second interface. Each call scans unpaid
//! awards. No cursor, queue storage or status receipt is exposed to the runner.
use soroban_sdk::{contract, contractimpl, symbol_short, token::TokenClient, Address, Env, Vec};

#[contract]
pub struct GrantRound;

#[contractimpl]
impl GrantRound {
    pub fn __constructor(env: Env, grants: Vec<(Address, i128)>, token: Address) {
        assert!(grants.len() == 4);
        for (owner, amount) in grants.iter() {
            assert!(amount > 0 && owner != env.current_contract_address());
        }
        let s = env.storage().instance();
        s.set(&symbol_short!("token"), &token);
        s.set(&symbol_short!("grants"), &grants);
        s.set(&symbol_short!("sent"), &0_u32);
    }
    pub fn distribute(env: Env) -> u32 {
        let s = env.storage().instance();
        let grants: Vec<(Address, i128)> = s.get(&symbol_short!("grants")).unwrap();
        let address: Address = s.get(&symbol_short!("token")).unwrap();
        let token = TokenClient::new(&env, &address);
        let vault = env.current_contract_address();
        let mut sent: u32 = s.get(&symbol_short!("sent")).unwrap();
        for (i, (owner, n)) in grants.iter().enumerate() {
            let bit = 1u32 << i;
            if sent & bit == 0 && matches!(token.try_transfer(&vault, &owner, &n), Ok(Ok(()))) {
                sent |= bit;
            }
        }
        s.set(&symbol_short!("sent"), &sent);
        sent
    }
}
