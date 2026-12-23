## PayoutDiff · HOLD

| Check | Baseline | Candidate |
| --- | ---: | ---: |
| Decision | HOLD | HOLD |
| Paid by cutoff | 45 | 45 |
| Eligible shortfall | 45 | 45 |
| Reserve at cutoff | 55 | 55 |
| Paid during recovery | 55 | 55 |
| Final reserve | 0 | 0 |
| Extra on retry | 0 | 0 |

**First change at attempt 3** · row 2 (+45) → row 3 (+45)

- Newly late rows · 2 (short by 45)
- No longer late · 3 (previously short by 45)
- Still late · None
- Recovery changed for rows · 2, 3

**Same total shortfall. Different recipients are waiting.**

Baseline · Eligible claims missed the cutoff.

### Candidate check

Independent payouts · 3 attempts · 2 eligible · 1 repeated attempt

| Eligible rows late | Amount short | Reserve at cutoff | Final reserve | Extra on retry |
| --- | ---: | ---: | ---: | ---: |
| 2 | 45 | 55 | 0 | 0 |

- Eligible claims missed the cutoff.

Try moving on after a refusal. Keep the unpaid claim reserved and rerun the same policy.

Based on supplied test observations. No network lookup or on-chain attestation.
