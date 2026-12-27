# Check a Stellar Disbursement Platform release

Use this folder with Node.js 24. No npm install, wallet, server, keys or connection to SDP is required. All examples are synthetic. The test supplied the statuses to a local copy of Stellar's payment export handler.

## Decide what to check

Run the following commands from the extracted folder. A nonzero result is expected in the first command.

```sh
cd fixtures/sdp-exports
node ../../check.mjs instructions.csv base.csv change.csv
node ../../check.mjs instructions.csv change.csv repair.csv
```

1. **REVIEW** (exit 1) means at least one candidate instruction is outside SUCCESS. Both runs report 98 of 100 successful and 4,949 DEMO. Row 50 is PENDING and row 51 FAILED. Reconcile the pending transfer and inspect the failure before considering a retry.
2. **ALL REPORTED** (exit 0) means the second file reports every matched instruction successful. The repair example reaches 5,050 DEMO.
3. Replace the candidate with `reordered.csv` against `base.csv`. The two existing gaps still require review, with zero new ones. Use `filtered.csv` to get **RECHECK** (exit 2). This file omits two expected payments.
4. Compare `change.csv` with `canceled.csv`. The same two instructions lack a success report. Row 50 differs between runs (PENDING and CANCELED). Row 51 remains FAILED. Check settlement before considering a resend.

For a separate check from the extracted folder, run `python3 audit.py --bundle check.mjs`. It calculates expected rows directly from the files with Python's standard library, then compares the CLI output. A second small example runs with `node check.mjs` and returns zero if it detects the expected problem and repair.

## Use this in a release job

Copy `check.mjs`, `LICENSE` and `licenses/` into a directory such as `tools/payoutdiff/`. After both test runs generate their complete files, add this step to a job with Node 24 available.

```yaml
- name: Compare payout status at the release checkpoint
  run: |
    node tools/payoutdiff/check.mjs test/instructions.csv test/baseline.csv test/candidate.csv
```

Use the same instructions, asset, issuer and cutoff in both isolated runs. Only use synthetic files. The report includes amounts and row numbers. Keep it in a restricted job if those are sensitive. Verify the test inputs and workflow independently before using the result for a release.

The dashboard and Markdown summary identify newly open amounts, newly successful amounts and differences between open statuses. **Open** means any status other than SUCCESS, including a cancellation. Each comparison uses two separate tests. No sequence of real payment events is implied. The row CSV has six columns, ending in `asset_code`. The issuer is checked across the input files and omitted from the report.

- A list with `id,paymentID,amount` uses stable unique payment IDs. Include one complete disbursement for the list. Other batches and direct rows can be present.
- A list with `id,amount` needs a unique external receiver ID per instruction, exactly one disbursement in each export, no direct payments and blank external payment IDs. See `sample-instructions.csv`, `sample-base.csv` and `sample-change.csv`.
- Use 1–100 instructions (64 KiB) and at most 1,000 payments per export (512 KiB). Provide the original 20-column CSV including all statuses. Requested wallet addresses must match. Memo routing is unsupported.
- This comparison only observes the reported states at a chosen checkpoint. It cannot verify settlement, the original time, delivery to the correct wallet when none was specified, or the safety of a retry. No transfer is submitted.

[Source and reproduction](https://github.com/0xRrudy/stellar-full-orbit-2026/tree/main/examples/sdp) · [Upstream export handler](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/serve/httphandler/export_handler.go#L87-L142)
