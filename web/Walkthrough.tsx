import { useState } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Download,
  Clock3,
  CirclePlay,
  FileSpreadsheet,
} from "lucide-react";
import type { Report } from "../engine/evidence";
import { type Experiment, experiment } from "../engine/experiment";
import { limit, roles } from "../engine/plan";
import { planFor } from "../engine/preflight";
import { compare, units } from "../engine/review";
import { PullRequestProof } from "./PullRequestProof";
import { labels, phase, portable, save, Simulation } from "./common";
import { HorizonLink, Verify } from "./Verify";
import type { Checks } from "../engine/report";
import "./walkthrough.css";

const stops = [
  ["review", "Compare payouts"],
  ["review/try", "Try a fix"],
  ["review/check", "Verify"],
] as const;
type Stop = (typeof stops)[number][0];
export const isStop = (value: string): value is Stop =>
  stops.some(([id]) => id === value);
type Data = Report & { checks: Checks };

function CompareCalls({ data }: { data: Data }) {
  const [at, seek] = useState(limit - 1);
  const [base, fifo, split] = (["baseline", "fifo", "split"] as const).map(
    (id) => data.runs.find((r) => r.id === id)!,
  );
  const late = fifo.claims.filter((c) => c.late);
  const delta = compare(base, fifo);
  const stage = (
    ["Call 1", "Call 2", "Call 3", "Deadline", "Recovery", "Retry"] as const
  )[at];
  const annotation = [
    "Both FIFO and the smaller batch start at zero. Three processing calls remain.",
    "The smaller batch has paid B. FIFO returns to A and pays nobody.",
    "C receives 30 in the smaller batch. FIFO still owes C the full amount.",
    "The smaller batch pays D on the last allowed call. FIFO misses B, C and D.",
    "After A can receive DEMO again, C gets 30 from FIFO. The missed deadline still counts.",
    "Repeating the call pays zero extra. Identical final balances hide the earlier delay.",
  ][at];
  return (
    <>
      <h1>Four calls succeeded. Who got paid?</h1>
      <p>
        A’s trustline is blocked. Before merging, check that B, C and D get paid
        within four calls and A’s 10 DEMO stays reserved.
      </p>
      <div className="walkgrid">
        <section className="card pathcard">
          <div className="cardhead">
            <h2>Paid so far</h2>
            <span>Stellar Testnet · DEMO</span>
          </div>
          <div
            className="milestones"
            role="group"
            aria-label="Choose a point in the payment history"
          >
            {fifo.steps.map((s, i) => (
              <button
                key={s.hash}
                aria-pressed={at === i}
                onClick={() => seek(i)}
              >
                {i === 3
                  ? "4 · cutoff"
                  : s.phase === "recovery"
                    ? "Repair"
                    : phase(s, i)}
              </button>
            ))}
          </div>
          <div className="walkbars" aria-live="polite">
            {[base, fifo, split].map((r) => (
              <div className={"walkbar " + r.id} key={r.id}>
                <div>
                  <b>{labels[r.id]}</b>
                  <strong>{units(r.curve[at])}</strong>
                </div>
                <div className="paytrack">
                  {r.steps[at].balances.map((v, i) => (
                    <span key={i} style={{ width: units(v) + "%" }}>
                      {v !== "0" && roles[i]}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="walknote">
            <b>{stage}.</b> {annotation}
          </p>
          <HorizonLink
            hash={fifo.steps[at].hash}
            effects
            label={"FIFO transfers · " + stage}
          />
        </section>
        <section className="card decisioncard">
          <span className="verdict bad">HOLD · FIFO</span>
          <h2>{units(delta.newlyLate!)} DEMO late</h2>
          <p>
            At call 4, FIFO was still waiting on A. Three eligible claims missed
            the deadline.
          </p>
          {late.map((c) => (
            <div key={c.role} className="lateclaim">
              <b>Claim {c.role}</b>
              <span>{units(c.shortfall)} DEMO</span>
            </div>
          ))}
          <p>
            <b>After repair</b> · {units(fifo.curve.at(-2)!)} paid in total
            <br />
            <b>Repeat call</b> · {units(fifo.retryAmount)} extra
          </p>
          <a className="out" href="#fifo">
            Inspect individual claims <ArrowRight size={14} />
          </a>
        </section>
      </div>
      <p className="walkboundary">
        These payouts are independent. An <a href="#atomic">atomic batch</a> may
        wait for everyone by design.
      </p>
    </>
  );
}

function TryFix({ data }: { data: Data }) {
  const [blocked, block] = useState(1);
  const [retries, retry] = useState<Experiment["retries"]>("always");
  const plan = { ...planFor(data.checks.healthy), blocked: [blocked], retries };
  const { after, eligible } = experiment(plan);
  const label = roles[blocked - 1];
  const choices = [
    ["always", "Always retry"],
    [1, "One retry"],
    [0, "Move on"],
  ] as const;
  return (
    <>
      <h1>Can you keep the same deadline?</h1>
      <p>
        All four could receive DEMO at enrollment. Simulate one refusal. Here
        the four attempts include refusals.
      </p>
      <div className="walkgrid">
        <section className="card pathcard">
          <div className="cardhead">
            <h2>Block one recipient</h2>
            <span>Browser simulation</span>
          </div>
          <div className="rolechoices">
            {plan.amounts.map((value, i) => (
              <button
                key={i}
                aria-pressed={i + 1 === blocked}
                aria-label={"Block " + roles[i]}
                onClick={() => block(i + 1)}
              >
                <b>{roles[i]}</b>
                <span>{value} DEMO</span>
              </button>
            ))}
          </div>
          <h2>When the transfer is refused</h2>
          <div className="milestones retrychoices">
            {choices.map(([n, name]) => (
              <button
                key={n}
                aria-pressed={retries === n}
                onClick={() => retry(n)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="foursteps">
            {after.order.map((id, i) => (
              <div key={i} className={id + 1 === blocked ? "bad" : "good"}>
                <small>Attempt {i + 1}</small>
                <b>{roles[id]}</b>
                <span>{id + 1 === blocked ? "Refused" : "Paid"}</span>
              </div>
            ))}
          </div>
          <p className="walknote">
            The blocked claim stays owed. Only independent payouts can move
            ahead.
          </p>
        </section>
        <section className="card decisioncard" aria-live="polite">
          <span className={"verdict " + (after.late.length ? "bad" : "good")}>
            {after.decision.toUpperCase()} · {label} blocked
          </span>
          <h2>{units(after.lateAmount)} DEMO late</h2>
          <p>
            {after.late.length
              ? "Still waiting at the cutoff: " +
                after.late.map((n) => roles[n - 1]).join(", ") +
                "."
              : "All eligible claims are paid by the cutoff."}
          </p>
          <div className="lateclaim">
            <b>Eligible paid</b>
            <span>
              {eligible - after.late.length} of {eligible}
            </span>
          </div>
          <div className="lateclaim">
            <b>Held for {label}</b>
            <span>{plan.amounts[blocked - 1]} DEMO</span>
          </div>
          <div className="lateclaim">
            <b>Total held</b>
            <span>{units(after.held)} DEMO</span>
          </div>
          <button
            type="button"
            className="out"
            onClick={() => save("plan.json", plan)}
          >
            <Download size={15} /> Save this plan
          </button>
        </section>
      </div>
      <p className="walkboundary">
        With the build tools installed, run{" "}
        <code>npm run experiment -- --plan plan.json</code> on the local Stellar
        Merkle example. <a href="#policy">Try your own amounts</a>
      </p>
    </>
  );
}

function Inspect({ data }: { data: Data }) {
  const fifo = data.runs.find((r) => r.id === "fifo")!;
  return (
    <>
      <h1>Can you confirm the payout history?</h1>
      <p>
        Inspect the original Testnet receipts. The browser simulation in step 2
        runs separately.
      </p>
      <div className="walkgrid">
        <Verify data={data} />
        <section className="card decisioncard proofcard">
          <h2>FIFO receipts</h2>
          {fifo.steps.map((s, i) => (
            <div key={s.hash} className="lateclaim">
              <HorizonLink hash={s.hash} effects label={phase(s, i)} />
              <span>
                +
                {units(
                  s.transfers.reduce((sum, t) => sum + BigInt(t.amount), 0n),
                )}{" "}
                DEMO
              </span>
            </div>
          ))}
        </section>
      </div>
      <p className="walkboundary">
        After <code>npm ci</code>, run <code>npm run demo</code> to replay the
        signed archive offline. The successful replay still flags FIFO.
      </p>
    </>
  );
}

export function Walkthrough({
  data,
  stop,
  openExample,
}: {
  data: Data;
  stop: Stop;
  openExample?: () => void;
}) {
  const index = stops.findIndex(([key]) => key === stop);
  const next = stops[index + 1];
  return (
    <div className="walk">
      <div className="walkrail">
        <span>
          <Clock3 size={15} />{" "}
          <span className="walk-title">60-second review</span>
          <span className="walk-short">60s review</span>
          {!portable && (
            <a
              className="watchdemo"
              href="./demo/"
              target="_blank"
              rel="noreferrer"
              aria-label="Watch the 89-second demo in a new tab"
            >
              <CirclePlay size={16} /> Video · 1:29
            </a>
          )}
          <a className="walk-csv" href="#exports">
            <FileSpreadsheet size={16} />{" "}
            <span className="walk-title">Compare 100 payouts</span>
            <span className="walk-short">100 payouts</span>
          </a>
        </span>
        <div>
          {stops.map(([key, label], i) => (
            <a
              key={key}
              href={"#" + key}
              aria-current={key === stop ? "step" : undefined}
            >
              <i>{i + 1}</i>
              {label}
            </a>
          ))}
        </div>
      </div>
      {index === 0 ? (
        <CompareCalls data={data} />
      ) : index === 1 ? (
        <Simulation>
          <TryFix data={data} />
        </Simulation>
      ) : (
        <Inspect data={data} />
      )}
      {index === 2 && (
        <div className="walk-examples">
          <a
            className="diffnext"
            href="#diff"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey)
                openExample?.();
            }}
          >
            <span>
              <strong>Same total, different recipient</strong>
              Two local Soroban runs each paid 45 DEMO. See whose payment
              slipped past the cutoff.
            </span>
            <ArrowRight size={20} aria-hidden="true" />
          </a>
          <a className="diffnext" href="#schedules">
            <span>
              <strong>Four paid in each run. No overlap.</strong>
              Compare 70 local schedules. Two pay 220 DEMO to completely
              different groups.
            </span>
            <ArrowRight size={20} aria-hidden="true" />
          </a>
        </div>
      )}
      {index === 2 && <PullRequestProof />}
      <div className="walkbuttons">
        <a className="out" href={index ? "#" + stops[index - 1][0] : "#fifo"}>
          <ArrowLeft size={14} />
          {index ? "Back" : "Full report"}
        </a>
        {index === 2 && (
          <a className="caselaunch" href="#case">
            Open-source case
          </a>
        )}
        <a className="primary" href={next ? "#" + next[0] : "#evidence"}>
          {next ? next[1] : "All receipts"}
          <ArrowRight />
        </a>
      </div>
    </div>
  );
}
