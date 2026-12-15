# Reviewing a queue change

## A practical workflow

1. Keep the policy in [engine/plan.ts](../engine/plan.ts) under review. Use the same trusted evaluator for both builds. A policy change needs its own review.
2. Build the two revisions you intend to compare. Record their hashes and source revisions. For this fixture, `bash scripts/build.sh` builds the default and FIFO variants.
3. From a trusted checkout run `npm run compare:testnet -- BASE.wasm CANDIDATE.wasm`. Supply only reviewed modules you control. Both builds are uploaded to public Testnet. The command creates new accounts and deploys fresh instances.
4. Review the Markdown output and keep both files in `.local/comparison` together. This directory is replaced by the next completed comparison. Run `npm run verify -- .local/comparison` while the RPC still has the transactions. Use `npm run compare -- .local/comparison baseline fifo` for offline replay.
5. Inspect the first late claim, its amount, and what changed at recovery. Require another review if a receipt is missing. The CLI makes no merge or deployment decisions for a production system.

The archive uses stable slot names. The baseline slot uses the first module. The `fifo` slot uses the second module even when you replace the example candidate. The split, atomic and healthy controls use the first module. The CLI accepts different outcomes. The browser walkthrough and `demo` command require the exact reference outcomes so their captions cannot silently describe a different experiment.

## Contract interface

The [reference fixture](../src/lib.rs) accepts the following Soroban values.

```rust
__constructor(asset: Address, owners: Vec<Address>, amounts: Vec<i128>, batch: u32, atomic: bool)
process() -> Receipt
```

The queue lives in instance storage under the symbol `queue`. Its fields are `asset`, `owners`, `amounts`, `paid`, `cursor`, `batch` and `atomic`. Bit i of the u32 paid mask closes the corresponding claim. A receipt returns the stored queue, reserve and four recipient balances. All amounts use seven-decimal integer units. The reviewer reconciles this state with actual SAC transfers and classic trustline writes.

For a different queue interface, adapt the constructor and call in [collect.ts](../engine/collect.ts) and the storage/return decoding in [evidence.ts](../engine/evidence.ts). Keep the event and ledger checks. The typed [Trace](../engine/review.ts) is the boundary between chain observations and policy evaluation. A custom adapter must establish each destination, asset, unique claim and its starting eligibility. Multiple claims sharing a destination need an explicit attribution scheme. This version rejects overlapping destinations.

## What the reviewer verifies

| Stage | Evidence and check |
| --- | --- |
| Inputs | SHA-256 of archive, Testnet passphrase in transaction hashes, source signatures, successful transaction result, ledger position, per-source sequence and unique hashes |
| Setup | Fresh recipients, DEMO issuer, starting trustline flags and limits, SAC ID, upload hash, constructor arguments and full funding |
| Each process call | Correct contract, method and arguments, stored WASM hash, owners and amounts, paid bits, SAC transfers, reserve and recipient balance changes |
| Deadline | Four distinct confirmed process calls per run. Each eligible independent claim must be paid in full. In the atomic control no partial group can settle |
| Recovery | Check the issuer’s reauthorization, then allow up to four more calls. Require full settlement and one retry that pays nothing |
| Comparison | Match logical claims A–D. Count newly late claims separately from existing delays and improvements. Incompatible policies or eligibility stop the comparison |

The verifier uses committed operation events, excluding fee events and diagnostic logs. A trustline or reserve with no write retains its previous amount. The contract’s own reads provide a cross-check. For every step, total net receipts plus reserve must equal 100 DEMO, and the reserve must match unsettled liabilities.

`verify` fetches each transaction again via [getTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction). It compares hashes, ledger positions, signed envelopes, results, return data, operation events and changes. RPC nodes may enumerate ledger keys in different orders or include different execution timing. We sort the changes within each operation and omit diagnostic events for this comparison. Original XDR stays intact. The checksums detect file changes only when the expected digest is trusted.

## Interpretation and limits

- **0 · Pass** means the candidate meets this policy for the observed experiment. Previous misses that improved remain visible.
- **1 · Hold** means the candidate violates at least one requirement. A confirmed violation takes precedence over separate evidence gaps in an assessed trace.
- **2 · Recheck** covers unavailable or malformed evidence, incompatible policies, unsupported formats, setup failures and ambiguous results. If an archive cannot be decoded, comparison stops before a verdict.
- The reference queue catches individual token refusals. A failed simulation, failed submission or RPC outage cannot consume the four-call budget. An atomic refusal after some transfers aborts the transaction. Local Rust tests cover this rollback. The Testnet atomic scenario places A first.
- The measured deadline is a count of calls. This fixture has no clock-based SLA, permissioned withdrawal interface, partial installments or fee accounting. It assumes isolated accounts and no other activity. It checks the published trace without scanning all intervening ledgers for third-party actions.
- The format targets Testnet protocol 30, transaction metadata v4 and SDK 17.5.0. A network upgrade or archive expiry may require fresh collection or an adapter update. Both builds and the issued asset are test fixtures.

## Reproduction record

| Item | Value |
| --- | --- |
| First collector revision | `9508b3ba621b57f49b10dcf0e25819719df518ca` |
| Repeat collector revision | `46ed3d9069c7695a49345b3e2b02b3403ae39e9e` |
| Baseline SHA-256 | `ed959c7ba87f077234c27d13e0da6650bf574e3617878c36712911f1290bff2b` |
| FIFO SHA-256 | `c14f3a989a039b9453815375972e3d71595b9379051a74b2fdbe754bae051fb2` |
| Dependencies | [Cargo.lock](../Cargo.lock) and [package-lock.json](../package-lock.json) |
| First run | `bash scripts/build.sh` then `npx --no-install tsx engine/collect.ts` |
| Repeat | `npm run compare:testnet -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm` |

The revision in each archive identifies the checkout at collection. Compare the actual WASM digest for a build supplied from another checkout. A Git revision alone cannot establish which artifact was uploaded.
