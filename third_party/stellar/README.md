# Stellar Merkle distribution example

Source: [stellar/soroban-examples at 53536cff84f45f2a436f00afd3a9e7eb208cc783](https://github.com/stellar/soroban-examples/tree/53536cff84f45f2a436f00afd3a9e7eb208cc783/merkle_distribution).

The upstream [Apache 2.0 license](LICENSE), Cargo manifest, contract implementation and tests are byte-for-byte copies. They remain under the upstream license. The Makefile and generated test snapshots are omitted. The local Cargo lockfile upgrades `serde_json` from 1.0.151 to 1.0.157 to address three Rust advisories. The local host now resolves `curve25519-dalek` to 4.1.3 throughout, dropping the separate 5.0.0 resolution and its extra dependencies. The upstream lockfile SHA-256 is `095ff4ccd1d0617a0014910d6fb01b04c846e316a0c8be89c6aa47ff8119f41d`. Run `sha256sum -c SHA256SUMS` in this directory to check the local files. Use the pinned URL above to check the unchanged contract source independently.

PayoutDiff supplies its own [host adapter](../../examples/merkle/mod.rs), dispatchers, policies, evaluator and UI. The experiment compares two ways of scheduling claims against this example. It makes no claim about how any third party schedules payouts, uses this tool or endorses it.
