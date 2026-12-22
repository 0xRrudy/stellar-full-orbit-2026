import { Activity, useEffect, useState, useRef } from "react";
import {
  FileInput,
  Download,
  FlaskConical,
  ArrowRight,
  AlertCircle,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import {
  reviewMatrix,
  byEligibility,
  matrixMarkdown,
  type Row,
  type Matrix,
} from "../engine/matrix";
import { useFileImport } from "./imports";
import { ImportNotice } from "./ImportNotice";
import { parseInput } from "../engine/input";
import { units } from "../engine/review";
import { roles } from "../engine/plan";
import queue from "../fixtures/recordings/queue.json";
import payrollCSV from "../fixtures/payroll.csv?raw";
import { Dispatch, ReferenceLink } from "./Dispatch";
import { CopyValue, short } from "./common";
import { readRecord } from "./records";
import "./lab.css";

const standard = { label: "Queue builds", matrix: reviewMatrix(queue) };
const labels = ["All 16", "Stellar example", "Grant rounds"];

// Defer the larger examples until the lab is opened. The portable build
// resolves the same resource from its embedded data, including offline.
export function Lab() {
  const [samples, setSamples] = useState<(typeof standard)[] | null>();
  useEffect(() => {
    if (samples !== undefined) return;
    const controller = new AbortController();
    readRecord("lab.json", controller.signal)
      .then((rows) => {
        const extra = labels.map((label, i) => ({
          label,
          matrix: reviewMatrix(rows[i]),
        }));
        if (
          !byEligibility(extra[0].matrix) ||
          !extra[1].matrix.dispatch ||
          extra[2].matrix.raw.builds[1].adapter !== "grants"
        )
          throw Error("Unexpected lab examples");
        if (!controller.signal.aborted) setSamples([standard, ...extra]);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSamples(null);
      });
    return () => controller.abort();
  }, [samples]);
  return (
    <ReviewWorkspace
      samples={samples ?? [standard]}
      loadingExamples={samples === undefined}
      retry={() => setSamples(undefined)}
    />
  );
}

function save(name: string, value: unknown) {
  const markdown = typeof value === "string";
  const url = URL.createObjectURL(
    new Blob([markdown ? value : JSON.stringify(value, null, 2) + "\n"], {
      type: name.endsWith(".csv")
        ? "text/csv"
        : markdown
          ? "text/markdown"
          : "application/json",
    }),
  );
  const link = document.createElement("a");
  link.download = name;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const format = (n: string | null) => (n === null ? "Unknown" : units(n));
function Badge({ value }: { value: string }) {
  return (
    <span
      className={
        "badge " +
        (value === "pass" ? "good" : value === "hold" ? "bad" : "neutral")
      }
    >
      <i />
      {value.toUpperCase()}
    </span>
  );
}
function traceLabel(index: number, row: Row) {
  const s = row.steps[1][index];
  return s.phase === "window"
    ? "Call " + (index + 1)
    : s.phase === "retry"
      ? "Retry"
      : "Repair " + (index - row.policy.deadline + 1);
}
function Detail({ row }: { row: Row }) {
  const { policy, candidate, base } = row;
  const deadline = policy.deadline - 1;
  const [idx, seek] = useState(deadline);
  const active = row.steps[1][idx];
  const baselineIndex =
    active.phase === "retry"
      ? row.steps[0].length - 1
      : Math.min(idx, row.steps[0].length - 2);
  const ref = row.steps[0][baselineIndex];
  const earlier = active.phase === "recovery" && baselineIndex < idx;
  const amount = (i: number) => active.balances[i];
  const blocked = roles.filter((_, i) => policy.blocked[i]).join(", ");
  const gaps = [...base.gaps, ...candidate.gaps];
  return (
    <section className="card labdetail">
      <div className="cardhead">
        <h2>{row.name}</h2>
        <Badge value={row.decision} />
      </div>
      <p>
        {policy.atomic ? "Atomic" : "Independent"} · Batch of {policy.batch} ·{" "}
        {blocked ? "Blocked " + blocked : "All eligible"}
      </p>
      <div className="labamount">
        <div>
          <small>Newly late at call {policy.deadline}</small>
          <strong
            className={
              row.newlyLate === null
                ? ""
                : row.newlyLate === "0"
                  ? "green"
                  : "red"
            }
          >
            {format(row.newlyLate)} {row.newlyLate !== null && <em>DEMO</em>}
          </strong>
        </div>
        <button onClick={() => seek(deadline)}>Jump to deadline</button>
      </div>
      <div className="stepstrip" aria-label="Inspect candidate call">
        {row.steps[1].map((s, n) => (
          <button
            key={n}
            title={traceLabel(n, row)}
            aria-label={traceLabel(n, row)}
            aria-pressed={idx === n}
            className={n === deadline ? "boundary" : ""}
            onClick={() => seek(n)}
          >
            {s.phase === "window" ? (
              n + 1
            ) : s.phase === "retry" ? (
              <RotateCcw size={14} aria-hidden="true" />
            ) : (
              "R" + (n - deadline)
            )}
          </button>
        ))}
      </div>
      <div className="timeline-label">
        <b>{traceLabel(idx, row)}</b>
        <span>
          Paid <b>{units(base.curve[baselineIndex])}</b>{" "}
          <ArrowRight size={14} /> <b>{units(candidate.curve[idx])}</b> DEMO
        </span>
      </div>
      {earlier && (
        <small>
          No further baseline repair calls. Showing its last pre-retry balances.
        </small>
      )}
      <div className="labtable">
        <table>
          <thead>
            <tr>
              <th>Claim</th>
              <th>Due</th>
              <th>Base</th>
              <th>New</th>
              <th>Deadline</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((role, i) => (
              <tr key={role}>
                <td>
                  <span className="avatar">{role}</span>
                </td>
                <td>{units(policy.amounts[i])}</td>
                <td>{units(ref.balances[i])}</td>
                <td>{units(amount(i))}</td>
                <td className={candidate.claims[i].late ? "red" : ""}>
                  {row.delta[i] === "excluded"
                    ? policy.atomic
                      ? "Grouped"
                      : "Blocked"
                    : row.delta[i] === "new"
                      ? "Newly late"
                      : row.delta[i]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="labfoot">
        <span>
          Held now <b>{units(active.reserve)}</b>
        </span>
        <span>
          Paid on retry <b>{units(candidate.retryAmount)}</b>
        </span>
      </div>
      {candidate.issues.length > 0 && (
        <div className="finding">
          <AlertCircle size={15} />
          {candidate.issues.join(" · ")}
        </div>
      )}
      {gaps.length > 0 && <p>Recheck · {gaps.join(" · ")}</p>}
    </section>
  );
}
function EligibilityMap({
  matrix,
  order,
  selected,
  select,
}: {
  matrix: Matrix;
  order: number[];
  selected: number;
  select: (index: number) => void;
}) {
  const mask = order.indexOf(selected);
  const current = matrix.cases[selected];
  const delayed = roles.filter((_, i) => current.delta[i] === "new");
  const single = order.filter(
    (_, m) =>
      m && !(m & (m - 1)) && matrix.cases[order[m]].delta.includes("new"),
  );
  const unknown = order.filter(
    (idx, m) => m && !(m & (m - 1)) && matrix.cases[idx].newlyLate === null,
  ).length;
  return (
    <section className="card labmap">
      <div className="cardhead">
        <h2>Who is blocked?</h2>
        <button onClick={() => select(order[0])}>Clear all</button>
      </div>
      <p>Toggle trustline authorization to select a recorded run.</p>
      <div className="rolebuttons">
        {roles.map((role, i) => (
          <button
            key={role}
            aria-label={"Block " + role}
            aria-pressed={current.policy.blocked[i]}
            onClick={() => select(order[mask ^ (1 << i)])}
          >
            <b>{role}</b>
            {current.policy.blocked[i] ? "Blocked" : "Eligible"}
          </button>
        ))}
      </div>
      <div className="mapresult" aria-live="polite">
        <strong>
          {current.newlyLate === null
            ? "Evidence incomplete"
            : delayed.length
              ? delayed.join(", ") +
                (delayed.length === 1 ? " misses" : " miss") +
                " the deadline"
              : "No newly late claims"}
        </strong>
        <span>
          {format(current.newlyLate)} {current.newlyLate !== null && "DEMO"}
        </span>
      </div>
      <div className="maplabels">
        <b>Blocked claims</b>
        <span>Newly late · DEMO</span>
      </div>
      <div className="maptiles">
        {order.map((index, bits) => {
          const row = matrix.cases[index];
          const label =
            roles.filter((_, bit) => bits & (1 << bit)).join("") || "None";
          return (
            <button
              key={bits}
              aria-pressed={selected === index}
              className={
                row.newlyLate === null
                  ? "neutral"
                  : row.newlyLate === "0"
                    ? "good"
                    : "bad"
              }
              onClick={() => select(index)}
            >
              <span>{label}</span>
              <b>{row.newlyLate === null ? "?" : format(row.newlyLate)}</b>
            </button>
          );
        })}
      </div>
      <p>
        {unknown
          ? single.length +
            " confirmed delays. Recheck " +
            unknown +
            " of the 4 single-recipient blocks."
          : single.length +
            " of 4 single-recipient blocks caused new delays."}{" "}
        Each tile represents one tested combination.
      </p>
    </section>
  );
}

function Results({ matrix }: { matrix: Matrix }) {
  const order = byEligibility(matrix);
  const [selected, select] = useState(order?.[1] ?? 0);
  return (
    <>
      <section className="modulebar">
        <Badge value={matrix.decision} />
        <strong>
          {matrix.regressions} of {matrix.cases.length} scenarios with new
          delays
          {matrix.cases.some((r) => r.newlyLate === null) &&
            " · some comparisons incomplete"}
        </strong>
        {matrix.dispatch && <ReferenceLink />}
        {matrix.raw.builds.slice(0, matrix.dispatch ? 1 : 2).map((b, i) => (
          <span key={i}>
            {matrix.dispatch ? "Shared WASM" : i ? "Candidate" : "Baseline"}{" "}
            <code title={b.sha256}>{short(b.sha256)}</code>
            <CopyValue value={b.sha256} label="Copy WASM hash" />
          </span>
        ))}
      </section>
      <div className="labgrid">
        {order ? (
          <EligibilityMap
            matrix={matrix}
            order={order}
            selected={selected}
            select={select}
          />
        ) : (
          <section className="card lablist">
            <div
              className={
                "labscroll" +
                (matrix.cases.some((r) => {
                  const i = r.policy.deadline - 1;
                  return [
                    r.base.curve[i],
                    r.candidate.curve[i],
                    r.newlyLate,
                  ].some((v) => format(v).length > 11);
                })
                  ? " longvalues"
                  : "")
              }
            >
              <div className="cardhead">
                <h2>Paired scenarios</h2>
                <span className="caps">DEMO</span>
              </div>
              <div className="labrow labtitle">
                <span>Scenario</span>
                <span>{matrix.dispatch ? "Tries" : "Calls"}</span>
                <span>Base</span>
                <span>New</span>
                <span>Newly late</span>
              </div>
              {matrix.cases.map((r, i) => {
                const due = r.policy.deadline - 1;
                return (
                  <button
                    className="labrow"
                    key={r.name}
                    onClick={() => {
                      select(i);
                      if (window.matchMedia("(max-width: 960px)").matches)
                        requestAnimationFrame(() =>
                          document
                            .querySelector(".labdetail")
                            ?.scrollIntoView({ block: "start" }),
                        );
                    }}
                    aria-pressed={i === selected}
                  >
                    <span>
                      <i className={r.decision} />
                      {r.name}
                    </span>
                    <span>
                      {r.policy.deadline}
                      <small className="rowunit">
                        {" "}
                        {matrix.dispatch
                          ? r.policy.deadline === 1
                            ? "try"
                            : "tries"
                          : r.policy.deadline === 1
                            ? "call"
                            : "calls"}
                      </small>
                    </span>
                    <span>
                      <small className="rowunit">Base </small>
                      {format(r.base.curve[due])}
                    </span>
                    <span>
                      <small className="rowunit">New </small>
                      {format(r.candidate.curve[due])}
                    </span>
                    <span
                      className={
                        r.newlyLate === "0"
                          ? "green"
                          : r.newlyLate === null
                            ? ""
                            : "red"
                      }
                    >
                      <small className="rowunit">Newly late </small>
                      {format(r.newlyLate)}
                    </span>
                  </button>
                );
              })}
            </div>
            <p>
              Select a row to inspect individual claims. Each scenario starts
              with a fresh reserve.
            </p>
          </section>
        )}
        {matrix.dispatch ? (
          <Dispatch row={matrix.cases[selected]} key={selected} />
        ) : (
          <Detail row={matrix.cases[selected]} key={selected} />
        )}
      </div>
    </>
  );
}
function ReviewWorkspace({
  samples,
  loadingExamples,
  retry,
}: {
  samples: (typeof standard)[];
  loadingExamples: boolean;
  retry: () => void;
}) {
  // The imported tab must keep its identity if examples arrive later.
  const [choice, choose] = useState<number | "import">(0);
  const [custom, setCustom] = useState<{
    label: string;
    matrix: Matrix;
  } | null>(null);
  const [revision, bump] = useState(0);
  const [error, report] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const source = choice === "import" ? custom! : samples[choice];
  const { open, cancel, loading } = useFileImport(
    2_000_000,
    "File exceeds 2 MB",
    (text, file) => {
      const matrix = reviewMatrix(parseInput(text));
      setCustom({ matrix, label: file.name });
      bump((v) => v + 1);
      choose("import");
      report("");
    },
    report,
  );
  const paused = loading || !!error;
  return (
    <div className="lab">
      <div className="headline">
        <div>
          <div className="kicker">
            <FlaskConical size={15} />
            Local replay · No file uploads
          </div>
          {source.matrix.dispatch ? (
            <>
              <h1>One contract, two retry policies</h1>
              <p>
                Both schedulers call the same Merkle distribution WASM. Only the
                order of claims changes.
              </p>
            </>
          ) : (
            <>
              <h1>Compare payout builds</h1>
              <p>
                Follow the same claims through two WASMs. Each row uses one
                policy for both builds.
              </p>
            </>
          )}
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept="application/json,.json"
          onChange={open}
        />
        <button className="primary" onClick={() => input.current?.click()}>
          <FileInput />
          Open local JSON
        </button>
      </div>
      {loadingExamples ? (
        <p role="status">Loading additional examples…</p>
      ) : (
        samples.length === 1 && (
          <p role="alert" className="laberror importnotice">
            <span>
              Additional examples unavailable. Queue builds and local file
              review are still available.
            </span>
            <button className="textbutton" onClick={retry}>
              Retry examples
            </button>
          </p>
        )
      )}
      <ImportNotice
        loading={loading}
        error={
          error &&
          "Could not open file. " + error + ". Previous inputs retained."
        }
        cancel={cancel}
        resume={() => report("")}
      />
      <div className="labcontrol">
        <div className="toggle">
          {[...samples, ...(custom ? [custom] : [])].map((v, i) => {
            const id = i === samples.length ? "import" : i;
            return (
              <button
                key={id}
                aria-pressed={id === choice}
                title={v.label}
                onClick={() => {
                  cancel();
                  choose(id);
                  report("");
                }}
              >
                {id === "import" ? "My file" : v.label}
              </button>
            );
          })}
        </div>
        {custom && (
          <button
            onClick={() => {
              cancel();
              if (choice === "import") choose(0);
              setCustom(null);
              report("");
            }}
          >
            Clear import
          </button>
        )}
        {source.matrix.dispatch && (
          <button onClick={() => save("payroll.csv", payrollCSV)}>
            <Download />
            Sample CSV
          </button>
        )}
        <button
          disabled={paused}
          onClick={() => save("policies.json", source.matrix.raw.scenarios)}
        >
          <Download />
          Policies
        </button>
        <button
          disabled={paused}
          onClick={() => save("recording.json", source.matrix.raw)}
        >
          <Download />
          Recording
        </button>
        <button
          disabled={paused}
          onClick={() => save("review.md", matrixMarkdown(source.matrix))}
        >
          <Download />
          Review
        </button>
      </div>
      {!paused && choice === "import" && (
        <p className="filename">
          Imported · <bdi>{source.label}</bdi>. Verdict recomputed from supplied
          observations. Run the host to verify the WASM files.
        </p>
      )}
      <Activity mode={paused ? "hidden" : "visible"}>
        <Results key={choice + "-" + revision} matrix={source.matrix} />
      </Activity>
      <details className="card labhelp">
        <summary>
          {source.matrix.dispatch
            ? "Test a payroll CSV or custom policy"
            : "Run your own comparison"}{" "}
          <ChevronDown size={18} />
        </summary>
        {source.matrix.dispatch ? (
          <>
            <p>
              Download the sample CSV. Enter test amounts for 4 to 24 rows in
              groups of four. You can delete every column except amount. Run
              locally in the project folder, then open each group-N.json file
              here. Reports retain amounts and row order.
            </p>
            <code>npm run payroll -- payroll.csv</code>
            <p>
              Run the pinned Stellar example with <b>npm run merkle</b>. To use
              different amounts or blocked recipients, download Policies, edit
              the JSON and run the command below. Keep four attempts, batch size
              one and independent claims. Open the new JSON here.
            </p>
            <code>npm run merkle -- policies.json</code>
            <p>
              These dispatchers were written for PayoutDiff. The example
              contract has no built-in payout scheduler.
            </p>
          </>
        ) : (
          <>
            <p>
              Download Policies and edit the amounts, blocked roles, batch size
              or deadline. From the repository root, run the command below with
              your compatible WASM files. Open the resulting JSON here. Files
              stay on this device.
            </p>
            <code>
              npm run gate -- base.wasm candidate.wasm policies.json{" "}
              {source.matrix.raw.builds[1].adapter}
            </code>
          </>
        )}
        <p>
          The pictured balances come from a local Stellar Asset Contract. The
          Evidence tab contains the separate Testnet record.
        </p>
      </details>
    </div>
  );
}
