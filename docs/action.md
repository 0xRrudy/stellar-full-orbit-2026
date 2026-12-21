# Review a payout change in a pull request

A rewards team has three claim attempts before its cutoff. One account cannot receive the asset. Does one extra retry delay someone else? Use a policy owned by the reviewer and a separate file of actual credits from the candidate's test. No contract deployment or user data is needed.

## Run the exact Action entry locally

From the repository root with Node.js 24, run these separately. No npm install is needed.

```sh
node action/index.mjs fixtures/sdp/policy.json fixtures/sdp/retry.json
# HOLD · row 3 is short by 100.03 · exit 1
node action/index.mjs fixtures/sdp/policy.json fixtures/sdp/move.json
# PASS · the blocked 100.01 remains reserved · exit 0
```

[The experiment](open-source.md) shows how both traces were collected. Compare [the failing trace](../fixtures/sdp/retry.json) with [the fix](../fixtures/sdp/move.json). Run `npm run case` to reproduce the underlying Soroban calls with the local build tools. A reviewer can change the policy to fit another payout test.

## Install in a consumer repository

1. Put [action.yml](../action.yml), [action/index.mjs](../action/index.mjs) and the [license](../LICENSE) under `.github/actions/payoutdiff/`, preserving the nested `action/` directory. Review the generated JS or rebuild from the pinned lockfile with `npm ci && npm run action:build`.
2. Put the [policy](../fixtures/sdp/policy.json) in `tests/payout-policy.json`. Start with the [passing trace](../fixtures/sdp/move.json) as `tests/credits.json`. Use synthetic data. Commit these and the [example workflow](../examples/consumer.yml) as `.github/workflows/payout.yml` to the base before trying a PR.
3. In a trial PR, replace just `tests/credits.json` with the one-retry trace. Expect a failed check, a Markdown job summary and row 3 flagged. Restore the passing file and the check should clear. The workflow only reads candidate data. No dependencies, Stellar credentials, comment permissions or package registry access are needed by the check.

After publication, a consumer can replace the local `uses` line with `0xRrudy/stellar-full-orbit-2026@FULL_REVIEWED_COMMIT_SHA`. Substitute an accessible, reviewed 40-character commit hash. In either setup, protect changes to the workflow, action, test harness and policy in review. This workflow uses the base branch's policy even if the PR edits its copy.

## Connect an existing test

Instrument a **fully funded, independent, single-asset** test with unique destinations and one full claim per attempt. Keep the row order stable. See the [Rust recorder](../examples/merkle/scale.rs) for a complete event-driven adapter. Record one output per scenario.

| File | What to export |
| --- | --- |
| `payoutdiff.policy.v1` | `format`, `amounts` as 1–1,000 positive decimal strings with up to seven fractional digits, `blocked` as unique **one-based** rows unavailable throughout the window, `attempts` as the cutoff from 1 to 4,000. |
| `payoutdiff.credits.v1` | `format`, `window` with exactly one `{row, credit}` per attempted destination, `held` at the cutoff, `recovery` as one additional credit per row after restoring eligibility, `finalReserve` after recovery and `retry` as the total additional credit from repeating a settled claim. |

In the trace all values except `row` use **integer strings in 10⁻⁷ units**. A refusal is a real attempted row with a credit of `"0"`. Never pad a missing observation with a zero. Each input is UTF-8 JSON up to 512 KiB. Paths are relative to the workspace. Unknown fields are rejected. Use plain JSON with unique keys. Files, credentials and account identifiers stay out of the summary. It includes row numbers, aggregate amounts and reserves, so use fictional amounts in public checks.

For your own integration, use the following sequence in an isolated runner.

- Before processing, verify the asset, issuer, funding and initial balances. Obtain the policy from the reviewed checkout.
- For each attempt, record the attempted row and actual credit from transfer events. Confirm the sender, destination and balance changes in your harness. Read the vault balance at the cutoff.
- Restore eligibility, record the new credits by row, read the final vault balance and repeat a paid claim. Assert expected transfer counts in the test. Write a fresh trace only after the full test completes.
- Point `trace` to that output. Retain the base policy. For compatible queue WASMs, the [build comparison](integration.md) runs both builds directly and also checks paid flags and the call order.

The example reads a recorded file. A stale or fabricated trace can misrepresent a build. For release enforcement, regenerate it in a trusted harness bound to the candidate commit, verify the source of the observations, and require the check on the protected branch. The Action cannot infer omitted movements, distinguish multiple recovery transfers with the same aggregate, verify signatures or prove chain inclusion. Use a separate policy for atomic groups, partial payouts, changing authorization or multiple destinations in one attempt.

## Interpret the check

| Output `decision` | Exit | Meaning |
| --- | ---: | --- |
| `pass` | 0 | Eligible rows received what they were due by the cutoff. The blocked liability, recovery totals and repeat check reconcile. |
| `hold` | 1 | A known breach such as a late claim, payment to a blocked row, funding mismatch or repeat credit. |
| `recheck` | 2 | Incomplete or invalid input, or a clean run with no eligible recipients. |

`late-count` counts eligible rows short at cutoff. `late-units` gives their combined shortfall in base units. Both are empty for malformed input. A zero shortfall alone cannot authorize release. Other breaches also block the check. The [CI workflow](../.github/workflows/review.yml) tests the three outcomes and rebuilds the runtime from [TypeScript](../engine/action.ts).

## Cost to adopt

The shipped entry is a single JS file using only Node built-ins. The trial needs two JSON files, one workflow and no npm install. A real integration also needs an observation adapter and a reviewed policy. That work depends on the consumer's test harness.

In one local Linux x64 run with Node 24.22.3, the 7,583-byte entry took a median **48.1 ms** for HOLD, **43.4 ms** for PASS and **47.6 ms** for invalid input. Each median used 21 fresh processes and includes Node startup and file I/O. Run `npm run action:measure` to repeat it. Timings exclude checkout, hosted runner startup, compilation and trace generation. The check makes zero network requests or ledger submissions. The host build and a GitHub runner have separate compute costs.
