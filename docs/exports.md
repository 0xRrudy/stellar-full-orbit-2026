# Can we release this payout change?

A developer changes a payment worker. Before merging, the release engineer runs the same synthetic instructions against both builds and captures payment exports at the agreed checkpoint. The team needs to know **which previously successful instructions now need attention**.

[Open the offline dashboard](../downloads/PayoutDiff.zip) and choose **SDP exports**. The [direct view](https://0xrrudy.github.io/stellar-full-orbit-2026/#exports) also opens from **Compare 100 payouts** in the 60-second review. Or [download the standalone CLI](../downloads/PayoutDiff-sdp.zip) for Node 24. Neither path needs a wallet or an SDP login.

## What the reviewer sees

We ran the [Stellar Disbursement Platform (SDP) export handler](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/serve/httphandler/export_handler.go#L87-L142) locally on PostgreSQL. The [test harness](../examples/sdp) seeded synthetic statuses and mocked the user role. The browser and CLI accept the unedited CSV response bodies. No funds moved.

**Same total** matches 100 instructions inside each 102-row export. It excludes one direct transfer and one payment in another batch. The successful count, successful value and open value all stay the same.

| Check | Baseline | Candidate |
| --- | ---: | ---: |
| Reported successful | 98 of 100 | 98 of 100 |
| Successful amount | 4,949 DEMO | 4,949 DEMO |
| Outstanding amount | 101 DEMO | 101 DEMO |
| Pending instruction | 1 | **50** |
| Failed instruction | 100 | **51** |

The first view lists the four rows that changed. Rows 1 and 100 recovered in the new run. **Reconcile row 50** before considering a retry. SDP says a [pending payment may already have been submitted](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/data/payments_state_machine.go#L11-L28). **Inspect the failure on row 51** separately. Download **Row CSV** to reconcile all 100 or **Summary** to attach the review to a change.

| Try | Expected result | Release decision |
| --- | --- | --- |
| Same total | Two new gaps, 101 DEMO | REVIEW |
| Status only | Same two open rows. Row 50 differs between PENDING and CANCELED. Row 51 remains FAILED. | REVIEW |
| Order only | Zero new gaps. The same two original payments remain open. | REVIEW |
| Missing rows | A success-only export drops two requested payments. | RECHECK |
| After repair | All 100 report success, totaling 5,050 DEMO. | ALL REPORTED |
| No payment ID | One receiver with a 0.1 DEMO instruction now pending. | REVIEW |

**Open** means a row lacks a SUCCESS report. The comparison counts a new gap only when a baseline success is open in the candidate. A row that remains open gets **Status changed** if its two statuses differ and **Still open** if they match. In **Status only**, the 50 DEMO cancellation needs a settlement check even with zero new gaps.

These are separate tests. A difference between their snapshots gives no sequence of events for a single payment. A status snapshot cannot prove settlement, payment time, failure cause or safe retries. Use the [contract comparison](field-test.md) to test actual credits, reserves and repeat claims.

## Why this workflow exists

- [Stellar's payment ID change](https://github.com/stellar/stellar-disbursement-platform-backend/pull/131) records a request to connect payments to an organization's internal records.
- [Stellar’s payment cancellation fix](https://github.com/stellar/stellar-disbursement-platform-backend/pull/1245) describes an on-chain payment that SDP had marked canceled. It illustrates why the report asks for a settlement check before a resend. We seeded independent test statuses and did not recreate the underlying incident.
- [Payment exports](https://github.com/stellar/stellar-disbursement-platform-backend/pull/493) include a published example filtered to successes. [Receiver external IDs](https://github.com/stellar/stellar-disbursement-platform-backend/pull/748) provide a second way to match instructions.
- A spreadsheet lookup works for an occasional comparison. A team repeating the check on every merge can keep the same matching rules, detect missing rows and stop a job using one command. A team without stable IDs or comparable test checkpoints should use a different source of evidence.

The public changes establish a reconciliation need. The experiment demonstrates compatibility with a pinned version. It does not measure outside adoption, frequency of regressions or time saved.

## Try a team’s existing files

Use synthetic test data only. Capture **all statuses at the same checkpoint** in each isolated test. The reviewer must confirm that the two runs are comparable. A later export cannot reconstruct the state at an earlier cutoff.

1. In **Use my CSVs**, select the original instructions, baseline and candidate. The example files under **How to verify** can be downloaded and used unchanged.
2. With a `paymentID` column, every value must be unique and nonempty. One complete disbursement per file must match the roster by `ExternalPaymentID`, receiver external ID and amount. Unrelated rows are counted separately. Extra rows within the selected batch stop the check.
3. With no `paymentID` column, each `id` must be unique. Both exports must have exactly one batch, no direct payments and blank external payment IDs. Matching uses `Receiver.ExternalID`. Repeated receivers or partial identifiers require a new export with reliable keys.
4. Confirm the cutoff and check the displayed match method. Review open instructions first. If the report says RECHECK, resolve the input mismatch before using any totals.

Use the [20-column export](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/serve/httphandler/export_handler_test.go#L304-L310) or preserve the nine fields required in [the reader](../engine/exports.ts). Use UTF-8, 1–100 instructions (64 KiB) and 1–1,000 payments per export (512 KiB). Use simple identifiers up to 128 characters with letters, digits, dots, colons, underscores or hyphens. Amounts are positive with up to seven decimal places. Both exports must agree on asset code and issuer. The reader checks a requested wallet address when present. It cannot authenticate the issuer, prove wallet ownership or check memo routing.

Imports stay in the tab. Leave the view or clear files to discard the comparison. Reports omit IDs, contacts, wallets and timestamps. The dashboard and summary show the asset code, and the row CSV includes it in the final `asset_code` column. Row order and amounts can still be sensitive.

## Automate the check

After `npm ci`, run `npm run sdp` with Python 3 and Node 24. It cross-checks 400 CLI result rows with Python's CSV reader and decimal arithmetic, then requires the filtered export to stop. It returns zero when the test behaves as expected. [Recreate the exports or check the five upstream instruction files](../examples/sdp/README.md).

For a decision on your files, use this command with the [standalone starter](sdp-starter.md) or the equivalent source command below.

```sh
node check.mjs instructions.csv baseline.csv candidate.csv
npm run exports -- instructions.csv baseline.csv candidate.csv
```

A job returns 0 when all requested payments report success, 1 for any open instruction including pre-existing gaps, and 2 for incomplete or invalid input. The [credit-trace GitHub Action](action.md) is a separate test of balances and recovery. The CSV command can run as a normal Node step in an existing job.
