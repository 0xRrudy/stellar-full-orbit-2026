# Reviewing a queue change

For a test that already records one destination per attempt, use the [GitHub Action](action.md) with a separate policy and trace. The build comparison below directly exercises compatible WASM contracts.

## Start with the local review

The release owner defines a policy before comparing revisions. Suppose a payroll queue must settle every eligible claim within three processing calls, while the second recipient is temporarily unauthorized. Put this array in `payroll.json`.

```json
[
  {
    "name": "Payroll with B blocked",
    "policy": "independent",
    "batch": 2,
    "deadline": 3,
    "blocked": ["B"],
    "amounts": ["10", "20", "30", "40"]
  }
]
```

Run `npm ci`, then `npm run lab` once to build the examples. Run the following from the baseline checkout.

```sh
npm run gate -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm payroll.json
```

The first call pays A. The baseline reaches C and D on the next call. The candidate stalls at B. The Markdown review identifies C and D and the 70 DEMO still owed to them. It excludes B’s 20 DEMO from the delay amount. The command saves both files in a new `.local/review-*/` directory even when the verdict is HOLD.

![Per-claim, per-call inspection and the batch and deadline scenarios](build-lab.png)

The [policy parser](../engine/scenarios.ts) accepts 1–24 uniquely named rows in a JSON array. Specify exactly four positive decimal strings with up to seven fractional digits and a total that fits an issued asset’s signed 64-bit units. Choose a batch of 1–4, a deadline of 1–8 calls and a subset of A–D. Atomic groups require batch 4. For the eligibility map, provide all 16 distinct subsets with identical remaining policy fields. A normal table is used for partial or mixed coverage.

For each build and policy the [host](../examples/runner.rs) creates new accounts, a revocable Stellar Asset Contract and a funded instance. It observes committed transfer events, balances, the reserve and the stored paid mask. Only setup and issuer operations use mocked authorization. It restores all blocked recipients after the window, allows up to four recovery calls and then retries once. An invocation that aborts stops the local run with RECHECK. In particular an atomic refusal after earlier transfers rolls back the invocation. See [the rollback test](../src/test.rs).

The baseline uses the queue interface below. The local `grants` candidate adapter supports the [second fixture](../fixtures/rewards/src/lib.rs) with constructor `(Vec<(Address, i128)>, Address)` and `distribute() -> u32`. It checks the returned mask against the stored `sent` value. This adapter requires independent claims and full scans. To add a new interface, implement its deployment, call and state checks in the host, extend the adapter selection and define supported policies. Preserve the independent event and balance checks.

Local files contain module hashes, input policies and observed movements in the `payoutdiff.host.v1` format. The report accepts files up to 2 MB and recalculates the verdict from those inputs. A file can be edited. To establish that it describes the intended modules, build the reviewed revisions yourself, check their SHA-256 hashes and rerun the host. The local environment does not model fees, network congestion, finality or public signing.

## Pull request checks

Run `bash scripts/review-pr.sh ../candidate` from the baseline checkout after installing dependencies. Use clean checkouts with reviewed build scripts. The default `review_queue` package is built with each tree’s own Cargo lockfile. The check uses [the baseline policies](../fixtures/policies.json), executable and evaluator. Changing policy alongside the candidate cannot silently change those inputs in the standard workflow. As with any CI build, review changes to workflows and build scripts themselves.

The wrapper sets both Cargo build and target directories to the local `target/` in each checkout. Two copies of the same package can otherwise reuse an artifact when a caller sets a shared output path. Keep those directories separate. Compare the two printed WASM hashes when a source change should affect the compiled contract. Identical builds are valid for documentation-only changes.

The GitHub workflow expects the baseline branch to already contain the runner. On pull requests it checks out both SHAs with read-only permissions and writes the verdict to the job summary. A first import into an empty repository needs to establish the baseline before this check can run. CI runs without wallet keys. Branch protection and any merge decision remain with the repository owner.

### Test the check before using it on a pull request

After `npm run lab`, run these commands separately against the [same nine policies](../fixtures/policies.json). The intentionally blocking variant stops at a refusal. The other keeps that claim outstanding and continues. Record the printed build hashes with each result.

```sh
# No code change. Expect PASS and exit 0.
npm run gate -- .local/skip/review_queue.wasm .local/skip/review_queue.wasm

# Introduce blocking. Expect HOLD and exit 1.
npm run gate -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm

# Restore independent progress. Expect PASS and exit 0.
npm run gate -- .local/fifo/review_queue.wasm .local/skip/review_queue.wasm
```

In the second comparison, six of nine scenarios have a new delay. For **Blocked middle**, C and D miss a combined 70 DEMO. The three controls are the atomic batch, all recipients eligible and the last recipient blocked. None acquires a new delay. In the third comparison the affected claims show up as improved. A change that hides transfer evidence should trigger a recheck. In the dashboard, choose **Evidence → Simulate gap** to see why.

A team can start by running one representative policy locally and comparing the claim table with its existing tests. Review the expected exclusions and cutoff with the release owner before using the result to block merges. A contract with a different interface needs a reviewed adapter. Keep the [limits of this experiment](#interpretation-and-limits) in the review.

## Optional Testnet review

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

The signed Testnet archives retain the local revision IDs recorded at collection time. The public branch uses the maintainer’s GitHub handle and no-reply address for the 38 local commits. Updating the author, committer and parent identifiers changed the commit IDs. Each corresponding commit preserves the source tree, message and timestamps. Both archives and their checksums are unchanged.

| Run | Recorded revision | Public revision | Shared Git tree |
| --- | --- | --- | --- |
| First | `9508b3ba621b57f49b10dcf0e25819719df518ca` | `cebd872ddd2d6419b0494cdd0acb8f30020fb8c7` | `ef912b017424c2b9093ca18d3a112bcb2e0ed604` |
| Repeat | `46ed3d9069c7695a49345b3e2b02b3403ae39e9e` | `3f9db0a9f0ed432b226780318435b2ee36943748` | `7ac6d3637f0b2d6a0cc48c42ea655526312a4d3c` |

Check a public revision with `git rev-parse 'PUBLIC_REVISION^{tree}'`, substituting the commit ID from the table. Compare the resulting tree ID with the last column.

| Item | Value |
| --- | --- |
| Baseline SHA-256 | `ed959c7ba87f077234c27d13e0da6650bf574e3617878c36712911f1290bff2b` |
| FIFO SHA-256 | `c14f3a989a039b9453815375972e3d71595b9379051a74b2fdbe754bae051fb2` |
| Dependencies | [Cargo.lock](../Cargo.lock) and [package-lock.json](../package-lock.json) |
| First run | `bash scripts/build.sh` then `npx --no-install tsx engine/collect.ts` |
| Repeat | `npm run compare:testnet -- .local/skip/review_queue.wasm .local/fifo/review_queue.wasm` |

The revision in each archive identifies the checkout at collection. Compare the actual WASM digest for a build supplied from another checkout. A Git revision alone cannot establish which artifact was uploaded.

## Browser tests

**When a file fails to open** · In Preflight, Try a policy and Build lab, the last valid input stays in the tab. Its results and downloads pause while a replacement is being read or has failed. Choose **Use previous inputs** to resume, or open the corrected file. **Cancel read** stops a pending import. Switching pages cancels it too. Reloading the document clears your local work.

**When a recording is unavailable** · Use **Retry report** at startup or **Retry examples** in Build lab after a temporary failure. Retrying the examples leaves an imported recording selected. Even when examples are unavailable you can review a local recording. Closing an offline replay or leaving the evidence page stops outstanding reads.

The `browser` job runs `python3 test/browser_smoke.py --package` against the HTML in `downloads/PayoutDiff.zip` on every push and pull request. It also runs `python3 test/demo_smoke.py` on the static player, including a cold jump to the 45 DEMO case, the four other chapters and both caption tracks. It uses Chrome on Ubuntu 24.04 and [the pinned test dependencies](../test/requirements-browser.txt) for Linux x86-64 with CPython 3.12. The job needs no wallet, Stellar keys, build directory or web server.

After `npm run portable`, use `python3 test/demo_smoke.py --built` with a Chrome build that supports H.264 and AAC. This also exercises the links between the player, the local comparison, the fix and the saved Testnet receipts under a project subpath. All requests are served from the build directory.

The chapter test covers HTTP 206 and servers that return the full video with HTTP 200. If the browser cannot seek to a selected chapter, the player loads the 13 MB file into memory for that jump. The dashboard never loads the video itself.

The standalone review tests check focus after a successful submission, a retry that pays one extra base unit and cases where a zero change in late payments still blocks release. The exported `SHA256SUMS` file should keep its name alongside `archive.json`. In the download directory, run `sha256sum -c SHA256SUMS` to check the pair.

To test your own build, run `npm run portable`. In a Python environment with Playwright 1.62.0 and a compatible browser installed, run any of the following from the project root. Chromium is the default. Set `CHROMIUM_PATH`, `FIREFOX_PATH` or `WEBKIT_PATH` to use an existing Playwright-compatible executable.

```sh
python3 test/browser_smoke.py
PAYOUTDIFF_BROWSER=firefox python3 test/browser_smoke.py
PAYOUTDIFF_BROWSER=webkit python3 test/browser_smoke.py
```

The suite exercises six viewport sizes, claim inspection, the eligibility map and exported data. It verifies keyboard focus, mobile transaction links and the display of long decimal amounts. File tests include a UTF-8 byte order mark, invalid bytes and a filename in Korean. It checks overlapping file reads, clearing and retaining drafts, a 100-row snapshot, 1,000 claims with 4,000 attempts, damaged report data, unavailable WebAssembly and missing examples. The checks also replace a trace during a pending read, filter for the final newly late recipient and change a single byte of transaction metadata. A damaged archive must stop the live check before the first Horizon request. The exercise uses synthetic answers. Network emulation or blocked HTTP routes keep the review local. A mocked Horizon outage checks that the archived receipts remain available. A WebKit run on Linux does not establish compatibility with a physical iPhone.
