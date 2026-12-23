# PayoutDiff in a consumer project

Run these commands individually from this extracted folder with Node 24. No npm install, secrets, wallet or network are needed. All payees and amounts are fictional.

```sh
node examples/record-example.mjs observed
node .github/actions/payoutdiff/action/index.mjs tests/payout-policy.json observed/change.json --baseline observed/base.json
# HOLD · attempt 3 moves to row 3 and leaves row 2 short by 45 · exit 1
node .github/actions/payoutdiff/action/index.mjs tests/payout-policy.json observed/fix.json --baseline observed/base.json
# PASS · row 2 and row 3 paid on time, 10 reserved for row 1 · exit 0
```

The recorder creates a new directory. Keep it for both comparisons. Choose another name to run it again. The example uses hand-written balance snapshots for the same three cases verified separately on a local Soroban host. See [the contract experiment](https://github.com/0xRrudy/stellar-full-orbit-2026/blob/main/docs/open-source.md#same-total-different-recipient).

## Compare in a browser

Open the [offline dashboard](https://github.com/0xRrudy/stellar-full-orbit-2026/raw/refs/heads/main/downloads/PayoutDiff.zip) after extracting it. Choose **Compare traces → Use my traces**. Use **Open JSON** to select `tests/payout-policy.json`, `cases/base.json` and `cases/change.json` from this starter. Click **Compare locally** to see HOLD. Replace the candidate with `cases/fix.json` and compare again for PASS. All three files stay in the tab. You can repeat the exercise using the traces in `observed`.

## A trial pull request

See [the project's own PR with a failed check and a repair](https://github.com/0xRrudy/stellar-full-orbit-2026/blob/main/docs/field-test.md). That exercise builds two queue contracts. This smaller starter compares recorded payment data with no Rust toolchain.

1. Review the included `.github` directory. It holds the vendored Action and a read-only workflow. Keep both that directory and `tests` on the trusted base branch. Merge with existing files carefully.
2. The base `tests/credits.json` represents the passing run. In a trial change, replace this one file with `observed/change.json`. Expect a failed job and row 2 newly late. Restore `observed/fix.json` to see the check clear. The included `cases` directory also has all three traces from the host.
3. Check the job summary. `decision` is `pass`, `hold` or `recheck`. Only PASS succeeds. The first command above compares two failing orders, while the workflow starts from a passing base. In both cases row 2 misses the deadline in the candidate.

## Connect a real test

Import `recordPair` from `examples/record-credits.mjs`. Supply observations from two isolated, fully funded runs. Snapshot all balances after each attempt, after recovery, and again after retrying a paid claim. Use integer strings in base units. Preserve the same ordered synthetic keys and canonical asset with issuer. The adapter checks changes in recipient and reserve balances. It strips the identifiers before producing the traces.

Your harness must verify funding, eligibility, event counts, the actual attempted destination, and the build behind each trace. Balance differences cannot reveal movements that cancel between snapshots. A committed trace is useful for a demo. For release enforcement regenerate both traces in a trusted test and protect the workflow and policy on the base branch. Public summaries include amounts and row numbers.

[Source and integration guide](https://github.com/0xRrudy/stellar-full-orbit-2026/blob/main/docs/action.md) · License in `.github/actions/payoutdiff/LICENSE`.
