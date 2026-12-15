# Check a payout batch before release

A reviewer has four attempts to distribute 100 DEMO. A wallet can stop accepting a Stellar asset between assembling the payout list and processing it. A trustline check can tell the operator which rows are ready now. The release engineer also needs to know what happens to everyone else when one more row fails.

## Reproduce the example offline

With Node 24, install dependencies using `npm ci`. Run `npm run preflight`. The sample checks the signed enrollment transaction and reads its committed trustline writes from the [archive](../evidence/archive.json). Row A lacks authorization. The full batch stays on hold even if every other payment can proceed. The sample command exits 0 when it reproduces this finding.

Run `npm run dev`, open **Preflight** and select **All ready**. These are different accounts from the healthy Testnet control. Under **Always retry**, the tool tests an additional refusal at each possible position independently.

| Hypothetical refusal | Attempt order | Other people still waiting | DEMO late |
| --- | --- | --- | ---: |
| A | A A A A | B, C, D | 90 |
| B | A B B B | C, D | 70 |
| C | A B C C | D | 40 |
| D | A B C D | None | 0 |

Select **Block A**. Try **One retry**, then **Move on**. The amount late falls from 90 to 40 to 0 with the same four attempts. A stays owed 10. The **Host record** appears for settings matching the two locally measured schedules. Download it and open it in **Try a policy** to inspect the host measurements.

## Rebuild the contract experiment

After installing the [local build tools](../README.md#compare-two-local-builds), run the following.

```sh
npm run prove
```

The command reads the all-ready enrollment, tests the original pattern and one additional refusal per ready row, then chooses the case with the highest delayed eligible amount. Ties favor the original pattern and then CSV order. The tool calculates the largest supported retry allowance that still meets the same cutoff, runs both schedules against [Stellar’s unmodified Merkle example](../third_party/stellar/README.md) and checks payout events, balances, recovery and rejection of a duplicate claim. The printed folder contains the selected plan and a paired run. Compare the [reference recording](../fixtures/bench/proof.json). Durations vary.

The local host uses new identities and DEMO. It models blocked rows with authorization refusals. The two schedules use identical funding, Merkle root and WASM. This isolates the caller's retry order. The Testnet queue contract has a different interface and can process more than one claim per successful call.

### How the limit is chosen

Let L be the one-based index of the last eligible recipient, F the number of refusals before that row, R the number of extra retries per refusal and T the attempt limit. With fixed eligibility and independent claims, the last eligible row settles at attempt **L + F × R**. If T is smaller than L, no supported retry policy can meet it in this order. When F is positive the highest feasible finite setting is the smaller of 8 and floor((T − L) / F). Otherwise continuous retry is also safe for the eligible deadline. No eligible rows means the deadline cannot be tested.

The [implementation](../engine/preflight.ts) checks the chosen limit against the Rust scheduler in WebAssembly. [Tests](../test/preflight.test.ts) cover every four-row authorization pattern across eight budgets. Each trial starts from the same list. Adding the delays across trials would count some claims more than once.

## Read current Testnet state

The next commands make a **read-only** request to the public Stellar Testnet RPC. Use only synthetic accounts. The first uses the original FIFO accounts. They were repaired after the original deadline. The second checks a deliberately extreme amount and a destination with no trustline for this issuer.

```sh
npm run preflight -- --live-testnet
npm run preflight -- --live-testnet --csv fixtures/testnet-mixed.csv --asset DEMO:GCMOTPXGK3MZ53OEENWVME2HGVXAUJY2YAIE4TV7LM3AIEDHS7QR4SEB
```

The mixed example is expected to return **HOLD** with exit 1 while those account conditions persist. A completely ready list returns 0. No eligible rows, network failure or invalid input returns **RECHECK** with exit 2. Returned trustline data describes one ledger, so refresh the check before use. A Testnet reset can remove these lines.

Read `review.md` in the printed folder and open its `preflight.json` under **Preflight → Open preflight JSON**. For a repeatable comparison, use the snapshots below without network access.

| Public example | What was read at ledger 6,262,842 | Offline input |
| --- | --- | --- |
| [Repaired addresses](../fixtures/testnet.csv) | All four had authorized trustlines with sufficient room | [repaired.json](../fixtures/preflight/repaired.json) |
| [Mixed file](../fixtures/testnet-mixed.csv) | Insufficient capacity, missing trustline, ready | [limits.json](../fixtures/preflight/limits.json) |

```sh
npm run prove -- fixtures/preflight/limits.json
```

This run keeps the observed two blocked rows. The third row's 2 DEMO is late under continuous retry and on time when the dispatcher advances. Only the local DEMO model moves funds. The large first amount is a boundary test, unrelated to real payroll sizes.

## Input, privacy and limitations

- Supply one issued asset as `CODE:ISSUER` and a CSV with `walletAddress,amount`. Use 1–100 distinct non-issuer G accounts and a file up to 64 KiB. No muxed addresses, contract recipients, memos, native XLM or mainnet. Extra recognized contact fields are discarded. The model assumes one independent claim per person.
- The [lookup](../engine/trustlines.ts) verifies the Testnet passphrase and calls [getLedgerEntries](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries) once for all trustline keys. It matches keys to values, handles omitted entries, and requires authorization to receive. Available capacity equals the limit minus current balance and buying liabilities, in integer units. A missing line means no usable line was returned for this asset. It gives no reason for its absence.
- Public wallet and asset identifiers leave the machine only for the explicit live lookup. Amounts and contact fields stay local. Reports retain amounts, ordering, eligibility, ledger and the asset contract ID. Keep reports private. CLI arguments may appear in shell or CI logs.
- A downloaded snapshot is an editable summary. The dashboard checks its structure. Only a fresh lookup can check current state. The operator still needs to check source funds, fees, permissions, payment routing, settlement and later ledger changes. No mode of `preflight` or `prove` signs a transaction.
- The scenarios hold eligibility constant within a window. A transient refusal that clears during an immediate retry could produce different results. This is a bounded schedule test for independent payouts. It does not establish safety for every future sequence or authorize a partial atomic group.
