import { useState } from "react";
import { ArrowRight, Coins, CheckCircle2 } from "lucide-react";
import { diagnose } from "../engine/diagnosis";
import { totals } from "../engine/cost";
import { type Review, units } from "../engine/review";
import { reviewMatrix, reverseQueue } from "../engine/matrix";
import queue from "../fixtures/recordings/queue.json";
import { Link, short, labels } from "./common";

// The actual baseline and candidate receipts are recorded independently.
// Swap the two sets of observations to test the proposed return to skip.
const original = reviewMatrix(queue);
const reversed = reverseQueue(original);

export function Correction({
  before,
  after,
  simulate,
}: {
  before: Review;
  after: Review;
  simulate: () => void;
}) {
  const finding = diagnose(after, before);
  const [expanded, open] = useState(false);
  const versions = original.raw.builds;
  const verified =
    versions[0].sha256 === after.digest && versions[1].sha256 === before.digest;
  return (
    <section className="card fix">
      <div className="cardhead">
        <h2>{finding.title}</h2>
        <button className="textbutton" onClick={simulate}>
          Test a retry policy <ArrowRight />
        </button>
      </div>
      <p>{finding.action}</p>
      <div className="fixcompare">
        {[before, after].map((run, i) => {
          const late = run.claims.filter((c) => c.late);
          const value = late.reduce((sum, c) => sum + BigInt(c.shortfall), 0n);
          return (
            <div key={run.id}>
              <span>
                {i ? "After · skip and return" : "Before · FIFO"}{" "}
                <code title={run.digest}>{short(run.digest)}</code>
              </span>
              <b>{units(value)} DEMO late</b>
              <small>
                {late.length
                  ? late.map((c) => c.role).join(", ") + " past due"
                  : "All eligible claims paid on time"}
              </small>
            </div>
          );
        })}
      </div>
      {verified && (
        <>
          <div className="fixoutcome">
            <span>
              <CheckCircle2 size={16} />
              Local WASM checks · {original.holds} holds before ·{" "}
              {reversed.cases.filter((c) => c.decision === "pass").length}/
              {reversed.cases.length} pass after
            </span>
            <button
              className="textbutton"
              onClick={() => open(!expanded)}
              aria-expanded={expanded}
            >
              {expanded ? "Hide" : "Review"} 9 scenarios
            </button>
          </div>
          {expanded && (
            <div className="tablebox">
              <table className="records" role="table">
                <thead>
                  <tr role="row">
                    <th>Scenario</th>
                    <th>Before</th>
                    <th>After</th>
                    <th>Restored</th>
                  </tr>
                </thead>
                <tbody>
                  {reversed.cases.map((row, i) => (
                    <tr role="row" key={row.name}>
                      <td role="cell" data-label="Scenario">
                        {row.name}
                      </td>
                      <td role="cell" data-label="Before">
                        {original.cases[i].decision}
                      </td>
                      <td role="cell" data-label="After">
                        {row.decision}
                      </td>
                      <td role="cell" data-label="Restored">
                        {row.candidate.claims
                          .filter((_, j) => row.delta[j] === "improved")
                          .map((c) => c.role)
                          .join(", ") || "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                The alternative uses the recorded baseline build. Both
                directions use the same two local recordings.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Costs({ runs }: { runs: Review[] }) {
  const [full, all] = useState(false);
  const [selected, select] = useState(0);
  const steps = runs[selected].steps.filter(
    (s) => full || s.phase === "window",
  );
  return (
    <section className="card costcard">
      <div className="cardhead">
        <h2>
          <Coins size={17} /> Testnet processing costs
        </h2>
        <div className="toggle">
          <button aria-pressed={!full} onClick={() => all(false)}>
            First 4 calls
          </button>
          <button aria-pressed={full} onClick={() => all(true)}>
            Include recovery & retry
          </button>
        </div>
      </div>
      <div className="tablebox">
        <table className="records" role="table">
          <thead>
            <tr role="row">
              <th>Run</th>
              <th>Paid · DEMO</th>
              <th>Fee · XLM</th>
              <th>Resource fee¹</th>
              <th>Instruction limit</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r, i) => {
              const t = totals(r, full);
              return (
                <tr role="row" key={r.id}>
                  <td role="cell" data-label="Run">
                    <button
                      className="textbutton"
                      aria-pressed={selected === i}
                      onClick={() => select(i)}
                    >
                      {labels[r.id]}
                    </button>
                  </td>
                  <td role="cell" data-label="Paid · DEMO">
                    {units(r.curve[t.count - 1])}
                  </td>
                  <td role="cell" data-label="Fee · XLM">
                    {units(t.charged)}
                  </td>
                  <td role="cell" data-label="Resource fee¹">
                    {units(t.resource)}
                  </td>
                  <td role="cell" data-label="Instruction limit">
                    {t.instructionLimit.toLocaleString("en-US")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        ¹ Included in the charged fee, in XLM. Limits are signed budgets. Setup
        and authorization transactions are excluded.
      </p>
      <details>
        <summary>
          Inspect {labels[runs[selected].id]} processing receipts
        </summary>
        {steps.map((s, i) => (
          <div className="costproof" key={s.hash}>
            <span>{s.phase === "window" ? "Call " + (i + 1) : s.phase}</span>
            <b>{s.cost?.charged} stroops</b>
            <Link id={s.hash} />
          </div>
        ))}
      </details>
    </section>
  );
}
