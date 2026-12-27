# Reproduce the Stellar payment export exercise

A release reviewer has a list of instructions and two test outputs. The [walkthrough](../../docs/exports.md) explains the release decision. The exercise below tests whether the files can pass unchanged from Stellar's exporter into PayoutDiff.

## Quick check with no database

From the PayoutDiff root, install with `npm ci` on Node 24. Then run `npm run sdp` with Python 3. The [reference calculation](audit.py) picks the unique 100-row disbursement in each fixture, uses Python decimal values to compare every row with the CLI and checks exit codes. The application matches by the requested IDs. The independent calculation only applies to this known fixture.

| Original test files | What must hold |
| --- | --- |
| [base](../../fixtures/sdp-exports/base.csv) and [change](../../fixtures/sdp-exports/change.csv) | 98 successes totaling 4,949 in each. Rows 50 and 51 newly open. Exit 1. |
| change and [repair](../../fixtures/sdp-exports/repair.csv) | 100 successes totaling 5,050. Exit 0. |
| base and [reordered](../../fixtures/sdp-exports/reordered.csv) | Exactly reversed records. No new gaps. Two still open. Exit 1. |
| change and [canceled](../../fixtures/sdp-exports/canceled.csv) | Both report 4,949 DEMO. Row 50 is pending in one test and canceled in the other. Row 51 failed in both. Exit 1. |
| base and [filtered](../../fixtures/sdp-exports/filtered.csv) | Success filter omitted rows 50 and 51. Exit 2 with no status report. |

Choose **Same total → Row CSV** in the dashboard. Run `npm run sdp -- --browser /path/to/status-diff.csv` to check all 100 browser rows. Or unzip the [standalone check](../../downloads/PayoutDiff-sdp.zip) and run `python3 audit.py --bundle check.mjs` from its folder. No npm install is needed for this path.

The [captured files](../../fixtures/sdp-exports) include two generated instruction lists and ten payment exports. The lists contain synthetic instructions. The test saves each payment CSV response body unchanged. The canceled example was captured separately with the same handler and instruction list. Verify the exact saved bytes with `(cd fixtures/sdp-exports && sha256sum -c SHA256SUMS)`. The checksum list only identifies these captures.

## Check five upstream input files

`npm run exports:source` optionally downloads five original instruction CSVs and the Go export test from the [pinned source](../../fixtures/exports/source.json). It checks their digests and parses the unedited CSVs in memory. Each has a single instruction and no paymentID. The test compares them against two pairs of one-row exports seeded with corresponding external receiver IDs, amounts and the upstream test wallet where specified. The integration pair covers four server test files. The sample pair covers the [developer example](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/dev/sample/sample-disbursement.csv) with amount `.1`. Both pairs have a synthetic SUCCESS to PENDING change. No contact data from these inputs is saved in the reports.

The same check verifies the header and three payment ID, status and amount combinations in the separate [small teaching example](../../fixtures/exports). Those files were authored locally. The 100-row exports come from the handler below.

## Recreate the response bodies

Tested with Go 1.26.12, PostgreSQL 17.12, Node 24 and Python 3 on Linux. The [upstream code](https://github.com/stellar/stellar-disbursement-platform-backend/tree/17660115b515ea2a33168afbb7bedd402bb25729) is Apache-2.0 licensed. Its Go test helper creates and drops databases on localhost with SSL disabled. **Use a disposable loopback-only test instance** and a dedicated role that can create test databases. The maintenance database should have the same name as the role. Set PGUSER, PGPASSWORD and PGPORT for this test instance in the shell. Avoid shared or production databases. No wallet or Stellar network access is required. Fetching source code and Go modules needs internet access.

From the PayoutDiff root, after `npm ci`, run the following in Bash.

```sh
set -eu
pd="$PWD"
work="$(mktemp -d)"
rev=17660115b515ea2a33168afbb7bedd402bb25729
curl -fsSL "https://codeload.github.com/stellar/stellar-disbursement-platform-backend/tar.gz/$rev" -o "$work/src.tar.gz"
mkdir "$work/sdp"
tar -xzf "$work/src.tar.gz" -C "$work/sdp" --strip-components=1
cd "$work/sdp"
echo '64df64afa897ea0a418765943859189d456095b13bf3deda00be662831c64b5a  internal/serve/httphandler/export_handler_test.go' | sha256sum -c -
go test -mod=readonly -count=1 -run '^Test_ExportHandler_ExportPayments$' -v ./internal/serve/httphandler
cp "$pd/examples/sdp/export_test.go" internal/serve/httphandler/payoutdiff_local_test.go
PAYOUTDIFF_LOCAL_EXPORT="$work/capture" go test -mod=readonly -count=1 -timeout=120s -run '^TestPayoutDiffLocalExport$' -v ./internal/serve/httphandler
cd "$pd"
npm run sdp -- "$work/capture"
```

The official handler test runs first. The additional [Go test](export_test.go) creates fixtures through SDP's models on migrated test databases. It uses the upstream test's role mock and Go's in-process HTTP recorder to call [ExportPayments](https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/serve/httphandler/export_handler.go#L87-L142). It never changes the production handler. Each complete large export includes a direct payment of 35 and an unrelated failed payment of 88. The 99-row filtered export includes the direct success. Fresh runs generate different database IDs, times and fixture wallets. Compare row outcomes across runs.

This is an export compatibility exercise with deliberately chosen payment states. It does not run an SDP payment worker, upload instruction files to a live service, establish a bug in SDP, measure organizational usage or demonstrate an endorsement.
