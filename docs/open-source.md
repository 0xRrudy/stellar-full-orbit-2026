# One extra retry changes who gets paid

A release reviewer sees a rewards dispatcher add one immediate retry after a refusal. The budget is three attempts. Both versions eventually distribute all 300.06 DEMO. Only one pays both eligible claims on time.

## What came from upstream

- The [Stellar Disbursement Platform backend test](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/internal/data/disbursement_instructions_test.go#L43-L95) defines three ordered SMS instructions. We used only their decimal amounts, 100.01, 100.02 and 100.03. The [upstream license](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/LICENSE) is Apache 2.0. No contact fields or upstream Go code are included. `npm run case:source` optionally reads the pinned public file, checks its SHA-256 and matches the three amounts and order. The offline exercise uses [the local policy](../fixtures/sdp/policy.json).
- We compile the [unchanged Stellar Merkle distribution example](../third_party/stellar/README.md) with a lockfile updated for `serde_json` security fixes, and run its constructor and claim method in the local Soroban SDK host. [The reference](../fixtures/sdp/reference.json) records the tested WASM and Merkle root. The contract, asset, root, amounts, refusal and cutoff stay fixed across the three main trials.
- The cutoff, test accounts, issuer controls and [retry policy](../policy/router.rs) are ours. A real Stellar Asset Contract in the local SDK host rejects the unavailable destination. Setup and issuer changes use mocked authorizations. Claim attempts run with those mocks cleared. The [recorder](../examples/merkle/scale.rs) checks actual transfer events, balances, reserve, claimed bits and the duplicate response. A refusal consumes one attempt.

An [independently documented Agama queue incident](https://github.com/agamafinance/agama-soroban/pull/10) motivated the release question. This is an independent regression exercise using upstream test amounts and executable example code. We did not run SDP, access Agama systems or reproduce a production incident. There is no claim of endorsement or adoption.

## Reproduce

Use **Open-source case** in the dashboard or [run the Action locally](action.md) with Node 24 and no package installation. To regenerate the credits, install the [build prerequisites](../README.md#compare-two-local-builds), run `npm ci`, then `npm run case`. The command succeeds if every expected outcome is reproduced, including the deliberate holds. It prints a private output directory with per-trial JSON and Markdown.

| Extra retries at row 1 | Attempts | Eligible paid on time | Eligible amount late | Reserve at cutoff | Decision |
| --- | --- | ---: | ---: | ---: | --- |
| [Always](../fixtures/sdp/continuous.json) | 1 → 1 → 1 | 0 / 2 | 200.05 | 300.06 | HOLD |
| [One](../fixtures/sdp/retry.json) | 1 → 1 → 2 | 1 / 2 | 100.03 | 200.04 | HOLD |
| [Zero](../fixtures/sdp/move.json) | 1 → 2 → 3 | 2 / 2 | 0 | 100.01 | PASS |

All figures are fictional DEMO. Row 1 still owns 100.01. After restoring authorization, every trial ends with zero reserve and an already-claimed response on a repeated claim. Moving on is appropriate here because the claims can settle independently.

Four controls shift eligibility while holding one retry fixed. Blocking row 2 delays row 3. Blocking only the final row passes, as does a fully eligible run. Blocking every destination yields RECHECK because there is nobody eligible to test. Each credit trace is compared to the independently executed browser scheduler, and the three main traces must match the saved observations exactly.

The separate [Testnet queue review](review.md) counts four **successful processing calls**. This local test counts three **claim attempts**, including refusals. The two experiments answer the same release question with different contracts and clocks.

## Same total, different recipient

The final three trials in `npm run case` use separate synthetic amounts of **10, 45 and 45 DEMO**. Two equal claims make it possible to change who receives funds while holding the totals constant. These are independent local SDK runs of the same upstream contract. Setup and issuer authorizations use mocks. The [runner](../examples/merkle/scale.rs) submits explicit schedules from [the experiment](../engine/case.ts). No upstream contract code is changed.

| Schedule | Attempt 1 | Attempt 2 | Attempt 3 | Held | Recovery | Repeat |
| --- | --- | --- | --- | ---: | ---: | ---: |
| [Baseline](../fixtures/equal/base.json) | 1 refused | 1 refused | 2 paid 45 | 55 | 1 and 3 receive 55 | 0 |
| [Candidate](../fixtures/equal/change.json) | 1 refused | 1 refused | 3 paid 45 | 55 | 1 and 2 receive 55 | 0 |
| [Fix](../fixtures/equal/fix.json) | 1 refused | 2 paid 45 | 3 paid 45 | 10 | 1 receives 10 | 0 |

All three runs must reproduce the same [Merkle root](../fixtures/equal/reference.json) and the checked-in credit traces. The runner checks the submitted order, claim flags, asset transfers, actual balances and reserve, including a duplicate claim after recovery. The host comparison in [CI](../.github/workflows/review.yml) feeds newly recorded traces to the Action. The dashboard replays the saved results. Select **Compare traces → Try the fix** to repeat this comparison offline.

A [separate test](../test/credit-diff.test.ts) checks all 27 possible three-attempt orders against each other under eight eligibility patterns. Those 5,832 comparisons use synthetic credit records and a separate set-based calculation. They measure evaluator behavior. Only the ten trials above execute the local contract in `npm run case`.
