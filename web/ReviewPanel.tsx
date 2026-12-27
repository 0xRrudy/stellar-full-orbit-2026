import { Correction, Costs } from "./Correction";
import { labels, type Page, Link } from "./common";
import { Chart } from "./Chart";
import { Ledger, Claim } from "./Ledger";
import { plan } from "../engine/plan";
import { compare, units } from "../engine/review";
import { type Report } from "../engine/evidence";
import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowLeft,
  Box,
  ChevronRight,
  CircleCheck,
  CirclePause,
  Clock3,
  PlayCircle,
  GitCompareArrows,
  GitPullRequest,
  Coins,
  FileSpreadsheet,
  Info,
  ShieldCheck,
  UsersRound,
  Wallet,
  RotateCcw,
} from "lucide-react";

function Metric({
  label,
  icon,
  value,
  detail,
  tone = "",
}: {
  label: string;
  icon: ReactNode;
  value: ReactNode;
  detail: string;
  tone?: string;
}) {
  return (
    <section className="metric">
      <div>
        {icon}
        {label}
      </div>
      <strong className={tone}>{value}</strong>
      <small>{detail}</small>
    </section>
  );
}
function Amount({ v }: { v: string }) {
  return (
    <>
      {units(v)} <em>DEMO</em>
    </>
  );
}

export function Panel({
  data,
  id,
  go,
}: {
  data: Report;
  id: Exclude<Page, "evidence" | "lab" | "policy" | "preflight">;
  go: (p: Page) => void;
}) {
  const [recovery, setRecovery] = useState(false);
  const [selected, open] = useState<number | null>(null);
  const run = data.runs.find((r) => r.id === id)!;
  const base = id === "fifo" || id === "split" ? data.runs[0] : undefined;
  const delta = base && compare(base, run);
  const hold = run.verdict === "hold";
  const required = run.claims.filter((c) => c.required);
  const late = required.filter((c) => c.late);
  const settled = run.claims.filter((c) => c.settled).length;
  const heading = recovery
    ? "All four claims are now paid."
    : {
        fifo: "Four calls succeeded. Three claims were late.",
        split: "The smaller batch still met the deadline.",
        atomic: "The batch waited as a group.",
        healthy: "All four claims cleared on the first call.",
      }[id];
  const subtitle = recovery
    ? "A’s trustline was restored after call 4. The original deadline decision stays in effect."
    : {
        fifo: "A could not receive DEMO. FIFO stopped at A, leaving B, C and D waiting for 90 DEMO.",
        split:
          "A could not receive DEMO. Processing one claim per call still paid B, C and D on time.",
        atomic:
          "This policy requires all payments in one transaction. A could not receive DEMO until repair.",
        healthy:
          "All four recipients had authorized trustlines. Each received exactly the amount owed.",
      }[id];
  const insight = recovery
    ? "The retry transferred 0 DEMO. Each claim settled exactly once."
    : {
        fifo: "All four calls succeeded on Stellar. The queue stopped at A each time, leaving 90 DEMO owed to eligible recipients.",
        split:
          "A check after just one call would flag a delay. The fourth call paid D, completing every eligible claim on time.",
        atomic:
          "No partial payments occurred. Restoring A’s trustline let all four claims settle in one transaction.",
        healthy:
          "The same queue paid everyone when all trustlines were authorized. Three more calls and a retry moved no funds.",
      }[id];
  return (
    <>
      <div className="headline">
        <div>
          <div className="kicker">
            <span className={"verdict " + (hold ? "bad" : "good")}>
              {hold ? <CirclePause /> : <CircleCheck />}
              {hold ? "Hold release" : "Meets policy"}
            </span>
            <span>
              {id === "atomic" ? "Atomic group" : "Independent payouts"}
            </span>
            <i />
            4-call deadline
          </div>
          <h1>{heading}</h1>
          <p>{subtitle}</p>
        </div>
        <div
          className={id === "fifo" ? "queueactions withcase" : "queueactions"}
        >
          {id === "fifo" && (
            <div className="traceLinks">
              <a className="caselaunch" href="#case">
                <GitPullRequest size={16} /> Open-source case
              </a>
              <a className="caselaunch" href="#diff">
                <GitCompareArrows size={16} /> Compare traces
              </a>
              <a className="caselaunch" href="#schedules">
                <GitCompareArrows size={16} /> 70 schedules
              </a>
              <a className="caselaunch" href="#exports">
                <FileSpreadsheet size={16} /> SDP exports
              </a>
            </div>
          )}
          {id === "fifo" && (
            <a className="guideopen" href="#review">
              <PlayCircle size={16} />
              60-second review
            </a>
          )}
          {plan[id].frozen ? (
            <button className="primary" onClick={() => setRecovery(!recovery)}>
              {recovery ? (
                <>
                  <ArrowLeft /> Back to deadline
                </>
              ) : (
                <>
                  View recovery <ArrowRight />
                </>
              )}
            </button>
          ) : (
            <button className="primary" onClick={() => go("evidence")}>
              Inspect evidence <ArrowRight />
            </button>
          )}
        </div>
      </div>
      <div className="card metrics">
        {recovery ? (
          <>
            <Metric
              label="Settled claims"
              icon={<UsersRound />}
              value={settled + " / 4"}
              detail="After trustline repair"
              tone="green"
            />
            <Metric
              label="Total paid"
              icon={<Coins />}
              value={<Amount v={run.curve.at(-2)!} />}
              detail="Across all four claims"
            />
            <Metric
              label="Still owed"
              icon={<Wallet />}
              value={<Amount v={run.steps.at(-2)!.reserve} />}
              detail="Backed by the reserve"
            />
            <Metric
              label="Paid again"
              icon={<RotateCcw />}
              value={<Amount v={run.retryAmount} />}
              detail="One additional retry"
            />
          </>
        ) : (
          <>
            <Metric
              label={id === "atomic" ? "Group paid" : "Eligible claims paid"}
              icon={<UsersRound />}
              value={
                <>
                  {base && (
                    <>
                      <span className="from">
                        {base.claims.filter((c) => c.onTime).length}/3
                      </span>
                      <ArrowRight />
                    </>
                  )}
                  <span className={hold ? "red" : "green"}>
                    {id === "atomic"
                      ? "0/4"
                      : required.length - late.length + "/" + required.length}
                  </span>
                </>
              }
              detail={base ? "Baseline to candidate" : "By the fourth call"}
            />
            <Metric
              label={base ? "Newly delayed" : "Paid by deadline"}
              icon={<Clock3 />}
              value={<Amount v={delta?.newlyLate ?? run.curve[3]} />}
              tone={hold ? "red" : ""}
              detail={
                hold
                  ? "Claims " + late.map((c) => c.role).join(", ")
                  : id === "atomic"
                    ? "Group held together"
                    : base
                      ? "No additional delays"
                      : "Full amount delivered"
              }
            />
            <Metric
              label="Held at deadline"
              icon={<Wallet />}
              value={<Amount v={run.held} />}
              detail={
                hold
                  ? "10 ineligible · 90 late"
                  : id === "atomic"
                    ? "All claims remain open"
                    : id === "healthy"
                      ? "No claims outstanding"
                      : "Reserved for claim A"
              }
            />
            <Metric
              label="Successful calls"
              icon={<Box />}
              value={
                <>
                  4<span className="outof"> / 4</span>
                </>
              }
              detail="Confirmed on Testnet"
            />
          </>
        )}
      </div>
      <div className="grid">
        <Ledger
          run={run}
          base={base}
          open={open}
          recovery={recovery}
          setRecovery={setRecovery}
        />
        <Chart
          key={String(recovery)}
          run={run}
          base={base}
          recovery={recovery}
        />
      </div>
      <div className="explain">
        <div className="bulb">
          <Info />
        </div>
        <div>
          <h3>
            {recovery
              ? "Recovery check"
              : hold
                ? "Why the release is on hold"
                : "Why the check passed"}
          </h3>
          <p>{insight}</p>
        </div>
        <button onClick={() => go(id === "fifo" ? "preflight" : "evidence")}>
          {id === "fifo" ? "Check before payout" : "Inspect evidence"}{" "}
          <ChevronRight />
        </button>
      </div>
      {id === "fifo" && (
        <Correction
          before={run}
          after={data.runs[0]}
          simulate={() => go("policy")}
        />
      )}
      <Costs runs={data.runs} />
      <div className="source">
        <span>
          <Box />
          {labels[id]} contract <Link id={run.vault} kind="contract" />
        </span>
        <span>
          <ShieldCheck /> Testnet evidence · {data.count} transactions
        </span>
      </div>
      {selected !== null && (
        <Claim
          run={run}
          base={base}
          index={selected}
          close={() => open(null)}
        />
      )}
    </>
  );
}
