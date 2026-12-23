import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Layers,
  RotateCcw,
} from "lucide-react";
import { compareCredits, rowList } from "../engine/credit-diff";
import type { CreditPolicy, Credits } from "../engine/credits";
import {
  reviewSchedules,
  schedulesCsv,
  type ScheduleSet,
} from "../engine/schedules";
import terms from "../fixtures/schedules/policy.json";
import { readRecord } from "./records";
import reference from "../fixtures/schedules/reference.json";
import { Result } from "./CreditComparison";
import { downloadText } from "./common";
import { PullRequestProof } from "./PullRequestProof";
import "./schedules.css";

const policy = terms as CreditPolicy;

export function ScheduleReview() {
  const [report, setReport] = useState<ScheduleSet | null>();
  useEffect(() => {
    if (report !== undefined) return;
    const controller = new AbortController();
    readRecord("schedules.json", controller.signal)
      .then((traces: Credits[]) => reviewSchedules(policy, traces))
      .then((data) => {
        if (!controller.signal.aborted) setReport(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setReport(null);
      });
    return () => controller.abort();
  }, [report]);
  if (report) return <ScheduleBoard report={report} />;
  if (report === undefined)
    return <p role="status">Checking 71 local recordings…</p>;
  return (
    <section className="card opencase">
      <h1>Recheck the schedule recordings</h1>
      <p role="alert">
        These records are missing or differ from this build. No decision is
        available.
      </p>
      <div className="caselinks">
        <button className="primary" onClick={() => setReport(undefined)}>
          Retry schedules
        </button>
        <a className="out" href="#diff">
          Three-row example
        </a>
      </div>
    </section>
  );
}

function ScheduleBoard({ report }: { report: ScheduleSet }) {
  const { samples, base, change, fix, groups, sharing } = report;
  const byTotal = [...samples].sort(
    (a, b) => Number(a.total) - Number(b.total),
  );
  const defaultPair = [base.index, change.index];
  const [pair, select] = useState(defaultPair);
  const [fixed, repair] = useState(false);
  const left = samples[pair[0]],
    right = fixed ? fix : samples[pair[1]];
  const diff = compareCredits(policy, left.trace, right.trace);
  const overlap = left.onTime.filter((i) => right.onTime.includes(i)).length;
  const title = fixed
    ? "All eight eligible recipients paid on time."
    : left.total !== right.total
      ? "Who misses the nine-attempt cutoff?"
      : overlap === 0
        ? "Same total. No overlap in who got paid on time."
        : "Same total. Different recipients paid on time.";
  return (
    <div className="opencase comparison schedules">
      <div className="headline">
        <div>
          <div className="kicker">
            <span className="verdict neutral">
              <Layers />
              70 schedules
            </span>
            Local Soroban recordings · Synthetic claims
          </div>
          <h1>{title}</h1>
          <p>
            Row 1 cannot receive DEMO.{" "}
            {fixed
              ? "Move on after one refusal and keep 10 DEMO for row 1."
              : "Both runs spend five attempts on row 1. Four slots remain for eight eligible people."}
          </p>
        </div>
        <a className="out" href="#diff">
          <ArrowLeft size={15} />
          Three-row example
        </a>
      </div>
      <section className="card schedule-board" aria-label="On-time recipients">
        <div className="schedule-pair">
          {[left, right].map((run, i) => {
            const name = i ? "Candidate" : "Baseline";
            return (
              <div className="schedule-run" key={name}>
                <div className="schedule-pick">
                  <b>{name}</b>
                  {fixed && i === 1 ? (
                    <span>Move on after refusal</span>
                  ) : (
                    <select
                      aria-label={name + " schedule"}
                      value={run.index}
                      onChange={(e) => {
                        const next = [...pair];
                        next[i] = Number(e.target.value);
                        select(next);
                      }}
                    >
                      {byTotal.map((r) => (
                        <option
                          key={r.index}
                          value={r.index}
                          disabled={r.index === pair[1 - i]}
                        >
                          {r.total} DEMO · {r.onTime.join(", ")}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="schedule-sum">
                  <strong>{run.total} DEMO</strong> {run.onTime.length} of 8 on
                  time
                </div>
                <div
                  className="schedule-rows"
                  aria-label={name + " on-time rows " + rowList(run.onTime)}
                  role="img"
                >
                  {policy.amounts.slice(1).map((amount, index) => {
                    const row = index + 2;
                    const paid = run.onTime.includes(row);
                    return (
                      <div key={row} className={paid ? "credited" : ""}>
                        <span>R{row}</span>
                        <b>{paid ? "+" + amount : "–"}</b>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        <div className="schedule-verdict">
          <div role="status">
            <span className={"verdict " + (fixed ? "good" : "bad")}>
              {diff.after.decision.toUpperCase()}
            </span>
            <strong>
              {fixed
                ? "440 paid · 10 reserved"
                : overlap + " of 4 recipients in common"}
            </strong>
            <span>
              {fixed
                ? "No eligible claims late"
                : "Newly late rows · " + rowList(diff.newlyLate)}
            </span>
          </div>
          <button className="primary" onClick={() => repair(!fixed)}>
            {fixed ? (
              <>
                <RotateCcw />
                Undo the fix
              </>
            ) : (
              <>
                Try the fix <ArrowRight />
              </>
            )}
          </button>
        </div>
      </section>
      <div className="schedule-tools">
        <p>
          {sharing} of {samples.length} sets share their total with another set.{" "}
          {groups.get("220")} ways to pay 220 DEMO.
        </p>
        <div>
          <button
            onClick={() => {
              select(defaultPair);
              repair(false);
            }}
          >
            <RotateCcw />
            Reset
          </button>
          <button
            onClick={() => downloadText("schedules.csv", schedulesCsv(report))}
          >
            <Download />
            All runs · CSV
          </button>
        </div>
      </div>
      <PullRequestProof />
      <Result
        mode={fixed ? 1 : 0}
        switchTo={(i) => repair(i === 1)}
        schedule={reference}
        data={{ policy, base: left.trace, candidate: right.trace }}
      />
      <p className="schedule-scope">
        Each amount is different. We recorded one ascending order for each
        choice of four out of eight eligible claims, then one repair. The cutoff
        counts attempts, not seconds. These combinations do not measure
        real-world failure rates. Run <code>npm run schedules</code> to replay
        the recordings.
      </p>
    </div>
  );
}
