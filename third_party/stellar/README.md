# Stellar Merkle distribution example

Source: [stellar/soroban-examples at 53536cff84f45f2a436f00afd3a9e7eb208cc783](https://github.com/stellar/soroban-examples/tree/53536cff84f45f2a436f00afd3a9e7eb208cc783/merkle_distribution).

The upstream [Apache 2.0 license](LICENSE), Cargo manifest and lockfile, contract implementation and tests are byte-for-byte copies. They remain under the upstream license. The Makefile and generated test snapshots are omitted. Run `sha256sum -c SHA256SUMS` in this directory to check the copy. Use the pinned URL above to check provenance independently.

PayoutDiff supplies its own [host adapter](../../examples/merkle/mod.rs), dispatchers, policies, evaluator and UI. The experiment compares two ways of scheduling claims against this example. It makes no claim about how any third party schedules payouts, uses this tool or endorses it.
