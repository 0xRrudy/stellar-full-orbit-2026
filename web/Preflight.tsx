import { Activity, type CSSProperties, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  CircleCheck,
  CirclePause,
  Download,
  FileInput,
  ListChecks,
  Zap,
} from "lucide-react";
import type { Checks } from "../engine/report";
import { type Report } from "../engine/evidence";
import {
  checkHost,
  schedule,
  type Experiment,
  type HostComparison,
} from "../engine/experiment";
import {
  forecast,
  planFor,
  stress,
  states,
  validateSnapshot,
  type Snapshot,
} from "../engine/preflight";
import { useFileImport } from "./imports";
import { ImportNotice } from "./ImportNotice";
import { parseInput } from "../engine/input";
import { units } from "../engine/review";
import { Link, save } from "./common";
import "./preflight.css";
import proof from "../fixtures/bench/proof.json";

const recording = proof as HostComparison;

type Retry = Experiment["retries"];
const method = (n: Retry) =>
  n === "always"
    ? "Always retry"
    : n === 0
      ? "Move on"
      : n === 1
        ? "One retry"
        : n + " retries";
const label = (n: number, id: number) => (n === 4 ? "ABCD"[id - 1] : "#" + id);
const rowNames = (ids: number[], n: number) =>
  ids.length > 6
    ? ids.length + " claims"
    : ids.map((id) => label(n, id)).join(", ");

function Analysis({
  file,
  hash,
  paused,
}: {
  file: Snapshot;
  hash?: string;
  paused: boolean;
}) {
  const recorded = useMemo(() => checkHost(recording), []);
  const original = useMemo(() => planFor(file), [file]);
  const n = file.rows.length;
  const [attempts, allow] = useState(n);
  const [retry, setRetry] = useState<Retry>("always");
  const [extra, block] = useState<number | null>(null);
  const actual = { ...original, retries: retry, attempts };
  const risk = useMemo(
    () => stress({ ...original, retries: retry, attempts }),
    [original, retry, attempts],
  );
  const scenario = risk.trials.find((t) => t.row === extra);
  const spec = scenario ? { ...actual, blocked: scenario.blocked } : actual;
  const { result, budget, recommendation } = forecast(spec);
  const matches =
    hash &&
    (retry === 0 || retry === "always") &&
    file.code === "DEMO" &&
    JSON.stringify({ ...spec, retries: 0 }) === JSON.stringify(recording.spec);
  const { after, eligible } = result;
  const ready = n - original.blocked.length;
  const status =
    ready === n
      ? "All trustlines ready"
      : !ready
        ? "Recheck batch"
        : "Hold full batch";
  const selectors: Retry[] = ["always", 1, 0];
  if (budget.kind === "bounded" && budget.cap > 1)
    selectors.splice(1, 0, budget.cap);
  if (!selectors.includes(retry)) selectors.splice(1, 0, retry);
  const options = selectors.map((v) => ({
    policy: v,
    amount: units(
      (v === retry ? after : schedule({ ...spec, retries: v })).lateAmount,
    ),
  }));
  const order = after.order;
  const choose = (id: number | null) => {
    block(id);
    document.querySelector(".pfanchor")?.scrollIntoView({ block: "start" });
  };
  return (
    <>
      <div className="pfanchor">
        {scenario && (
          <div role="status" className="pfalert">
            <CirclePause />
            <span>
              Simulation only · Block {label(n, scenario.row)} for this trial.
              Recorded trustlines stay unchanged.
            </span>
            <button className="textbutton" onClick={() => choose(null)}>
              Clear trial
            </button>
          </div>
        )}
      </div>
      <div className="pfgrid">
        <section className="card pfrecipients">
          <div className="cardhead">
            <h2>Recipient check</h2>
            <span className={"badge " + (ready === n ? "good" : "bad")}>
              <i />
              {status}
            </span>
          </div>
          <div className="pfsummary">
            <b>
              {ready} of {n} ready
            </b>{" "}
            for {file.code} · ledger {file.ledger.toLocaleString("en-US")}
          </div>
          <div className="pftable claims">
            <table>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Due</th>
                  <th>Trustline</th>
                  <th>Simulation</th>
                </tr>
              </thead>
              <tbody>
                {file.rows.map((r, i) => (
                  <tr key={i} className={extra === i + 1 ? "trial" : ""}>
                    <td>
                      <b>{label(n, i + 1)}</b>
                    </td>
                    <td data-label="Due">{r.amount}</td>
                    <td
                      data-label="Trustline"
                      className={r.status === "ready" ? "green" : "red"}
                    >
                      {states[r.status]}
                    </td>
                    <td data-label="Simulation">
                      {extra === i + 1 ? (
                        <b className="red">Test refusal</b>
                      ) : r.status !== "ready" ? (
                        "Blocked"
                      ) : after.settled[i] ? (
                        <span className="green">On time</span>
                      ) : (
                        <b className="red">Late</b>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="pfsource">
            {hash ? (
              <>
                Enrollment <Link id={hash} />
              </>
            ) : (
              "Imported · verify against RPC"
            )}{" "}
            <span>
              Asset <Link id={file.assetId} kind="contract" />
            </span>
          </p>
          <p>
            {ready === n
              ? "All recipients had room for the planned amounts at this ledger."
              : "Keep blocked amounts reserved. Check authorization and available capacity before retrying."}{" "}
            Funding and settlement require separate checks.
          </p>
        </section>
        <section className="card pfbudget">
          <div className="cardhead">
            <h2>Retry policy</h2>
            <label>
              Attempts
              <select
                value={attempts}
                onChange={(e) => allow(Number(e.target.value))}
              >
                {[
                  ...new Set([
                    Math.max(1, n - 1),
                    n,
                    n + 1,
                    n + 2,
                    n + 4,
                    n + 8,
                  ]),
                ].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pfresult" aria-live="polite">
            <div>
              <span>Eligible amount late</span>
              <strong>
                {units(after.lateAmount)} <small>{file.code}</small>
              </strong>
            </div>
            <div>
              <span>Paid on time</span>
              <strong>
                {eligible ? eligible - after.late.length : "—"}{" "}
                <small>of {eligible}</small>
              </strong>
            </div>
          </div>
          <div
            className={
              "pfoptions" +
              (options.some((o) => o.amount.length > 7) ? " long-amounts" : "")
            }
          >
            {options.map(({ policy: v, amount }) => {
              return (
                <button
                  key={v}
                  aria-pressed={retry === v}
                  onClick={() => setRetry(v)}
                >
                  <span>{method(v)}</span>
                  <b className={amount === "0" ? "green" : "red"}>
                    {!eligible ? "No eligible rows" : amount + " late"}
                  </b>
                </button>
              );
            })}
          </div>
          <div className="pfpath" aria-label="Attempt order">
            {order.slice(0, 10).map((id, k) => (
              <span
                key={k}
                className={spec.blocked.includes(id + 1) ? "bad" : "good"}
              >
                {label(n, id + 1)}
              </span>
            ))}
            {order.length > 10 && <small>+{order.length - 10}</small>}
          </div>
          <p className="pftip">
            {budget.kind === "empty" ? (
              "No eligible rows. Check each trustline before proceeding."
            ) : budget.kind === "short" ? (
              "Even with no retries, allow at least " +
              budget.minimum +
              " attempts."
            ) : budget.kind === "unbounded" ? (
              "No blocked row precedes a ready one. Every supported retry policy fits."
            ) : budget.cap === 0 ? (
              <>
                To pay everyone eligible in {attempts} attempts,{" "}
                <b>move on immediately</b> after a refusal.
              </>
            ) : (
              <>
                To pay every eligible row in {attempts} attempts, allow{" "}
                <b>
                  at most {budget.cap} extra{" "}
                  {budget.cap === 1 ? "retry" : "retries"}
                </b>{" "}
                per refusal
                {budget.cap === 8 ? " among the supported settings" : ""}.
              </>
            )}
          </p>
          <div className="pfactions">
            {recommendation && after.late.length > 0 ? (
              <button
                className="textbutton pfapply"
                onClick={() => setRetry(recommendation.retries)}
              >
                <CircleCheck />{" "}
                {recommendation.retries === 0
                  ? "Move on after refusal"
                  : "Use " + method(recommendation.retries).toLowerCase()}
              </button>
            ) : (
              <span>
                {eligible
                  ? after.late.length
                    ? "Cutoff too short"
                    : "All eligible rows on time"
                  : "Recheck required"}
              </span>
            )}
            <button
              className="textbutton pfdownload"
              disabled={paused}
              onClick={() => save("plan.json", spec)}
            >
              <Download /> Save selected plan
            </button>
          </div>
        </section>
      </div>
      {matches && (
        <section className="pfproof">
          <CircleCheck />
          <div>
            <strong>
              Local Merkle replay · {units(recorded.before.lateAmount)} →{" "}
              {units(recorded.after.lateAmount)} DEMO late
            </strong>
            <p>
              Same contract, same four attempts. Always retry → move on. Both
              runs settled once. Rebuild with <code>npm run prove</code>.
            </p>
          </div>
          <button
            className="textbutton"
            disabled={paused}
            onClick={() => save("run-4.json", recording)}
          >
            <Download /> Host record
          </button>
        </section>
      )}
      <section className="card pfstress">
        <div className="cardhead">
          <h2>
            <Zap /> What if one more payment fails?
          </h2>
          <span className="caps">Independent trials</span>
        </div>
        <p>
          Block one ready row at a time. See how much would be late for everyone
          else under the selected policy.
        </p>
        <div
          className={
            "pftrials" +
            (risk.trials.some((t) => units(t.amount).length > 7)
              ? " long-amounts"
              : "")
          }
          style={
            { "--columns": Math.min(4, Math.max(1, ready)) } as CSSProperties
          }
        >
          {risk.trials.map((t) => (
            <button
              key={t.row}
              aria-pressed={extra === t.row}
              onClick={() => choose(t.row)}
            >
              <span>
                Block {label(n, t.row)} <ArrowRight />
              </span>
              <strong className={t.amount === "0" ? "green" : "red"}>
                {t.eligible
                  ? units(t.amount) + " " + file.code
                  : "No eligible rows"}
              </strong>
              <small>
                {!t.eligible
                  ? "Recheck"
                  : !t.late.length
                    ? "No delay"
                    : rowNames(t.late, n) + " late"}
              </small>
            </button>
          ))}
        </div>
        <p>
          {!ready ? (
            "No ready rows to test."
          ) : risk.worst ? (
            <>
              <b>
                {risk.affected} of {ready} trials
              </b>{" "}
              leave eligible claims late. The largest delay occurs when{" "}
              {label(n, risk.worst.row)} is blocked. Select a trial to replay
              it.
            </>
          ) : (
            "No trial leaves a remaining eligible claim late. Cases without eligible rows are inconclusive."
          )}
        </p>
      </section>
    </>
  );
}

export function Preflight({ data }: { data: Report & { checks: Checks } }) {
  const [which, pick] = useState<keyof Checks | "import">("fifo");
  const [custom, setCustom] = useState<{ file: Snapshot; name: string }>();
  const [error, notify] = useState("");
  const [revision, restart] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const choose = (id: typeof which) => {
    cancel();
    notify("");
    pick(id);
    restart((r) => r + 1);
  };
  const {
    open: load,
    cancel,
    loading,
  } = useFileImport(
    65536,
    "File exceeds 64 KiB",
    (text, file) => {
      const snapshot = validateSnapshot(parseInput(text));
      setCustom({ file: snapshot, name: file.name });
      choose("import");
    },
    () =>
      notify(
        "Choose a UTF-8 preflight.json file up to 64 KiB from the CLI. Previous results retained.",
      ),
  );
  const paused = loading || !!error;
  return (
    <div className="preflight">
      <div className="headline">
        <div>
          <div className="kicker">
            <ListChecks size={16} />
            {which === "import"
              ? "Imported snapshot"
              : "Recorded Testnet trustlines"}{" "}
            · Simulated attempts
          </div>
          <h1>Can this batch clear on time?</h1>
          <p>
            Check who can receive the asset, then test how a refusal affects
            everyone else.
          </p>
        </div>
        <input type="file" hidden accept=".json" ref={input} onChange={load} />
        <button className="primary" onClick={() => input.current?.click()}>
          <FileInput /> Open preflight JSON
        </button>
      </div>
      <ImportNotice
        loading={loading}
        error={error}
        cancel={cancel}
        resume={() => notify("")}
      />
      <div className="pfcontrols">
        <div className="toggle">
          {(["fifo", "healthy", "import"] as const).map(
            (id) =>
              (id !== "import" || custom) && (
                <button
                  key={id}
                  aria-pressed={which === id}
                  onClick={() => choose(id)}
                >
                  {
                    {
                      fifo: "Blocked first",
                      healthy: "All ready",
                      import: "Imported",
                    }[id]
                  }
                </button>
              ),
          )}
        </div>
        {custom && (
          <button
            className="textbutton"
            onClick={() => {
              cancel();
              if (which === "import") choose("fifo");
              setCustom(undefined);
              notify("");
            }}
          >
            Clear import
          </button>
        )}
        <a
          href="#check-file"
          onClick={(e) => {
            e.preventDefault();
            const d =
              document.querySelector<HTMLDetailsElement>("#check-file")!;
            d.open = true;
            d.scrollIntoView();
            d.querySelector("summary")?.focus();
          }}
          className="textbutton"
        >
          Check your CSV <ArrowRight />
        </a>
      </div>
      <Activity mode={paused ? "hidden" : "visible"}>
        {which === "import" && (
          <p className="importsource">
            Loaded · <bdi>{custom!.name}</bdi>
          </p>
        )}
        <Analysis
          key={revision}
          paused={paused}
          file={which === "import" ? custom!.file : data.checks[which]}
          hash={
            which === "import"
              ? undefined
              : data.runs.find((r) => r.id === which)!.setup.enroll.hash
          }
        />
      </Activity>
      <details id="check-file" className="card labhelp">
        <summary>Check your CSV and replay a plan</summary>
        <p>
          After npm ci, run this in the repository to read current public
          Testnet trustlines for the four example accounts. The accounts were
          repaired after the recorded delay. Open the resulting preflight.json
          here.
        </p>
        <code>npm run preflight -- --live-testnet</code>
        <p>
          For a custom file use synthetic Testnet accounts only. The CLI sends
          public account and asset keys to Stellar RPC. Amounts and contact
          fields stay local. The report retains amounts, row order and status.
        </p>
        <code>
          npm run preflight -- --live-testnet --csv example.csv --asset
          CODE:ISSUER
        </code>
        <p>
          Save a selected plan to test its scheduling assumptions in the local
          Soroban host. It uses mock DEMO balances and maps blocked rows to
          refused claims. No real payout occurs.
        </p>
        <code>npm run experiment -- --plan plan.json</code>
      </details>
    </div>
  );
}
