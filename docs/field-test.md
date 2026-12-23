# What a payout reviewer can catch before merge

A payout worker has two calls before the cutoff. Each call can visit two people. If C cannot receive a payment, should the worker give up its remaining slot? That decision determines whether D receives 40 DEMO on time.

[Pull request #1](https://github.com/0xRrudy/stellar-full-orbit-2026/pull/1) is a deliberate self-test in this repository. Both revisions ran in GitHub Actions against the same [nine policies](../fixtures/policies.json) on a local Soroban host. The runner builds two WASMs and checks actual transfer events and balances. No user funds or Testnet transactions were involved.

## Review the evidence without signing in

| Revision | Two blocked, A and C | Two per call, C blocked | Result |
| --- | --- | --- | --- |
| [Yield after refusal](https://github.com/0xRrudy/stellar-full-orbit-2026/commit/5a3efbfaaebb9b5407bc0e135ef2d476eb2e3107) | 60 → 20 | 70 → 30 | [HOLD in 2 of 9](../fixtures/pr/hold.md) |
| [Restore the remaining slot](https://github.com/0xRrudy/stellar-full-orbit-2026/commit/5b8e278c0a778e09b6f62047f2182e6274abb01c) | 60 → 60 | 70 → 70 | [PASS in 9 of 9](../fixtures/pr/pass.md) |

Each cell compares the original and proposed amounts paid by the cutoff. D is short by 40 in each independent test. The first change passed the ordinary PR test job but failed the additional contract comparison. The fix restores the original contract behavior and adds a regression test. The repaired WASM therefore matches the baseline byte for byte in the recorded build.

- [First GitHub job](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/51408301096/job/158845438251) · [locally reproduced observations](../fixtures/pr/hold.json)
- [Repaired GitHub job](https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/51408907977/job/158847541062) · [locally reproduced observations](../fixtures/pr/pass.json)

GitHub can require sign-in for logs and may expire them. The linked JSON and Markdown files come from separate local builds of the same commits. Download either JSON and open it in [Build lab](https://0xrrudy.github.io/stellar-full-orbit-2026/#lab) using **Open local JSON**. Choose **Two per call** and inspect D. The [replay test](../test/pr.test.ts) checks the saved tables against the observations and policies.

### Reproduce the check

With Node 24 and a checkout of the current release, run `npm ci` and `npx --no-install tsx --test test/pr.test.ts` for the offline replay. For fresh builds use a full clone and the [build prerequisites](../README.md#compare-two-local-builds). In a clean directory run these commands from the repository root. Use new folders for each worktree.

```sh
git worktree add --detach ../pd-base 3f4d347e8398797fd68122ac45dae18cfceaef95
git worktree add --detach ../pd-yield 5a3efbfaaebb9b5407bc0e135ef2d476eb2e3107
git worktree add --detach ../pd-repair 5b8e278c0a778e09b6f62047f2182e6274abb01c
cd ../pd-base
npm ci
bash scripts/review-pr.sh ../pd-yield
# Expected HOLD with exit 1. Run the next command separately.
bash scripts/review-pr.sh ../pd-repair
# Expected PASS with exit 0.
```

If your clone omits the demonstration branch, fetch `git fetch origin pull/1/head` before adding the worktrees. Compilers can change build hashes. Compare the transfer results as well.

## Pick the policy before the code change

These are example release decisions for teams running independent payouts. They describe possible uses, not customer deployments.

| Reviewer | Proposed change | Test and decision |
| --- | --- | --- |
| Payroll engineer | Retry a temporarily unavailable account before continuing payroll | [Try a payment policy](https://0xrrudy.github.io/stellar-full-orbit-2026/#review/try). Block A. Reject a retry that consumes the last scheduled slot for an eligible employee. Keep A's full amount reserved. |
| Grant administrator and contract developer | End a two-recipient batch after a refused transfer | Reproduce PR #1. D must receive 40 within two calls even if C is blocked. Restore C's access, settle the remaining claims and repeat the call for zero extra. |
| DAO reward maintainer | Reorder claims during a worker migration | [Compare two orders](https://0xrrudy.github.io/stellar-full-orbit-2026/#schedules). Four credits totaling 220 can reach completely different groups. Review the newly late rows even when the old worker also failed. |
| Bulk distribution operator | Spend the entire attempt budget on retries | [Reproduce the benchmark](experiment.md). Check recipient coverage under a 1,000-attempt cutoff. Confirm recovery and repeated claims separately. |

Use actual deadlines expressed as a testable number of attempts or calls. A count alone cannot predict wall-clock settlement time. When agreements require strict order or all-or-nothing settlement, [test the atomic policy](https://0xrrudy.github.io/stellar-full-orbit-2026/#atomic) instead of skipping a blocked payment.

## Try one change in your repository

1. Choose a fully funded, single-asset test. Keep recipient order, eligibility, issuer and cutoff fixed across runs. Start with synthetic identifiers and amounts.
2. For the same contract interface use the [WASM check](integration.md). For another interface use the [starter](starter.md) and supply observations from the project's own test harness. The small starter illustrates the file interface using recorded fixtures.
3. Protect the policy and evaluator on the base branch. Regenerate both traces in a trusted test. Treat HOLD as a failed rule and RECHECK as missing or inconsistent evidence. Only PASS clears the check.
4. Track the exact row delayed, amount held, time to reproduce and outcome after repair. An external team could validate this workflow by sharing a public test or an anonymized report. No external adoption is claimed here.
