# Reviewing a payout scheduler with real contract code

## Who makes this decision?

A developer maintaining a rewards distributor has a fixed number of attempts before a payout cutoff. The release reviewer needs to know whether one temporarily unavailable destination will delay other people. The operator needs a list of affected claims and the unpaid amount at the cutoff. A later full settlement can hide the original delay.

The [Stellar Disbursement Platform payment lifecycle](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/README.md#payments) documents both CSV uploads and retries of failed payments. Its [retry handler](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/internal/serve/httphandler/payments_handler.go#L141-L196) accepts payment IDs. That is evidence of a real workflow. The scheduling choices below are our own controlled experiment. We have no customer adoption data, and we have not measured SDP’s payout behavior.

## What the other tools tell a reviewer

| Tool or source | Question it answers | What PayoutDiff adds |
| --- | --- | --- |
| [Stellar RPC simulateTransaction](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction) | How would this invocation run? What authorizations and resource fee does it require? | Replays a series of observed outcomes under a fixed policy and compares individual recipients at the cutoff. |
| [Upstream Merkle distribution tests](https://github.com/stellar/soroban-examples/blob/53536cff84f45f2a436f00afd3a9e7eb208cc783/merkle_distribution/src/test.rs) | Does a valid proof pay? Are duplicate claims and invalid proofs rejected? | Runs two dispatchers against the exact same compiled distribution contract, including recovery and reattempts for four people. |
| [Stellar Disbursement Platform](https://github.com/stellar/stellar-disbursement-platform-backend/tree/3388d1b50da7eb416e6f79e5d7d8bd432d641788) | How can an organization issue and track bulk payments? | Uses a compatible amount column for a local pre-release exercise. PayoutDiff never calls the SDP API, sends a payout or changes a payment record. |
| [Testnet transaction explorer](https://stellar.expert/explorer/testnet/tx/d76df1a6b822aeec34e6102627afe0030db9ff920628d94eff86f089a27baf22) | Which operation was included in a particular transaction? | Ties four successful queue invocations to a declared deadline, later settlement and a repeat call. |

The [source used here](../third_party/stellar/README.md) comes from Stellar’s public example collection. It is a reference implementation. We make no claim that these scenarios were run against a production protocol or that the maintainers use PayoutDiff.

## Run the experiment

Install the [local build prerequisites](../README.md#compare-two-local-builds) and Node dependencies. Choose one command below. The first two commands run fixed demonstrations and return 0 if the expected observations are reproduced.

```sh
npm run merkle
npm run payroll
npm run payroll -- .local/instructions.csv
```

For the third command, first save a test CSV as `.local/instructions.csv`. Start from [the sample](../fixtures/payroll.csv) or use just this column.

```csv
amount
10
20
30
40
```

The third command runs a gate on the supplied amounts. A status of 1 is expected because the retry-first dispatcher repeatedly attempts a refused claim in the test suite. Status 2 means the check could not complete. Use `npm run merkle -- policies.json` to narrow the experiment to particular blocked roles. The same exit codes apply, including 0 when the candidate passes all selected scenarios.

Read the printed folder’s `summary.md`, then import `group-1.json` in **Build lab → Open local JSON**. The policy file is a separate input for the CLI. The summary shows each single block, while each group’s Markdown review covers all 16 combinations.

| Only blocked | First four attempts when moving on | First four attempts when retrying first | Newly late | Amount |
| --- | --- | --- | --- | ---: |
| A | A B C D | A A A A | B, C, D | 90 |
| B | A B C D | A B B B | C, D | 70 |
| C | A B C D | A B C C | D | 40 |
| D | A B C D | A B C D | None | 0 |

The amount is DEMO in each independent scenario. B’s own blocked 20 DEMO stays owed. Its exclusion explains why the second row reports 70 DEMO newly late while the contract holds 90. If claims are independent and ordering permits, try the next person after a refusal, keep the original liability and retry outstanding claims when eligibility returns. A group requiring atomic settlement needs a separate policy.

## Source and measurement

1. Check the [SHA-256 list](../third_party/stellar/SHA256SUMS) for the unchanged upstream source, tests, license and Cargo manifest. The local lockfile updates `serde_json` to 1.0.157. Build with that lockfile. The reference WASM on our documented toolchain has SHA-256 `c10bd740a1b6cf53388bc0b8c7815faa86a7c206cd759364910692efeba000e3`.
2. The [local host adapter](../examples/merkle/mod.rs) builds four leaves from the XDR of the index, address and amount. It hashes sorted sibling pairs, generates the proofs and funds the contract through the original constructor. Each dispatcher uses an isolated environment with the same root, asset setup, ordered amounts and WASM.
3. Each policy gets four **attempts**. The adapter checks authorization, the contract result, actual SAC transfers, the stored claimed bits, recipient balances and reserve. The SDK host can observe a refusal without submitting it to a network. The separate Testnet queue deadline counts **successful processing transactions**.
4. The host restores authorization and submits the remaining claims. It repeats A with the original proof. The expected response is `AlreadyClaimed` with zero additional movement. The [replay validator](../engine/dispatch.ts) checks both dispatch sequences and the common root. Anyone can edit JSON. Rebuild to independently verify supplied observations.

## CSV and privacy boundaries

The amount importer accepts the leading dot in the upstream sample (`.1` becomes `0.1`). The [separate status comparison](exports.md) joins the list to two test exports by stable payment IDs or, for one payment per receiver in a single batch, unique receiver IDs.

The [SDP sample](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/dev/sample/sample-disbursement.csv) and [instruction fields](https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/internal/data/disbursement_instructions.go#L16-L25) informed the importer. Use synthetic values and keep private files outside version control. Only the amount column is needed. The importer accepts known headers, checks amounts and groups rows in their original order. It does not validate an SDP submission, resolve wallets, check that real people are distinct or infer real authorization flags.

A data row is counted from 1 after the header. Keep one positive decimal amount per instruction. Blank instructions and missing amounts are rejected so later row numbers stay aligned. One final line ending is fine. A quoted field can contain a newline. Read the data row in the error message before reimporting. Specify each command-line option only once.

For the full 16-case matrix, use 4–24 rows in multiples of four, at most 64 KiB per file and up to seven fractional digits. Each group has its own reserve and four fresh addresses. This exercise cannot detect dependencies across groups. Contact information, IDs, wallet addresses, memos and verification values are omitted from the generated policies and recordings. Amounts and order remain visible in outputs. The input filename can appear in the shell history or npm output.

For a single distribution of up to 1,000 rows, [choose one retry policy and cutoff](experiment.md). Adding policy flags to the payroll command switches to this mode. Open its result in **Try a policy**.
