import { useMemo, useRef, useState } from "react";
import {
  Download,
  FileInput,
  SlidersHorizontal,
  ArrowRight,
  ArrowDownToLine,
} from "lucide-react";
import {
  checkHost,
  experiment,
  sample,
  type Experiment,
  type HostComparison,
} from "../engine/experiment";
import { useFileImport } from "./imports";
import { ImportNotice } from "./ImportNotice";
import { parseInput } from "../engine/input";
import { readAmounts } from "../engine/payroll";
import { units } from "../engine/review";
import { save, short } from "./common";
import alternate from "../fixtures/second-row.csv?raw";
import small from "../fixtures/bench/run-10.json";
import medium from "../fixtures/bench/run-100.json";
import large from "../fixtures/bench/run-1000.json";
import "./policy.css";

const benchmarks: HostComparison[] = [small, medium, large] as HostComparison[];
const view = (n: number) => n.toLocaleString("en-US");
const name = (i: number, n: number) => (n === 4 ? "ABCD"[i] : "#" + (i + 1));
const specFields = (spec: Experiment) => ({
  amounts: spec.amounts.join(", "),
  blocked: spec.blocked.join(", "),
  attempts: String(spec.attempts),
  retries: String(spec.retries),
});
type Fields = ReturnType<typeof specFields>;
function parse(fields: Fields) {
  const rows = (s: string) =>
    s
      .trim()
      .split(/[,\n]/)
      .map((s) => s.trim());
  const integer = (s: string) =>
    /^(0|[1-9]\d{0,3})$/.test(s) ? Number(s) : NaN;
  const spec: Experiment = {
    amounts: rows(fields.amounts),
    blocked: fields.blocked.trim() ? rows(fields.blocked).map(integer) : [],
    retries: fields.retries === "always" ? "always" : integer(fields.retries),
    attempts: integer(fields.attempts),
  };
  return { spec, result: experiment(spec) };
}
function validate(fields: Fields) {
  try {
    return parse(fields);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invalid policy" };
  }
}
function Outcome({ spec, result }: ReturnType<typeof parse>) {
  const n = spec.amounts.length;
  const fixed = result.after;
  const label =
    spec.retries === "always"
      ? "Always retry"
      : spec.retries === 0
        ? "Move on immediately"
        : "Retry up to " + spec.retries + " extra";
  return (
    <section className="card simout">
      <div className="cardhead">
        <h2>At the cutoff</h2>
        <span
          className={
            "badge " +
            (!result.eligible ? "neutral" : fixed.late.length ? "bad" : "good")
          }
        >
          <i />
          {result.eligible
            ? fixed.decision.toUpperCase()
            : "NO ELIGIBLE CLAIMS"}
        </span>
      </div>
      <div className="saved" aria-live="polite">
        <div>
          <small>Still late</small>
          <strong className={fixed.late.length ? "outstanding" : ""}>
            {units(fixed.lateAmount)} <em>DEMO</em>
          </strong>
        </div>
        <div>
          <small>Delay avoided</small>
          <strong>
            {units(result.avoided)} <em>DEMO</em>
          </strong>
        </div>
        <div>
          <small>Eligible paid on time</small>
          <strong>
            {result.eligible - fixed.late.length} <em>of {result.eligible}</em>
          </strong>
        </div>
      </div>
      <p className="blockednow">
        <b>Blocked</b>{" "}
        {spec.blocked.length
          ? spec.blocked
              .slice(0, 4)
              .map(
                (row) =>
                  "Row " +
                  row +
                  (n === 4 ? " (" + name(row - 1, n) + ")" : "") +
                  " · " +
                  spec.amounts[row - 1] +
                  " DEMO",
              )
              .join(", ")
          : "None"}
        {spec.blocked.length > 4
          ? " + " + (spec.blocked.length - 4) + " more"
          : ""}
        {spec.blocked.length > 0 && <span>Excluded from the late amount</span>}
      </p>
      {[result.before, result.after].map((r, i) => {
        const ratio = result.eligible
          ? (result.eligible - r.late.length) / result.eligible
          : 0;
        return (
          <div className="policyline" key={i}>
            <div>
              <b>{i ? "Proposed · " + label : "Before · always retry"}</b>
              <strong>{units(r.lateAmount)} DEMO late</strong>
            </div>
            <div className="delaybar">
              <span style={{ width: ratio * 100 + "%" }} />
            </div>
            <small>
              {r.late.length} late · {r.repeated} repeated attempts ·{" "}
              {units(r.held)} DEMO held
            </small>
            <div
              className="attemptpath"
              aria-label={i ? "Proposed attempts" : "Original attempts"}
            >
              {r.order.slice(0, 10).map((id, k) => (
                <span
                  key={k}
                  className={spec.blocked.includes(id + 1) ? "bad" : "good"}
                  title={"Attempt " + (k + 1)}
                >
                  {name(id, n)}
                </span>
              ))}
              {r.order.length > 10 && (
                <small>+{r.order.length - 10} more</small>
              )}
            </div>
          </div>
        );
      })}
      <div className="recommendation">
        <b>
          {result.firstChange
            ? "First change at attempt " + result.firstChange
            : "Same attempt order"}
        </b>
        <p>{result.note}</p>
      </div>
      <details>
        <summary>Inspect all {n} claims</summary>
        <div className="tablebox claims">
          <table>
            <thead>
              <tr>
                <th>Row</th>
                <th>Due</th>
                <th>Before</th>
                <th>Proposed</th>
              </tr>
            </thead>
            <tbody>
              {spec.amounts.map((v, i) => (
                <tr key={i}>
                  <td>{name(i, n)}</td>
                  <td data-label="Due">{v}</td>
                  {[result.before, result.after].map((r, j) => (
                    <td key={j} data-label={j ? "Proposed" : "Before"}>
                      {spec.blocked.includes(i + 1)
                        ? "Blocked"
                        : r.settled[i]
                          ? "Paid"
                          : "Late"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function HostTable({
  rows,
  load,
}: {
  rows: HostComparison[];
  load: (s: Experiment) => void;
}) {
  const results = useMemo(() => rows.map(checkHost), [rows]);
  return (
    <section className="card hostcard">
      <div className="cardhead">
        <h2>
          {rows === benchmarks
            ? "Measured on the Soroban host"
            : "Imported host measurements"}
        </h2>
        <span className="caps">Local WASM</span>
      </div>
      <p>
        {rows === benchmarks
          ? "Recorded runs with one blocked first row, one DEMO per person and one attempt per row. Each size uses a single Merkle distribution per policy."
          : "The supplied orders and settlement flags agree with the browser scheduler. Rebuild the contract to verify the supplied data."}
      </p>
      <div className="tablebox">
        <table className="records" role="table">
          <thead>
            <tr role="row">
              <th>Recipients</th>
              <th>On time</th>
              <th>CPU to cutoff</th>
              <th>CPU through retry</th>
              <th>Elapsed · ms</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const result = results[i];
              const [a, b] = r.readings;
              const cpu = (s: typeof a) =>
                view(s.cpu.reduce((u, v) => u + v, 0));
              return (
                <tr role="row" key={r.spec.amounts.length}>
                  <td role="cell" data-label="Recipients">
                    <button className="textbutton" onClick={() => load(r.spec)}>
                      {view(r.spec.amounts.length)} <ArrowRight />
                    </button>
                  </td>
                  <td role="cell" data-label="On time">
                    {result.eligible - result.before.late.length} →{" "}
                    {result.eligible - result.after.late.length}
                  </td>
                  <td role="cell" data-label="CPU to cutoff">
                    {view(a.cpu[0])} → {view(b.cpu[0])}
                  </td>
                  <td role="cell" data-label="CPU through retry">
                    {cpu(a)} → {cpu(b)}
                  </td>
                  <td role="cell" data-label="Elapsed · ms">
                    {view(a.totalMs)} → {view(b.totalMs)}
                  </td>
                  <td role="cell" data-label="Source">
                    <button
                      title={r.sha256}
                      aria-label={
                        "Download " +
                        r.spec.amounts.length +
                        " recipient measurements"
                      }
                      className="icon"
                      onClick={() =>
                        save("run-" + r.spec.amounts.length + ".json", r)
                      }
                    >
                      <Download />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Always retry → proposed. CPU is the SDK instruction estimate. Full runs
        include settlement after repair and a rejected duplicate. Elapsed time
        includes local checks and excludes setup. No network fees. WASM{" "}
        <code title={rows[0].sha256}>{short(rows[0].sha256)}</code>
      </p>
    </section>
  );
}

export function PolicyLab() {
  const [fields, edit] = useState(() => specFields(sample(4)));
  const [message, say] = useState("");
  const [source, identify] = useState("");
  const [csv, showCSV] = useState(false);
  const [host, showHost] = useState<HostComparison | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const current = useMemo(() => validate(fields), [fields]);
  const apply = (spec: Experiment, record: HostComparison | null = null) => {
    cancel();
    edit(specFields(spec));
    identify("");
    showCSV(false);
    showHost(record);
    say("");
  };
  const set = (key: keyof Fields, value: string) => {
    cancel();
    edit({ ...fields, [key]: value });
    identify("");
    showCSV(false);
    say("");
    showHost(null);
  };
  const {
    open: load,
    cancel,
    loading,
  } = useFileImport(
    262144,
    "Choose a file up to 256 KiB",
    (text, file) => {
      if (file.name.toLowerCase().endsWith(".csv")) {
        const amounts = readAmounts(text);
        const spec = {
          amounts,
          blocked: [1],
          attempts: amounts.length,
          retries: 0,
        };
        experiment(spec);
        apply(spec);
        showCSV(true);
      } else {
        const data = parseInput(text);
        if (data?.format === "payoutdiff.experiment.v1") {
          checkHost(data);
          apply(data.spec, data);
        } else {
          if (
            !data ||
            Object.keys(data).sort().join() !==
              "amounts,attempts,blocked,retries"
          )
            throw Error("Use an experiment plan or host result");
          experiment(data);
          apply(data);
        }
      }
      identify(file.name);
    },
    say,
  );
  const paused = loading || !!message;
  return (
    <div className="sim">
      <div className="headline">
        <div>
          <div className="kicker">
            <SlidersHorizontal size={15} />
            Browser simulation · No network calls
          </div>
          <h1>Try a retry policy</h1>
          <p>
            Run the Rust scheduler in your browser. The separate host results
            below use the Stellar contract.
          </p>
        </div>
        <input
          hidden
          type="file"
          ref={picker}
          accept=".csv,.json"
          onChange={load}
        />
        <button className="primary" onClick={() => picker.current?.click()}>
          <FileInput /> Open CSV, plan or run
        </button>
      </div>
      <ImportNotice
        loading={loading}
        error={message && message + ". Previous inputs retained."}
        cancel={cancel}
        resume={() => say("")}
      />
      {!paused && source && (
        <p className="importsource">
          Loaded · <bdi>{source}</bdi>
        </p>
      )}
      <div className="simgrid">
        <section className="card simcontrols">
          <div className="cardhead">
            <h2>Distribution</h2>
            <button className="textbutton" onClick={() => apply(sample(4))}>
              Reset
            </button>
          </div>
          <p>Sample size</p>
          <div className="toggle">
            {[4, 10, 100, 1000].map((n) => (
              <button
                key={n}
                aria-label={"Load " + n + " recipients"}
                onClick={() => apply(sample(n))}
              >
                {view(n)}
              </button>
            ))}
          </div>
          <button
            className="textbutton secondrow"
            onClick={() =>
              apply({
                amounts: readAmounts(alternate),
                blocked: [2],
                attempts: 4,
                retries: 1,
              })
            }
          >
            Try decimal amounts · B blocked
          </button>
          {csv && !paused && (
            <p className="csvhint" role="status">
              CSV loaded. Only amounts were imported. The simulation starts with
              row 1 blocked. Edit Blocked rows below to change it.
            </p>
          )}
          <label>
            Amounts in DEMO
            <textarea
              value={fields.amounts}
              rows={2}
              onChange={(e) => set("amounts", e.target.value)}
            />
          </label>
          <small>One per row or comma-separated. Use test amounts only.</small>
          <label>
            Blocked rows
            <input
              type="text"
              value={fields.blocked}
              placeholder="None"
              onPaste={(e) => {
                // A text input normally joins pasted lines, turning rows 1 and 3 into 13.
                const text = e.clipboardData.getData("text/plain");
                if (!/[\r\n\t]/.test(text)) return;
                e.preventDefault();
                const input = e.currentTarget;
                input.setRangeText(
                  text.trim().replace(/\r\n?|\n|\t/g, ", "),
                  input.selectionStart ?? 0,
                  input.selectionEnd ?? 0,
                  "end",
                );
                set("blocked", input.value);
              }}
              onChange={(e) => set("blocked", e.target.value)}
            />
          </label>
          <small>Rows start at 1. For example, 1, 3 blocks A and C.</small>
          <div className="siminputs">
            <label>
              Attempt cutoff
              <input
                type="number"
                min={1}
                max={4000}
                value={fields.attempts}
                onChange={(e) => set("attempts", e.target.value)}
              />
            </label>
            <label>
              Extra retries
              <select
                value={fields.retries}
                onChange={(e) => set("retries", e.target.value)}
              >
                {["0", "1", "2", "3", "4", "5", "6", "7", "8", "always"].map(
                  (v) => (
                    <option value={v} key={v}>
                      {v === "0"
                        ? "0 · move on"
                        : v === "always"
                          ? "Always"
                          : v}
                    </option>
                  ),
                )}
              </select>
            </label>
          </div>
          <small>
            After the selected retries, move to the next unpaid row. Blocked
            claims remain owed.
          </small>
          <button
            className="textbutton saveplan"
            disabled={paused || "error" in current}
            onClick={() => {
              "spec" in current && save("plan.json", current.spec);
            }}
          >
            <ArrowDownToLine />
            Download plan
          </button>
        </section>
        {paused ? null : "error" in current ? (
          <section role="alert" className="card simout">
            <h2>Check the inputs</h2>
            <p>{current.error}</p>
          </section>
        ) : (
          <Outcome {...current} />
        )}
      </div>
      {!paused && host && (
        <HostTable rows={[host]} load={(spec) => apply(spec, host)} />
      )}
      <HostTable rows={benchmarks} load={(spec) => apply(spec)} />
      <details className="card labhelp">
        <summary>Verify your plan with the contract</summary>
        <p>
          Download the plan and run this in a checkout with the local build
          prerequisites. Open the resulting run-N.json here. Only amounts and
          row order are taken from CSV files. The two modes use the same Rust
          scheduler.
        </p>
        <code>npm run experiment -- --plan plan.json</code>
      </details>
    </div>
  );
}
