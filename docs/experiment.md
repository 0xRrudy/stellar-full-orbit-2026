# When does a retry make someone else late?

A local rewards operator has one attempt per recipient before a cutoff. Claim A is temporarily ineligible. The operator can retry it immediately or keep it owed and try the next recipient. PayoutDiff tests the effect on other people, then checks that the original claim can still settle.

## A one-minute experiment

In **Try a policy**, choose **Reset**. A, B, C and D are owed 10, 20, 30 and 40 DEMO. Keep row 1 blocked. The first payment attempt counts toward the cutoff, including a refusal.

| Extra retries | Attempts allowed | Attempts in order | Eligible paid on time | Still late | Held at cutoff |
| --- | ---: | --- | ---: | --- | ---: |
| Always | 4 | A A A A | 0 of 3 | B, C, D · 90 | 100 |
| 1 | 4 | A A B C | 2 of 3 | D · 40 | 50 |
| 0 | 4 | A B C D | 3 of 3 | None | 10 |
| 1 | 5 | A A B C D | 3 of 3 | None | 10 |

To keep the original deadline, choose **0**. The last row changes the deadline. Use it to explore a different service commitment. All four rows keep A’s entitlement. The simulator holds eligibility fixed until the cutoff. A refusal uses the selected number of extra consecutive retries, then the claim goes to the back of the queue. The scheduler stops early when all claims have settled.

Choose **Download plan**. In a checkout with [the build prerequisites](../README.md#compare-two-local-builds), use the local path to the downloaded file.

```sh
npm run experiment -- --plan plan.json
```

Open the reported folder’s `run-4.json` using **Try a policy → Open CSV, plan or run**. The dashboard checks order, paid flags and reserve against its simulation. It checks that both runs report the same root, full settlement and a rejected duplicate. Measurements belong to the imported run and disappear when an input changes. A file can be edited. Rerun the experiment to independently reproduce the contract behavior.

## Which code runs where?

- The browser runs [the scheduler](../policy/router.rs) compiled to WebAssembly. The test inputs determine acceptance. No Stellar node, contract execution, signing or upload is involved. Rebuild the embedded module with `npm run router` and rerun `npm test`. The tests compare the schedule to both recorded dispatchers across all 16 four-person eligibility combinations.
- The [local host](../examples/merkle/scale.rs) uses the same Rust scheduler. Its next decision comes from an actual call to [Stellar’s unmodified distribution example](../third_party/stellar/README.md). Each policy gets a fresh funded distribution. Each leaf binds a distinct address to its index and amount. The runner generates a proof for each leaf. Odd Merkle levels reuse the last node when hashing. No additional claim is funded.
- The host uses the Stellar Asset Contract in a test environment. Setup and issuer changes use mocked authorization. Payout calls use no user authorization. The runner checks contract results, transfer events, balances and reserves. After the cutoff it restores eligibility, submits unresolved claims, repeats row 1 and checks the stored claims, final balances and empty reserve.
- The [archived Testnet queue](../README.md#check-the-testnet-evidence) is a different contract. Its deadline counts successful processing calls. **Review 9 scenarios** assesses the same pair of locally recorded queue builds in both directions. Returning to the earlier skip build clears six holds. The dashboard shows this comparison when the recorded hashes match the Testnet builds. The diagnosis is a rule-based suggestion based on observable outcomes. Review the code before attributing a cause.

## Local CLI

```sh
# One cutoff, one distribution. A is blocked. Expect HOLD and exit 1.
npm run payroll -- fixtures/payroll.csv --blocked 1 --attempts 4 --retries 1

# Same cutoff, move on immediately. Expect PASS and exit 0.
npm run experiment -- fixtures/payroll.csv --blocked 1 --attempts 4 --retries 0

# Try two refusals in one ten-recipient distribution.
npm run experiment -- --size 10 --blocked 1,3 --attempts 12 --retries 1

# Rebuild the three scale comparisons.
npm run benchmark
```

Specify one CSV, a sample size or a standalone plan. A CSV needs an `amount` column with positive decimal strings of at most seven fractional digits. Use synthetic values. The [CSV rules](payroll.md#csv-and-privacy-boundaries) apply, with 1–1,000 rows in one distribution in experiment mode. CSV and CLI plans are limited to 64 KiB. The browser accepts result JSON up to 256 KiB. Files expose amounts, order and policy settings. Avoid private payment data.

| Flag | Range | Default |
| --- | --- | --- |
| `--size` | 1–1,000 | 4 |
| `--blocked` | Unique one-based row numbers separated by commas or `none` | 1 |
| `--attempts` | 1–4,000 | Number of recipients |
| `--retries` | 0–8 or `always` | 0 |

The proposed policy passes when all eligible recipients are paid by the cutoff and settlement checks succeed. A missed deadline returns 1. Invalid inputs, failed checks and an entirely blocked distribution return 2. No eligible recipients means the experiment cannot establish on-time payment. The separate matrix command `npm run payroll -- file.csv` without flags evaluates all 16 combinations per four-row group.

## Scale and costs

The [recordings](../fixtures/bench) use one DEMO per person, only the first row blocked, and as many attempts as recipients. Each cell compares always retrying with moving on immediately.

| Recipients | Eligible paid on time | SDK instructions to cutoff | SDK instructions through recovery and duplicate check |
| ---: | ---: | ---: | ---: |
| 10 | 0 → 9 | 5,675,360 → 6,735,088 | 12,923,209 → 7,818,364 |
| 100 | 0 → 99 | 61,448,900 → 100,507,888 | 163,179,086 → 102,363,401 |
| 1,000 | 0 → 999 | 663,512,000 → 3,627,442,479 | 4,298,922,435 → 3,636,177,208 |

Paying more claims before the cutoff used more computation during that window. It left less work after repair. These are sums of SDK estimates for separate contract invocations. Host durations include local verification and exclude initial setup. They vary by machine. The experiment establishes neither a public-network throughput rate nor the feasibility of a single 1,000-recipient transaction. A deployment would also have to check instance storage, ledger access and transaction resource limits.

The **Testnet processing costs** table uses [archived XDR](../engine/evidence.ts). Charged fees come from the transaction result. The resource component is included in that charge. Envelope instruction limits describe budgets. The table excludes setup and issuer transactions.

| First archive | FIFO fee in XLM | Skip fee in XLM | Eligible paid by skip vs FIFO |
| --- | ---: | ---: | --- |
| First four processing calls | 0.0042024 | 0.0047832 | 3 vs 0 |
| All processing calls through retry | 0.0069360 | 0.0069369 | 3 vs 3 |

The original deadline still matters even after everyone receives the full amount. Fees in this particular run depend on Testnet conditions.

## Check the workflow offline

Use the [browser checks](integration.md#optional-browser-test) to exercise imports, navigation, recovery and downloads without contacting a public service. With a large file, the latest selection wins. Switching pages cancels a pending read. Save browser imports as UTF-8. A leading byte order mark is accepted. Invalid bytes stop the import and leave your last inputs in place. When pasting into **Blocked rows**, separate row numbers with commas, tabs or line breaks. A banner identifies the failed import. Use **Reset** to restore the default four claims.

For an independent review, open [the exercise](pilot.html) beside `dist/PayoutDiff.html`. The four tasks cover the release decision, a control, a dispatcher change and a new retry plan. The participant can download their answers and timing. The page has no upload step. Obtain consent before collecting feedback or quoting anyone. Automated checks provide no evidence of independent adoption.

## Second-row experiment

Use [second-row.csv](../fixtures/second-row.csv). A, B, C and D are owed 12.50, 5, 21.25 and 61.25 DEMO. Only B is blocked. When importing a CSV, set **Blocked rows** to 2 after opening the file. Use four attempts. As a shortcut, **Try decimal amounts** starts this experiment with one extra retry.

| Policy | Attempts | Eligible amount late | Delay avoided | Held, including B | Exit |
| --- | --- | ---: | ---: | ---: | ---: |
| Always retry | A B B B | 82.50 | 0 | 87.50 | 1 |
| One extra retry | A B B C | 61.25 | 21.25 | 66.25 | 1 |
| Move on | A B C D | 0 | 82.50 | 5 | 0 |

Run each command separately with the [local build prerequisites](../README.md#compare-two-local-builds). The first two holds intentionally return 1. The final run must pass with no eligible amounts late, and B must still be able to settle.

```sh
npm run experiment -- fixtures/second-row.csv --blocked 2 --attempts 4 --retries always
npm run experiment -- fixtures/second-row.csv --blocked 2 --attempts 4 --retries 1
npm run experiment -- fixtures/second-row.csv --blocked 2 --attempts 4 --retries 0
```

Import each generated `run-4.json` in **Try a policy** to compare the recorded host calls with the browser scheduler. The amounts are fictional. The host uses mocked setup and issuer authorization.
