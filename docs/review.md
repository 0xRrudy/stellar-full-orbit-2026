# Release review · Hold the FIFO change

**B, C and D missed a four-call deadline by 90 DEMO in total.** After repair, every claimant had exactly the right balance. An end-of-run balance assertion would have passed.

A developer has changed the payout loop to stop at the first refused transfer. The [queue code](../src/lib.rs) has two build variants. The original keeps the blocked amount owed and advances. The FIFO variant deliberately recreates a regression. All people and assets in this review are fictional. Transactions are from our first Stellar Testnet recording.

## Follow the money

The issuer [withdrew A’s permission](https://horizon-testnet.stellar.org/transactions/5b32747295a5f7c2d373139e0ca0518ec47b89ba07f6dd091e427cd20d916710) to receive 10 DEMO. B, C and D can still receive 20, 30 and 40. The agreement requires those independent claims to settle within four successful processing calls.

| Policy | Call 1 | Call 2 | Call 3 | Call 4 | Still held | Decision |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| Defer A | [90](https://horizon-testnet.stellar.org/transactions/7d2bc20178a4e7462a4ba16c2b3ee03c21316e11b36b7d1edafa485492a662f1/effects?limit=200) | [90](https://horizon-testnet.stellar.org/transactions/315dc4a160a7d440d4af377eb79972abd5ddf45ff19fd3b15ddff068bf2f00d0/effects?limit=200) | [90](https://horizon-testnet.stellar.org/transactions/e9fc31bfc3196718a21e232fccb53e383b1150e666b9e29035177fe8cba62695/effects?limit=200) | [90](https://horizon-testnet.stellar.org/transactions/ddb51bd7dc190358ee96a0698cd1864c81746fbe984916268fb161a66c1c6afc/effects?limit=200) | 10 | Pass |
| Stop at A | [0](https://horizon-testnet.stellar.org/transactions/7faf3871bac6c99dafdc9e9ab76a14b374b492084e6f0130a660af481423451a/effects?limit=200) | [0](https://horizon-testnet.stellar.org/transactions/0df44b47e093d343386cf0aa8b0a2d0d8898158b9f3d023558d92022a15528e0/effects?limit=200) | [0](https://horizon-testnet.stellar.org/transactions/b0abe7e5166cb97b631ddeb517fe2fa039661144401c01d3fd192745ed8053f5/effects?limit=200) | [0](https://horizon-testnet.stellar.org/transactions/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22/effects?limit=200) | 100 | **Hold** |
| One per call | [0](https://horizon-testnet.stellar.org/transactions/74884272cb22f8b1ccc9bacfca90d3f654ba5fa25acb588b2458602c5c7e9fed/effects?limit=200) | [20](https://horizon-testnet.stellar.org/transactions/32e99f62d5a44e0fcbcab74de824c5dba10f4ea0bb5bc2ec3910a93b828d2298/effects?limit=200) | [50](https://horizon-testnet.stellar.org/transactions/3922313fedbeba546d46abfc43ed7aaab0e80fba7dc8ef1aa8028f8cf17f8be8/effects?limit=200) | [90](https://horizon-testnet.stellar.org/transactions/472630ccf59d705516af996daaf50dc1de4b5a66f4efa7771afc8e8658852b3f/effects?limit=200) | 10 | Pass |

The table gives cumulative DEMO. Each number opens the effects of that individual call on Testnet Horizon. For the smaller batch, the last call credits D with 40 and brings the total to 90. Count only the account credits when summing payments. The matching contract debits are the other side of those transfers.

- The [fourth FIFO transaction](https://horizon-testnet.stellar.org/transactions/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22) succeeded. Its effects list contains no payouts. This held for all four processing calls.
- The issuer [restored A’s authorization](https://horizon-testnet.stellar.org/transactions/4b1bcf6ff16253f6fad4cf7755fbeeaee18b63b2b71ffd8669514c3d23acace8). The [recovery call](https://horizon-testnet.stellar.org/transactions/bdbfb34b947680b882aeef58bb2c09a14e568bc6878246f6c933cd7e08062e9b/effects?limit=200) paid all 100, including C’s 30. A [repeat call](https://horizon-testnet.stellar.org/transactions/71924c697c52895a0df0de0a2f9f75f5a24dfaeea5b61ba290f76a6f9ab59b7a/effects?limit=200) paid zero extra.
- The smaller batch also started at zero. A first-call assertion would have flagged a change that meets the deadline. A separate atomic agreement permits the entire group to wait.

**Suggested change** · If the product permits independent settlement, retain A’s entitlement and reserve, continue with eligible claims, then retry A after authorization returns. Keep the cutoff fixed when testing the fix. Where strict order is required, define the intended policy before comparing builds.

## Repeat the network check

The local checks on 27 December 2026 UTC returned the following results. Each transfer comparison checked transaction envelopes, results and payout effects through Horizon. The live commands are read-only and depend on public history retention.

| Run after `npm ci` | UTC | Observed result |
| --- | --- | --- |
| `npm run verify:horizon` | 10:10:28 | MATCH · 52 transactions, 29 payout calls, 20 credits |
| `npm run verify:horizon -- evidence/repeat` | 10:11:09 | MATCH · 52 transactions, 29 payout calls, 20 credits |
| `npm run verify` | 10:17:40 | RECHECK · all 52 transactions from the first run were outside RPC ledgers 6,347,640–6,468,599 |

Horizon does not verify Soroban storage. [Earlier network checks](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/50965829735) cover the period when RPC history was available. For a repeatable check of both signed archives and saved effects, use `npm run verify:offline`. It checks local records and cannot establish current network inclusion.

## Reproduce the decision

With Node 24 in the repository root, run the following commands individually. The first two exit 0. The deliberate regression exits 1. The policy mismatch exits 2.

```sh
npm ci && npm run demo
npm run compare -- evidence baseline split
npm run compare -- evidence baseline fifo
npm run compare -- evidence baseline atomic
```

For a full offline replay of the two signed XDR archives and their saved Horizon checks, run `npm run verify:offline`. For the independent second recording alone, run `npm run demo -- evidence/repeat`. For external confirmation, use [the checks and their limits](../README.md#choose-a-verification-method). Across both recordings on December 21, 2026 UTC, our read-only RPC queries matched 104 transactions. A separate Horizon run matched the same envelopes and results and checked 58 sets of payout effects with 40 credits. These are dated observations. Network retention can change.

## Try to change the result

Open **60-second review → Try a fix** in the dashboard. This switches from the recorded queue to a browser scheduler. Four attempts now **include refusals**. Change the blocked recipient, change the immediate retries or [rerun a different CSV](experiment.md#second-row-experiment). Use `npm run prove` with the [build tools](../README.md#compare-two-local-builds) for the worst single refusal against the unchanged Stellar example on a local Soroban host.


## Apply the rule to a different distributor

Open **Open-source case** to [compare two callers on the same Stellar example](open-source.md). This time the budget counts three attempts. An extra retry delays the final claim by 100.03 DEMO. Switch to **Move on** and use the [standalone GitHub Action](action.md) to check the trace with the original policy.
