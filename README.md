# PayoutDiff

**Who would wait longer if we shipped this Soroban payout change?**

Four successful transactions. Zero payouts. A release reviewer checking transaction status or total funds alone could approve a change that makes three eligible recipients wait. PayoutDiff checks each claim against a declared processing deadline, then checks recovery and retries separately.

Built for engineers reviewing Stellar withdrawal queues, payroll and grant disbursements. The included Testnet experiment uses fictional recipients and an isolated issued asset called DEMO.

## How to run

Use **Node.js 24** with npm in the repository root. No wallet, API key, environment variables or Rust installation are needed for the recorded demo.

```sh
npm ci
npm run demo
```

The demo replays 52 archived Testnet transactions, checks the five expected outcomes and prints a release review. **The demo succeeds when the FIFO change is correctly put on hold.** It performs no network calls after installation.

For the interactive report, run `npm run dev` and follow the printed local URL. Or run `npm run portable` and open `dist/PayoutDiff.html` offline. Select claim C, open **View recovery**, then compare **Smaller batch** and **Atomic policy**. The Evidence tab lists every transaction and lets you simulate a missing transfer event without editing the archive.

![PayoutDiff comparing a funded queue with an intentionally blocking FIFO build](docs/review.png)

## What changed

A contract owes A, B, C and D 10, 20, 30 and 40 DEMO. The issuer temporarily deauthorizes A’s trustline. Independent claims must pay B, C and D within four confirmed processing calls. The contract must keep A’s entitlement and enough funds to pay it. After the deadline the issuer restores authorization and we check recovery and one repeat call.

| Testnet run | Cumulative DEMO at calls 1 → 4 | Held at deadline | Finding |
| --- | --- | ---: | --- |
| Baseline, skip blocked recipients | 90 → 90 → 90 → 90 | 10 | Three eligible claims paid |
| FIFO, stop at the first refusal | 0 → 0 → 0 → 0 | 100 | **Hold. B, C and D newly late by 90 DEMO** |
| One item per call | 0 → 20 → 50 → 90 | 10 | Pass on the last allowed call |
| Atomic group | 0 → 0 → 0 → 0 | 100 | Pass under its separate all-or-none rule |
| All trustlines authorized | 100 → 100 → 100 → 100 | 0 | Healthy control |

Every run finished with 100 DEMO paid and zero extra on retry. The 90 DEMO represents delayed payments. The experiment observed no loss. Waiting can be correct under an atomic policy, so the tool refuses comparisons across policies or different starting eligibility.

## Check the Testnet evidence

The [first archive](evidence/archive.json) covers ledgers 6259785–6259798 on December 15, 2026 UTC. The [repeat](evidence/repeat/archive.json) uses a new issuer, contracts and accounts. Each contains 52 signed transaction envelopes with results and metadata, including 20 payout events. Both runs produced the same claim outcomes.

| Inspect | Stellar Testnet |
| --- | --- |
| Baseline contract | [CDWCZHIFACKKNOIQ66IYOJQTT6ZE5FDZH7322M23OE2C26EE42YHJLTP](https://stellar.expert/explorer/testnet/contract/CDWCZHIFACKKNOIQ66IYOJQTT6ZE5FDZH7322M23OE2C26EE42YHJLTP) |
| FIFO contract | [CAZO7QN3N4GWK534GBKOFJBG4QUTOD4SQBFG2BHCIQFFR6ZQGEMLAQYW](https://stellar.expert/explorer/testnet/contract/CAZO7QN3N4GWK534GBKOFJBG4QUTOD4SQBFG2BHCIQFFR6ZQGEMLAQYW) |
| First call | [Baseline paid 90](https://stellar.expert/explorer/testnet/tx/7d2bc20178a4e7462a4ba16c2b3ee03c21316e11b36b7d1edafa485492a662f1) · [FIFO paid zero](https://stellar.expert/explorer/testnet/tx/7faf3871bac6c99dafdc9e9ab76a14b374b492084e6f0130a660af481423451a) |
| Fourth call | [FIFO still held 100](https://stellar.expert/explorer/testnet/tx/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22) · [Smaller batch paid D](https://stellar.expert/explorer/testnet/tx/472630ccf59d705516af996daaf50dc1de4b5a66f4efa7771afc8e8658852b3f) |
| Recovery | [Issuer restored A](https://stellar.expert/explorer/testnet/tx/4b1bcf6ff16253f6fad4cf7755fbeeaee18b63b2b71ffd8669514c3d23acace8) · [FIFO paid 100](https://stellar.expert/explorer/testnet/tx/bdbfb34b947680b882aeef58bb2c09a14e568bc6878246f6c933cd7e08062e9b) · [Retry paid zero](https://stellar.expert/explorer/testnet/tx/71924c697c52895a0df0de0a2f9f75f5a24dfaeea5b61ba290f76a6f9ab59b7a) |

`npm run verify` queries the public Testnet RPC. `npm run verify -- evidence/repeat` checks the second archive. RPC history expires and Testnet resets can remove records. An unavailable transaction yields **RECHECK**. The archived demo remains usable. Offline checks establish consistency and source signatures. Only the live lookup corroborates inclusion independently.

## Use the release check

```sh
npm run compare -- evidence baseline split      # 0 · pass
npm run compare -- evidence baseline fifo       # 1 · hold
npm run compare -- evidence baseline atomic     # 2 · incomparable
npm run compare -- evidence baseline fifo evidence/repeat
```

The last command compares across independent runs by logical claim ID. A hold is a review recommendation. The tool never merges a change. CI runs the two Rust variants, offline checks, exit-code assertions and report build. It does not submit transactions on pull requests.

## Run a fresh experiment

Use Bash, Node 24, Rust stable with the `wasm32v1-none` target and [Stellar CLI](https://developers.stellar.org/docs/tools/cli). Tested with rustc 1.100.1 and Stellar CLI 30.0.1. After `npm ci`, run the following.

```sh
rustup target add wasm32v1-none
npm run demo:testnet
npm run verify -- .local/latest
```

This builds two WASMs, requests test XLM from Friendbot, creates a DEMO issuer, deploys the asset and five queue instances, runs the checks and saves the new archive under `.local/latest`. It uses ephemeral keys held in memory. No mainnet endpoint or existing account is accepted. If your network requires a proxy, Node 24 supports `NODE_USE_ENV_PROXY=1` with the standard proxy variables.

To compare two trusted, compatible WASM builds directly, run the following after building. The example intentionally exits 1. Results go to `.local/comparison`.

```sh
npm run compare:testnet -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm
```

Read [the integration and verification guide](docs/integration.md) for the required ABI, evidence checks and limitations. `npm test`, `cargo test --locked` and `cargo test --locked --features fifo` run the local suites.

## Scope and prior work

This is a controlled review fixture. It assumes four unique destinations, one issued asset, full funding and no outside transfers. The FIFO build intentionally reproduces a queue regression. Anyone can trigger processing, and the caller cannot redirect a payment. The example measures call counts. It makes no estimate of elapsed time or production risk. The evidence-gap interaction is simulated and explicitly labelled. The five archived scenarios used real Stellar Testnet transactions.

An earlier AI-assisted practice project informed the architecture and scenario selection. PayoutDiff was implemented in this repository with Codex assistance. The deadline model, claim-level comparison, recovery checks, XDR replay, report and both recorded runs were built here. No source files, compiled contracts or transaction records were imported from the practice repository. The comparison uses two build variants of the same Rust source.

[MIT license](LICENSE)
