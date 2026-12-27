# PayoutDiff

**Which payment will be late if you merge this change?**

[**Try the 60-second review**](https://0xrrudy.github.io/stellar-full-orbit-2026/#review) · [**Watch the 89-second demo**](https://0xrrudy.github.io/stellar-full-orbit-2026/demo/) · [One-page brief](public/demo/PayoutDiff.pdf) · [Testnet receipts](#check-the-testnet-evidence)

PayoutDiff helps developers who maintain Stellar payroll, grants and rewards decide whether to merge a change. Compare who received funds by a fixed cutoff, check reserves for blocked claims and confirm that a retry pays zero extra.

**Both payroll tests report 98 successes out of 100. Did the same people get paid?** [Compare two payment exports](https://0xrrudy.github.io/stellar-full-orbit-2026/#exports) from the Stellar Disbursement Platform (SDP). Each reports 4,949 DEMO in successes. Rows 1 and 100 now succeed, masking 101 DEMO in new gaps on rows 50 and 51. We ran [Stellar’s exporter locally](examples/sdp/README.md) with synthetic states. The files show status at a chosen checkpoint. [Try the offline CLI](downloads/PayoutDiff-sdp.zip) or [check the matching rules](docs/exports.md).

| See it in action | What to check |
| --- | --- |
| [Stellar Testnet](https://0xrrudy.github.io/stellar-full-orbit-2026/#review) | Four calls succeeded. Nobody got paid. A smaller batch paid all three eligible recipients 90 DEMO by the same deadline. |
| [Compare 70 schedules](https://0xrrudy.github.io/stellar-full-orbit-2026/#schedules) | Two local runs each paid four people 220 DEMO in total. **Nobody was on time in both runs.** Select **Try the fix** to pay all eight eligible people. |
| [Pull request #1](https://github.com/0xRrudy/stellar-full-orbit-2026/pull/1) | In a separate self-test, a queue change passed the ordinary PR test job but left D short by 40 DEMO in two scenarios. [HOLD](fixtures/pr/hold.md) → [PASS in all nine](fixtures/pr/pass.md). |

[Reproduce the PR and choose a release policy](docs/field-test.md) · [Failed check](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/51408301096/job/158845438251) · [Repaired check](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/51408907977/job/158847541062)

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail). [Scope and prior work](#scope-and-prior-work) · [GitHub Action](docs/action.md) · [CI results](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/workflows/review.yml)

[Security review and remaining limits](docs/security.md) covers imported files, the optional network check and locked dependencies.

## How to run

**In a browser** · [Open the review](https://0xrrudy.github.io/stellar-full-orbit-2026/#review) without a wallet or sign-in. For offline use, unzip [PayoutDiff.zip](downloads/PayoutDiff.zip) and open `PayoutDiff.html`. Choose **60-second review** for Testnet or **Compare traces → Try the fix** for the local experiment. Only external links and optional live Horizon checks need a connection in the standalone copy.

**Video** · The [chapter player](https://0xrrudy.github.io/stellar-full-orbit-2026/demo/) includes English narration, English and Korean captions and an English transcript. Jump to **0:51** to see the two 45 DEMO runs. The video loads separately from the review.

**From source** · Use Node.js 24 and npm in the repository root. No environment variables, keys or Rust tools are required for the recorded demo.

```sh
npm ci && npm run demo
```

The command succeeds when the expected regression is detected. It verifies 52 archived Testnet transactions, checks five queue outcomes, replays 44 local pairs and compares three distribution sizes. Use `npm run dev` for the dashboard or `npm run portable` to rebuild the standalone copy.

**Verify both Testnet runs** · After installation, `npm run verify:offline` checks 104 signed transactions. On 27 December 2026 UTC, [Horizon matched both archives](docs/review.md#repeat-the-network-check), including 40 credits. The first run had already aged out of the separate RPC history window. That optional storage check returns RECHECK when history is unavailable.

**In a pull request** · The [starter project](https://github.com/0xRrudy/stellar-full-orbit-2026/raw/refs/heads/main/downloads/PayoutDiff-action.zip) includes a balance recorder, policy, example workflow and Node 24 Action. [Compare two WASM builds](#compare-two-local-builds) to test a compatible contract directly.

**With existing SDP test files** · Open **SDP exports** in the [offline dashboard](downloads/PayoutDiff.zip). With Python 3 and Node 24 installed, `npm run sdp` after `npm ci` independently checks 400 result rows and a filtered export. Try **Status only** to see why one row needs a different check even though the same payments remain open. No settlement or timing is inferred.

## Same total, different recipient

**[Nine distinct amounts](https://0xrrudy.github.io/stellar-full-orbit-2026/#schedules)** · At attempt six, the next recipient changes. By attempt nine the original order has paid rows 2, 5, 6 and 9. The proposed order has paid rows 3, 4, 7 and 8. Both hold 230 DEMO and eventually settle all 450. Both miss the cutoff. Moving on after the first refusal pays 440 on time and keeps 10 reserved for row 1.

![The two sets of four on-time recipients share no rows despite equal totals](docs/schedules.png)

Run `npm run schedules` after `npm ci` for an offline replay, CSV and two job summaries. [How the 70 sets were selected](docs/open-source.md#nine-distinct-amounts) explains the scope and [how to regenerate the transfers](#compare-two-local-builds). The local Soroban host uses synthetic recipients and mocked setup and issuer authorization.

### Three rows from the video

A rewards team changes the order in which it submits claims. One recipient is temporarily blocked. **Both runs pay 45 DEMO by the cutoff, hold 55, and eventually settle all 100.** A totals check misses the change. PayoutDiff traces it to attempt three.

| Within three attempts | Paid | Who is late? | Release |
| --- | ---: | --- | --- |
| [Baseline](fixtures/equal/base.json) · 1 → 1 → 2 | 45 | Row 3 | HOLD |
| [Changed order](fixtures/equal/change.json) · 1 → 1 → 3 | 45 | Row 2, newly short by 45 | [HOLD report](fixtures/equal/change.md) |
| [Move on after refusal](fixtures/equal/fix.json) · 1 → 2 → 3 | 90 | No eligible recipients late | [PASS report](fixtures/equal/fix.md) |

[Three local Soroban runs](docs/open-source.md#same-total-different-recipient) use the same unchanged Stellar Merkle contract, root, synthetic payees and attempt budget. The issuer restores row 1 after the cutoff. The repair keeps 10 DEMO available for that claim. Setup and issuer authorizations are mocked in the local host. The Testnet queue below has its own four-call deadline.

Run each command separately from this repository with Node 24. No package installation or network access is needed for this comparison.

```sh
node action/index.mjs fixtures/equal/policy.json fixtures/equal/change.json --baseline fixtures/equal/base.json
# HOLD · row 2 newly late, row 3 no longer late · intentional exit 1
node action/index.mjs fixtures/equal/policy.json fixtures/equal/fix.json --baseline fixtures/equal/base.json
# PASS · both eligible claims on time · exit 0
```

![Identical amounts conceal a change in who got paid on the third attempt](docs/compare.png)

## Try the release decision in one minute

Follow the [release review](docs/review.md) in **60-second review**.

1. **Compare payouts** · In the recorded Testnet queue, choose **Call 1**, **4 · cutoff**, then **Repair**. Both FIFO and the smaller batch start at zero. Only the smaller batch pays B, C and D by call four. Both end at 100 DEMO. The release decision stays **HOLD**.
2. **Try a fix** · This separate browser simulation starts with four ready recipients. Block A and switch between **Always retry**, **One retry** and **Move on**. The amount late falls from **90 → 40 → 0 DEMO**. All three policies have four attempts, including refusals. A stays owed 10. Block B to see a different delay.
3. **Verify** · Replay the 52 saved receipts or select **Check 11 calls** for a read-only Horizon comparison. Open **Same total, different recipient** to reproduce the separate three-attempt case. See [Testnet evidence](#check-the-testnet-evidence) for the scope of each check.

![The cutoff shows 90 paid in the baseline and smaller batch while FIFO pays zero](docs/guide.png)

## What one extra retry costs

Select **Open-source case** or open `#case` on the dashboard. A public [Stellar Disbursement Platform test](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/internal/data/disbursement_instructions_test.go#L43-L95) supplies the three amounts. We run our own dispatchers against [Stellar’s unmodified Merkle distribution contract](third_party/stellar/README.md) on a local Soroban host. Row 1 is temporarily unable to receive 100.01 DEMO. The clock counts three attempts here, including refusals.

| Trace | Order | Eligible DEMO late | Release |
| --- | --- | ---: | --- |
| Continuous retry | 1 → 1 → 1 | 200.05 | HOLD |
| One extra retry | 1 → 1 → 2 | 100.03 | HOLD |
| Move on immediately | 1 → 2 → 3 | 0 | PASS |

All three paths settle 300.06 after repair and pay zero on repeat. These are local experiments with synthetic recipients. They make no claims about the behavior of SDP itself.

![One retry delays row 3 on the same unmodified Stellar example](docs/case.png)

- [Reproduce ten local trials and the 71-run schedule experiment](docs/open-source.md) with `npm run case` after installing the [build prerequisites](#compare-two-local-builds). The host checks transfer events, reserve, claim state and recovery.
- [Use the GitHub Action](docs/action.md) with a reviewer-owned policy and credit trace from your test. [A consumer workflow](examples/consumer.yml) keeps the policy on the PR base. The standalone action reads observations and never executes a candidate contract.
- In **Compare traces → Use my traces**, open `policy.json`, `base.json` and `change.json` from [fixtures/equal](fixtures/equal). Select **Compare locally** to see row 2 miss the cutoff. Replace only the candidate with `fix.json` and compare again for PASS. You can paste synthetic traces, filter tables over ten rows by **Newly late**, and download the Markdown summary or a CSV of all claims.

### Why a release reviewer would check this

[Agama's published fix](https://github.com/agamafinance/agama-soroban/pull/10) describes a withdrawal queue stalled by an undeliverable payment. A [follow-up testing note](https://github.com/agamafinance/agama-soroban/pull/25) explains why a permissive mock token could miss that path. [Stellar’s cancellation fix](https://github.com/stellar/stellar-disbursement-platform-backend/pull/1245) documents a payment that appeared canceled even though it settled. Our [CSV exercise](docs/exports.md) uses unedited responses from the local SDP export handler. We have no evidence of adoption by either project.

PayoutDiff connects that question to a release decision. It shows exactly which **other** claims would miss the same cutoff, checks that a smaller batch can still pass and tests repayment of the original obligation. Use this rule only when the claims can settle independently.

### Inspect the inputs and rerun the fix

Open **Preflight → All ready** to see the recorded Testnet trustlines. Three of four possible single refusals would delay someone else under continuous retry. With the [build prerequisites](#compare-two-local-builds), `npm run prove` selects the worst case and compares continuous retry with moving on against Stellar’s unchanged Merkle distribution example on a local host.

![A hypothetical refusal leaves three eligible claims late](docs/preflight.png)

| Question | Command after installation | Evidence |
| --- | --- | --- |
| Who could receive the asset before the first call? | `npm run preflight` | Offline Testnet enrollment XDR |
| Who can receive it now? | `npm run preflight -- --live-testnet` | Explicit read-only Testnet lookup |
| What if one more transfer fails? | `npm run prove` | Local WASM, same amounts and cutoff |
| Does the change affect an actual queue build? | `npm run lab` | Separate local Soroban contract builds |

The [preflight guide](docs/preflight.md) covers CSV input, the retry calculation, test accounts, privacy and limits. Read-only checks use public Testnet accounts. Retry trials use simulated eligibility in the browser. Contract replays run separately in the local Soroban host. We have no independent customer usage data.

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

![The archived Testnet queue release decision](docs/review.png)

## Test a fix

**Queue regression → Review 9 scenarios** shows what changes when the reviewer switches back to the recorded skip build. Six holds clear and all nine local scenarios pass. Compare the charged processing fees for the first four calls with the total through recovery and retry. The cheaper first four FIFO calls paid nobody.

**Try a policy** runs a Rust scheduler in browser WebAssembly. Block A, set **Extra retries** to 1 and keep four attempts. D misses 40 DEMO. Set retries to 0 and all three eligible claims meet the same deadline. Download the plan and run it against the actual upstream contract in a local Soroban host. [Follow the walkthrough](docs/experiment.md) for CSV inputs, retry settings, verification and limits. An optional [offline review exercise](docs/pilot.html) tests four decisions.

**Try a different file** · Load [second-row.csv](fixtures/second-row.csv) with **Try a policy**, set **Blocked rows** to 2, keep four attempts and set one extra retry. The import takes amounts only and initially blocks row 1. The **Try decimal amounts** shortcut loads the second-row case directly. The change avoids 21.25 DEMO of delay. D still waits for 61.25, and B’s 5 remains reserved. [Reproduce all three policies](docs/experiment.md#second-row-experiment).

![One retry with B blocked leaves D waiting for 61.25 DEMO](docs/policy.png)

With the build prerequisites below, `npm run experiment -- --plan plan.json` checks a downloaded plan. Run `npm run benchmark` to compare local Soroban distributions of 10, 100 and 1,000 synthetic recipients. With the first row blocked and a budget of 1,000 attempts, continuous retry paid **0 of 999** eligible recipients by the cutoff. Moving on paid **999 of 999**. Both runs settled after repair. Each attempt is a separate local claim call. These figures measure the scheduling policy and give no estimate of mainnet throughput.

## What if the contract stays the same?

Open **Build lab → Stellar example**. Click **Clear all**, then block B. Both schedulers pay A, then B’s claim is refused. On attempt three one scheduler moves to C, while the other retries B. The change delays 70 DEMO. Inspect **Recovery** and **Duplicate check** for the final balances and the rejected repeat claim.

![Two retry policies call the same Stellar Merkle distribution example. Only B is blocked.](docs/merkle.png)

We compiled [Stellar’s Merkle distribution example](third_party/stellar/README.md) unchanged. Our local schedulers run against that one WASM. The four-attempt budget includes refusals. The Testnet queue uses a separate four-successful-call policy. The [payroll walkthrough](docs/payroll.md) compares this workflow with transaction simulation, contract tests, a block explorer and the Stellar Disbursement Platform (SDP).

## Try a different blocked recipient

Open **Build lab → All 16**. Clear the selection and block B. Both versions pay A. The baseline skips B and pays C and D. FIFO stops at B, leaving 70 DEMO newly late. Select D alone and the delay disappears because everyone ahead of D can still be paid. Select **R1** to inspect balances after repair. The deadline column stays fixed.

![The 16 eligibility combinations, with only B blocked and two late claims](docs/eligibility.png)

In **All 16**, each tile replays two queue WASMs run in separate local Soroban hosts. All 16 authorization combinations share a four-call deadline, independent claims, a four-item batch and the same amounts. In this fixture FIFO delays at least one eligible claim in 11 combinations. These counts measure test coverage. They cannot estimate how frequently real users will be affected.

| Local recording | What varies | Result |
| --- | --- | --- |
| [Queue builds](fixtures/policies.json) | Batches, deadlines, atomic policy, exact decimal amounts | 6 holds, 3 passes |
| [All 16](fixtures/eligibility.json) | Every subset of blocked recipients | 11 holds, 5 passes |
| [Stellar example](fixtures/merkle.json) | Dispatch order on one unmodified Merkle distribution contract | 11 holds, 5 passes |
| [Grant rounds](fixtures/grants.json) | Separate grant contract with its own interface and storage | 3 passes |

The sets overlap. Each row starts fresh, so adding the delayed amounts would double-count claims. The grant contract is a second example built for this project. The local runner uses a Stellar Asset Contract in the SDK test environment. It mocks authorization during setup and repair and clears user authorization for payout calls. The [tests](test/matrix.test.ts) match the five recorded Testnet cases to local events, balances, reserves and paid flags at every call.

## Compare two local builds

With Node 24, Bash, Rust stable and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) available, run the following after `npm ci`. The tested toolchain was rustc 1.100.1 with Stellar CLI 30.0.1. The CLI and Cargo may download dependencies on first use.

```sh
rustup target add wasm32v1-none
npm run lab
```

This builds three contracts and runs 28 paired tests. It checks fresh observations against the local recordings. It prints the directory containing the new JSON files and Markdown summaries. Open a JSON file using **Build lab → Open local JSON**. The file is processed in the browser. To try your own amounts or deadline, download **Policies**, edit the JSON and pass its path as the third argument to `gate`.

```sh
# Compare two compatible builds. The intentionally blocking candidate exits 1.
npm run gate -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm fixtures/policies.json

# Use the second contract interface. The sample exits 0.
npm run gate -- .local/skip/review_queue.wasm .local/grants/grant_round.wasm fixtures/grants.json grants

# From a baseline checkout, compare the default build in another source tree.
bash scripts/review-pr.sh ../candidate
```

For a payroll release, put the agreed batch size, deadline and blocked roles in the base branch. Inspect any newly late employees or existing violations in the review. Rebuild after the fix and look for a pass with the previously delayed claims marked `improved`. The [PR workflow](.github/workflows/review.yml) builds the base and head revisions separately and uses the base evaluator and policies. It writes a job summary without sending Stellar transactions. See the [integration guide](docs/integration.md) for setup, assumptions and adapter boundaries.

## Try a payroll CSV locally

Use the same build prerequisites. The unmodified upstream contract builds from its own lockfile. The two demonstrations check the same 16 pairs, once with a JSON policy and once through the CSV importer.

```sh
npm run merkle
npm run payroll
```

Edit a copy of [the fictional payroll CSV](fixtures/payroll.csv) and run `npm run payroll -- path/to/instructions.csv`. The comparison uses the amount column only. Each group of four rows gets 16 independent authorization scenarios. Up to six groups fit in one file. Expect exit 1 for the intentionally blocking retry policy. Open the printed directory’s `summary.md` and import `group-1.json` into Build lab.

Read [the data handling and scope notes](docs/payroll.md#csv-and-privacy-boundaries) before using a file. This importer reads a subset of SDP CSV fields locally. It has no connection to an SDP account or payment service.

## Check the Testnet evidence

The [first archive](evidence/archive.json) covers ledgers 6259785–6259798 on December 15, 2026 UTC. The [repeat](evidence/repeat/archive.json) uses a new issuer, contracts and accounts. Each contains 52 signed transaction envelopes with results and metadata, including 20 payout events. Both runs produced the same claim outcomes.

| Inspect | Stellar Testnet |
| --- | --- |
| Baseline contract | [CDWCZHIFACKKNOIQ66IYOJQTT6ZE5FDZH7322M23OE2C26EE42YHJLTP](https://stellar.expert/explorer/testnet/contract/CDWCZHIFACKKNOIQ66IYOJQTT6ZE5FDZH7322M23OE2C26EE42YHJLTP) |
| FIFO contract | [CAZO7QN3N4GWK534GBKOFJBG4QUTOD4SQBFG2BHCIQFFR6ZQGEMLAQYW](https://stellar.expert/explorer/testnet/contract/CAZO7QN3N4GWK534GBKOFJBG4QUTOD4SQBFG2BHCIQFFR6ZQGEMLAQYW) |
| First call | [Baseline paid 90](https://stellar.expert/explorer/testnet/tx/7d2bc20178a4e7462a4ba16c2b3ee03c21316e11b36b7d1edafa485492a662f1) · [FIFO paid zero](https://stellar.expert/explorer/testnet/tx/7faf3871bac6c99dafdc9e9ab76a14b374b492084e6f0130a660af481423451a) |
| Fourth call | [FIFO still held 100](https://stellar.expert/explorer/testnet/tx/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22) · [Smaller batch paid D](https://stellar.expert/explorer/testnet/tx/472630ccf59d705516af996daaf50dc1de4b5a66f4efa7771afc8e8658852b3f) |
| Recovery | [Issuer restored A](https://stellar.expert/explorer/testnet/tx/4b1bcf6ff16253f6fad4cf7755fbeeaee18b63b2b71ffd8669514c3d23acace8) · [FIFO paid 100](https://stellar.expert/explorer/testnet/tx/bdbfb34b947680b882aeef58bb2c09a14e568bc6878246f6c933cd7e08062e9b) · [Retry paid zero](https://stellar.expert/explorer/testnet/tx/71924c697c52895a0df0de0a2f9f75f5a24dfaeea5b61ba290f76a6f9ab59b7a) |

**[Dated Testnet checks on GitHub](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/workflows/testnet.yml)** · Open a run to see the two archive hashes and separate results from RPC and Horizon. Each successful job records what the endpoint returned at that time. The [read-only workflow](.github/workflows/testnet.yml) runs on changes to the archives or the workflow on `main`, or on manual request. It never submits a transaction. An expired history can prevent a later match.

### Choose a verification method

Start with `npm run verify:offline`. If a live RPC call returns RECHECK because its history has expired, try Horizon for envelopes, results and payout effects. Horizon cannot confirm contract storage. On Node 24 behind a trusted HTTPS proxy, use `NODE_USE_ENV_PROXY=1 NODE_USE_SYSTEM_CA=1 npm run verify:horizon` if the default client cannot connect.

| Command after installation | What a successful check covers |
| --- | --- |
| `npm run demo` | Offline checksum, source signatures and consistency of archived events, balances, storage and claims. Independent inclusion requires a live lookup. |
| `npm run verify:offline` | Both signed XDR archives plus the [saved Horizon fields](evidence/horizon.json) for 104 distinct transactions, 58 payout calls and 40 credits. Rechecks checksums, XDR and every saved receipt and payout effect. |
| `npm run verify` | [Testnet RPC](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) inclusion, envelope, result and ledger metadata. Excludes node-local diagnostic events. History is typically about seven days. |
| `npm run verify:horizon` | [Horizon](https://developers.stellar.org/docs/data/apis/horizon/api-reference/retrieve-a-transaction) transaction identity, ledger, timestamp, success, envelope and result for 52 transactions. Also checks [effects](https://developers.stellar.org/docs/data/apis/horizon/api-reference/retrieve-a-transactions-effects) for 29 calls, matching each credit and contract debit. Soroban storage is outside this check. |

Append `-- evidence/repeat` to `demo`, `verify` or `verify:horizon` for the second archive. `verify:offline` checks both together. Both live commands are read-only. Missing or conflicting evidence gives **RECHECK** and exit 2. An unavailable RPC check stays incomplete even if Horizon matches. Testnet resets and retention policies can make either source unavailable.

**After a Testnet reset** · Run `npm run verify:offline` after installation, or select **Replay 52 saved receipts** in the browser. The website retrieves the saved files from its own host. The offline ZIP includes them. The app checks each file’s size and SHA-256 against the build before comparing the saved Horizon fields with the report and archive. This assumes a trusted dashboard and cannot establish current chain inclusion. [An earlier RPC and Horizon run](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/50965829735) records the checks while history was available. Use `npm run capture:horizon` for a new read-only comparison of both archives while available. Results go into a new `.local` folder. The committed copies stay intact.

The browser’s optional live check selects the first baseline call, all six FIFO calls, and four smaller-batch calls. It requests public hashes from Testnet Horizon and compares them with the bundled report and recordings. Uploaded CSV, schedules and local results stay on the device. The full CLI checks decode and validate the archive first.

## Compare archived Testnet cases

```sh
npm run compare -- evidence baseline split      # 0 · pass
npm run compare -- evidence baseline fifo       # 1 · hold
npm run compare -- evidence baseline atomic     # 2 · incomparable
npm run compare -- evidence baseline fifo evidence/repeat
```

The last command compares across independent runs by logical claim ID. A hold is a review recommendation. The tool never merges a change. CI runs the two Rust variants, offline checks, exit-code assertions and report build. [Chrome tests](docs/integration.md#browser-tests) exercise the downloaded dashboard at six viewport sizes. CI does not submit transactions on pull requests.

## Optional public Testnet experiment

Use the local build prerequisites above. These commands publish contracts and transactions to Stellar Testnet.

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

## Rebuild the downloads

After `npm ci`, run `npm run portable` and `python3 scripts/package-demo.py` with Python 3.10 or later. Use `python3 scripts/package-demo.py --check` to compare every packaged file to the current build and exercise the extracted Action in a clean folder. The downloads include licenses. The packaging script also writes `dist/LICENSES.txt` for static hosting.

The [workflow](.github/workflows/review.yml) can publish the tested `dist` directory on GitHub Pages when a maintainer selects **Settings → Pages → Source → GitHub Actions**. Run **Payout review** on `main` after enabling it. Pull requests never deploy. The standalone dashboard also works with Pages disabled.

Vite serves [the player](public/demo/) under `/demo/` and copies it to `dist/demo/`. The video uses recorded PayoutDiff screens, synthetic English narration and an original soundtrack. The standalone dashboard ZIP excludes these media files.

## Scope and prior work

The Testnet fixture and the fixed comparison suites assume four unique destinations, one issued asset, full funding and no outside transfers. The FIFO build intentionally reproduces a queue regression. Anyone can trigger processing, and the caller cannot redirect a payment. The configurable Merkle experiment supports 1–1,000 recipients. Deadlines count calls or attempts. Local timings do not predict network latency or production risk. The evidence-gap interaction is simulated and explicitly labelled. The five archived scenarios used real Stellar Testnet transactions.

An earlier AI-assisted practice project informed the architecture and scenario selection. PayoutDiff was implemented in this repository with Codex assistance. The deadline model, claim-level comparison, recovery checks, XDR replay, trustline checks, automatic refusal trials, report and both recorded runs were built here. No source files, compiled contracts or transaction records were imported from the practice repository. The queue comparison uses two build variants of the same Rust source. The local grant example uses a separate implementation.

PayoutDiff code is [MIT licensed](LICENSE). The [vendored Stellar example](third_party/stellar/README.md) retains its [Apache 2.0 license](third_party/stellar/LICENSE).
