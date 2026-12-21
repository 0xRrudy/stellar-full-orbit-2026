import { useState } from "react";
import { ExternalLink, GitBranch } from "lucide-react";
import { upstream, upstreamLink } from "../engine/dispatch";
import { type Row } from "../engine/matrix";
import { roles } from "../engine/plan";
import { units } from "../engine/review";
import { CopyValue, short } from "./common";
import "./dispatch.css";

const phases = ["Deadline", "Recovery", "Duplicate check"] as const;
const labels = ["Move on after refusal", "Retry first unpaid"];

// These are observations of two local schedulers, both targeting the same
// Merkle distribution contract. Each slot includes a refused attempt.
export function Dispatch({ row }: { row: Row }) {
  const [phase, choose] = useState(0);
  const root = row.steps[0][0].claim!.root;
  const blocked = roles.filter((_, i) => row.policy.blocked[i]);
  const gaps = [...row.base.gaps, ...row.candidate.gaps];
  const difference = row.steps[0]
    .slice(0, 4)
    .findIndex((s, i) => s.claim!.index !== row.steps[1][i].claim!.index);
  return (
    <section className="card labdetail dispatch">
      <div className="cardhead">
        <h2>Claim attempts</h2>
        <span
          className={
            "badge " +
            (row.decision === "hold"
              ? "bad"
              : row.decision === "pass"
                ? "good"
                : "neutral")
          }
        >
          <i />
          {row.decision.toUpperCase()}
        </span>
      </div>
      <p>Four attempts per scheduler. Refusals use one attempt.</p>
      <div className="toggle">
        {phases.map((p, i) => (
          <button key={p} onClick={() => choose(i)} aria-pressed={phase === i}>
            {p}
          </button>
        ))}
      </div>
      {row.steps.map((steps, i) => {
        const result = i === 0 ? row.base : row.candidate;
        const phaseName = ["window", "recovery", "retry"][phase];
        const end = phase === 0 ? 3 : steps.length - (phase === 1 ? 2 : 1);
        const moves = steps.filter((s) => s.phase === phaseName);
        return (
          <div className="route" key={i}>
            <div className="routetitle">
              <b>{labels[i]}</b>
              <span>
                {phase === 2
                  ? "+" + units(result.retryAmount)
                  : units(result.curve[end])}{" "}
                DEMO {phase === 0 ? "paid" : phase === 1 ? "total" : "on retry"}
              </span>
            </div>
            <div className="attempts">
              {moves.map(({ claim, transfers }, n) => {
                const { index, status } = claim!;
                const paid = status === "paid";
                return (
                  <div
                    key={n}
                    className={
                      paid ? "good" : status === "blocked" ? "bad" : "neutral"
                    }
                  >
                    <b>{roles[index]}</b>
                    <span>
                      {paid
                        ? transfers.length === 1
                          ? "+" + units(transfers[0].amount)
                          : "Check events"
                        : status === "blocked"
                          ? "Refused"
                          : "Already claimed"}
                    </span>
                  </div>
                );
              })}
              {!moves.length && <small>No repair needed</small>}
            </div>
          </div>
        );
      })}
      <div className="dispatchnote" aria-live="polite">
        {gaps.length
          ? "Recheck · " + gaps.join(" · ")
          : phase === 2
            ? "Both schedulers repeat claim A. The contract returns AlreadyClaimed for each request."
            : phase === 1
              ? blocked.length
                ? "After authorization is restored, both schedulers submit only the remaining claims. The original deadline still applies."
                : "No recipients were blocked. No recovery attempts were needed."
              : difference < 0
                ? "The schedulers submit the same four claims in the same order."
                : "At attempt " +
                  (difference + 1) +
                  ", the first scheduler moves to " +
                  roles[row.steps[0][difference].claim!.index] +
                  ". The other tries " +
                  roles[row.steps[1][difference].claim!.index] +
                  " again."}
      </div>
      <div className="rootproof">
        Merkle root <code title={root}>{short(root)}</code>
        <CopyValue value={root} label="Copy Merkle root" />
      </div>
    </section>
  );
}

export function ReferenceLink() {
  return (
    <a
      className="merklelink"
      href={upstreamLink}
      target="_blank"
      rel="noreferrer"
    >
      <GitBranch size={15} /> Stellar example · {upstream.slice(0, 7)}{" "}
      <ExternalLink size={13} />
    </a>
  );
}
