## PayoutDiff · HOLD

Local Soroban host · 9 paired scenarios · 2 with newly late claims

Baseline (queue) `ed959c7ba87f077234c27d13e0da6650bf574e3617878c36712911f1290bff2b`

Candidate (queue) `4460a05f8d3fd45510c90bcee776e09c768f5addb312cfffeb5fb6635d47643e`

| Scenario | Calls | Blocked | Base paid | Candidate paid | Newly late | Verdict |
| --- | ---: | --- | ---: | ---: | --- | --- |
| Blocked first | 4 | A | 90 | 90 | 0 | PASS |
| One at a time | 4 | A | 90 | 90 | 0 | PASS |
| Atomic batch | 4 | A | 0 | 0 | 0 | PASS |
| All eligible | 4 | None | 100 | 100 | 0 | PASS |
| Blocked middle | 3 | B | 80 | 80 | 0 | PASS |
| Blocked last | 1 | D | 60 | 60 | 0 | PASS |
| Two blocked | 2 | A, C | 60 | 20 | 40 (D) | HOLD |
| Two per call | 2 | C | 70 | 30 | 40 (D) | HOLD |
| Uneven awards | 1 | C | 75 | 75 | 0 | PASS |

- **Two blocked** · candidate Deadline missed — Likely head-of-line blocking. The first blocked claim is A. D still owed 40 DEMO at the cutoff. For independent claims, defer A, retain its reserve and advance. Retry it after authorization returns.
- **Two per call** · candidate Deadline missed — Likely head-of-line blocking. The first blocked claim is C. D still owed 40 DEMO at the cutoff. For independent claims, defer C, retain its reserve and advance. Retry it after authorization returns.

Amounts are DEMO per scenario. Rows are independent experiments. No network transactions were sent.
