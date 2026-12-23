## PayoutDiff · PASS

| Check | Baseline | Candidate |
| --- | ---: | ---: |
| Decision | HOLD | PASS |
| Paid by cutoff | 45 | 90 |
| Eligible shortfall | 45 | 0 |
| Reserve at cutoff | 55 | 10 |
| Paid during recovery | 55 | 10 |
| Final reserve | 0 | 0 |
| Extra on retry | 0 | 0 |

**First change at attempt 2** · row 1 (+0) → row 2 (+45)

- Newly late rows · None (short by 0)
- No longer late · 3 (previously short by 45)
- Still late · None
- Recovery changed for rows · 3

Baseline · Eligible claims missed the cutoff.

### Candidate check

Independent payouts · 3 attempts · 2 eligible · 0 repeated attempts

| Eligible rows late | Amount short | Reserve at cutoff | Final reserve | Extra on retry |
| --- | ---: | ---: | ---: | ---: |
| None | 0 | 10 | 0 | 0 |


Eligible claims met the deadline. Recovery and retry totals reconcile.

Based on supplied test observations. No network lookup or on-chain attestation.
