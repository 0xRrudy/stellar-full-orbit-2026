## PayoutDiff · PASS

Local Soroban host · 9 paired scenarios · 0 with newly late claims

Baseline (queue) `ed959c7ba87f077234c27d13e0da6650bf574e3617878c36712911f1290bff2b`

Candidate (queue) `ed959c7ba87f077234c27d13e0da6650bf574e3617878c36712911f1290bff2b`

| Scenario | Calls | Blocked | Base paid | Candidate paid | Newly late | Verdict |
| --- | ---: | --- | ---: | ---: | --- | --- |
| Blocked first | 4 | A | 90 | 90 | 0 | PASS |
| One at a time | 4 | A | 90 | 90 | 0 | PASS |
| Atomic batch | 4 | A | 0 | 0 | 0 | PASS |
| All eligible | 4 | None | 100 | 100 | 0 | PASS |
| Blocked middle | 3 | B | 80 | 80 | 0 | PASS |
| Blocked last | 1 | D | 60 | 60 | 0 | PASS |
| Two blocked | 2 | A, C | 60 | 60 | 0 | PASS |
| Two per call | 2 | C | 70 | 70 | 0 | PASS |
| Uneven awards | 1 | C | 75 | 75 | 0 | PASS |


Amounts are DEMO per scenario. Rows are independent experiments. No network transactions were sent.
