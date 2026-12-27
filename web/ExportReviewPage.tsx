import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  FileInput,
  RotateCcw,
} from "lucide-react";
import {
  compareExports,
  readRoster,
  readSnapshot,
  statusCsv,
  statusSummary,
  reviewSteps,
  scopeText,
  exportLimit,
  boundary,
  type Roster,
  type Snapshot,
  type ExportReview,
} from "../engine/exports";
import { downloadText } from "./common";
import { useFileImport } from "./imports";
import { readRecord } from "./records";
import "./exports.css";

const samples = [
  "instructions",
  "base",
  "change",
  "repair",
  "reordered",
  "filtered",
  "sample-instructions",
  "sample-base",
  "sample-change",
  "canceled",
] as const;
type Samples = Record<(typeof samples)[number], string>;
const comparisons = [
  ["base", "change"],
  ["change", "repair"],
  ["base", "reordered"],
  ["base", "filtered"],
  ["sample-base", "sample-change"],
  ["change", "canceled"],
] as const;
const labels = ["Instructions", "Baseline export", "Candidate export"];
const source =
  "https://github.com/stellar/stellar-disbursement-platform-backend/blob/17660115b515ea2a33168afbb7bedd402bb25729/internal/serve/httphandler/export_handler.go#L87-L142";
function Report({ r }: { r: ExportReview }) {
  const steps = reviewSteps(r);
  const focus = r.rows.filter(
    (row) => row.after !== "SUCCESS" || row.before !== row.after,
  );
  const [all, showAll] = useState(!focus.length || r.rows.length <= 6);
  const [page, go] = useState(0);
  const shown = all ? r.rows : focus;
  const visible = shown.slice(page * 10, page * 10 + 10);
  const [left, right] = r.scope;
  const same = left.exported === right.exported && left.direct === right.direct;
  return (
    <section className="exreport" aria-label="Comparison result">
      <div className="exstats" role="status">
        <div>
          <small>Successful amount · {r.assetCode}</small>
          <strong>
            {r.before} <ArrowRight aria-label="to" /> {r.after}
          </strong>
          <span>
            {r.successfulBefore} → {r.successfulAfter} of {r.rows.length}{" "}
            instructions
          </span>
        </div>
        <div>
          <small>Newly open amount · {r.assetCode}</small>
          <strong>{r.newlyOpen}</strong>
          <span>Previously successful</span>
        </div>
        <div>
          <small>Newly successful · {r.assetCode}</small>
          <strong>{r.newlySuccessful}</strong>
          <span>Previously open</span>
        </div>
        <div>
          <small>Changed statuses</small>
          <strong>{r.changes}</strong>
          <span>Of these, {r.openChanges} stayed open</span>
        </div>
      </div>
      <div className="card exreview">
        <div className="exline">
          <h2>{all ? "All instructions" : "Changed or open instructions"}</h2>
          <b className={r.count ? "exgap" : "exok"}>
            {r.count
              ? r.count +
                " of " +
                r.rows.length +
                " open · " +
                r.open +
                " total"
              : "All reported successful"}
          </b>
        </div>
        <div className="exline exscope">
          <small>
            {r.match} ·{" "}
            {same
              ? r.rows.length +
                " of " +
                left.exported +
                " matched per file · Excluded " +
                left.direct +
                " direct and " +
                left.other +
                " from other batches."
              : scopeText(r).join(" ")}
          </small>
          {focus.length > 0 && focus.length < r.rows.length && (
            <button
              className="textbutton"
              onClick={() => {
                showAll(!all);
                go(0);
              }}
            >
              {all
                ? "Show changed or open (" + focus.length + ")"
                : "Show all " + r.rows.length}
            </button>
          )}
        </div>
        {steps.length > 0 && (
          <section className="exsteps" aria-label="What to check">
            {steps.map(({ status, label, value, next }) => (
              <p key={status}>
                <b>
                  {label} · {status} · {value} {r.assetCode}
                </b>{" "}
                {next}
              </p>
            ))}
          </section>
        )}
        <table aria-label="Payment status by instruction">
          <thead>
            <tr>
              {[
                "Row",
                "Amount · " + r.assetCode,
                "Baseline",
                "Candidate",
                "Change",
              ].map((s) => (
                <th key={s} scope="col">
                  {s}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.row}>
                <th scope="row">Row {row.row}</th>
                <td data-title={"Amount · " + r.assetCode}>{row.due}</td>
                <td data-title="Baseline">{row.before}</td>
                <td data-title="Candidate">{row.after}</td>
                <td data-title="Change">
                  <b className={row.after === "SUCCESS" ? "exok" : "exgap"}>
                    {row.change}
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length > 10 && (
          <div className="exline exscope">
            <button
              className="textbutton"
              disabled={page === 0}
              onClick={() => go(page - 1)}
            >
              Previous
            </button>
            <small role="status">
              {page * 10 + 1}–{page * 10 + visible.length} of {shown.length}
            </small>
            <button
              className="textbutton"
              disabled={(page + 1) * 10 >= shown.length}
              onClick={() => go(page + 1)}
            >
              Next
            </button>
          </div>
        )}
        <div className="exline">
          <small>
            Downloads include all {r.rows.length} rows without IDs or contacts.
          </small>
          <div className="exlinks">
            <button
              onClick={() => downloadText("status-diff.csv", statusCsv(r))}
            >
              <Download /> Row CSV
            </button>
            <button
              onClick={() => downloadText("status-review.md", statusSummary(r))}
            >
              <Download /> Summary
            </button>
          </div>
        </div>
      </div>
      <p className="exnote">{boundary}</p>
    </section>
  );
}

function Own() {
  const [files, setFiles] = useState<{
    roster?: Roster;
    base?: Snapshot;
    candidate?: Snapshot;
  }>({});
  const [error, setError] = useState("");
  const [confirmed, confirm] = useState(false);
  const pickers = useRef<(HTMLInputElement | null)[]>([]);
  const keys = ["roster", "base", "candidate"] as const;
  const { open, cancel, loading, pendingIndex } = useFileImport(
    exportLimit,
    "Use a payment export up to 512 KiB.",
    (text, _, i) => {
      const value = i === 0 ? readRoster(text) : readSnapshot(text);
      setFiles((prev) => ({ ...prev, [keys[i]]: value }));
      setError("");
    },
    (reason, index) => setError(labels[index] + " · " + reason),
  );
  const { roster, base, candidate } = files;
  let result: ExportReview | undefined,
    issue = "";
  if (roster && base && candidate && !loading && !error) {
    try {
      result = compareExports(roster, base, candidate);
    } catch (e) {
      issue = e instanceof Error ? e.message : "Check the files.";
    }
  }
  return (
    <>
      <div className="card exload">
        <div className="exline">
          <h2>Open three test files</h2>
          <button
            className="textbutton"
            onClick={() => {
              cancel();
              setFiles({});
              setError("");
              confirm(false);
            }}
          >
            <RotateCcw /> Clear files
          </button>
        </div>
        <p>
          Synthetic tests only. Up to 100 instructions (64 KiB) and 1,000 rows
          per export (512 KiB). Files stay in this tab and are cleared when you
          leave this view.
        </p>
        <div className="expickers">
          {labels.map((label, i) => (
            <div key={label}>
              <input
                type="file"
                hidden
                ref={(e) => {
                  pickers.current[i] = e;
                }}
                accept=".csv"
                onChange={(e) => {
                  if (!e.currentTarget.files?.length) return;
                  confirm(false);
                  setError("");
                  setFiles((prev) => ({ ...prev, [keys[i]]: undefined }));
                  void open(e, i);
                }}
              />
              <button
                disabled={loading}
                onClick={() => pickers.current[i]?.click()}
              >
                {files[keys[i]] ? <CheckCircle2 /> : <FileInput />}
                {label}
                <small>
                  {pendingIndex === i
                    ? "Reading…"
                    : files[keys[i]]
                      ? "Loaded"
                      : "Open CSV"}
                </small>
              </button>
            </div>
          ))}
        </div>
        {(error || issue) && <p role="alert">RECHECK · {error || issue}</p>}
        <label>
          <input
            type="checkbox"
            disabled={!result}
            checked={confirmed}
            onChange={(e) => confirm(e.target.checked)}
          />{" "}
          Both exports cover the same test instructions at the same cutoff.
        </label>
      </div>
      {result && confirmed && <Report r={result} />}
    </>
  );
}

const titles = [
  [
    "98 successes per run. A different pair needs review.",
    "Each run reports 4,949 DEMO. Rows 1 and 100 now succeed. Check rows 50 and 51.",
  ],
  [
    "All 100 instructions now report success.",
    "After the simulated repair, rows 50 and 51 account for the remaining 101 DEMO.",
  ],
  [
    "Reversed rows. No new gaps.",
    "The same export in a different order still shows rows 1 and 100 open. Every status matches.",
  ],
  [
    "A success-only export cannot settle the question.",
    "This export omits two requested payments. Check the complete file before drawing a conclusion.",
  ],
  [
    "One payment per receiver. No payment ID.",
    "This test uses the unique receiver ID from Stellar’s sample file. The same 0.1 DEMO now shows as pending.",
  ],
  [
    "Same two rows open. One status differs.",
    "Two separate tests each report 98 successes. Row 50 is pending in one and canceled in the other. Row 51 failed in both.",
  ],
  [
    "Compare payment status at a fixed cutoff.",
    "Use the same instructions for both tests. For mixed exports, include unique payment IDs.",
  ],
];
function SampleResult({
  data,
  mode,
  restore,
}: {
  data: Samples;
  mode: number;
  restore: () => void;
}) {
  const [a, b] = comparisons[mode];
  let r: ExportReview;
  try {
    r = compareExports(
      readRoster(mode === 4 ? data["sample-instructions"] : data.instructions),
      readSnapshot(data[a]),
      readSnapshot(data[b]),
    );
  } catch (e) {
    return (
      <section role="alert" className="card exreason">
        <strong>RECHECK</strong>
        <h2>{e instanceof Error ? e.message : "Check the exports."}</h2>
        <p>
          Amounts cannot be compared until every requested payment has exactly
          one match. Never interpret a missing row as a failed transfer.
        </p>
        <button className="primary" onClick={restore}>
          Use the complete exports <ArrowRight />
        </button>
      </section>
    );
  }
  return <Report r={r} />;
}

export function ExportReviewPage() {
  const [mode, choose] = useState(0);
  const [data, load] = useState<Samples | null>();
  useEffect(() => {
    if (data !== undefined) return;
    const ctrl = new AbortController();
    readRecord("exports.json", ctrl.signal)
      .then((v: Samples) => {
        if (!ctrl.signal.aborted)
          load(v && samples.every((n) => typeof v[n] === "string") ? v : null);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) load(null);
      });
    return () => ctrl.abort();
  }, [data]);
  const own = mode === comparisons.length;
  return (
    <div className="exportview">
      <div className="headline">
        <div>
          <div className="kicker">
            <ClipboardList size={15} /> Stellar Disbursement Platform · CSV
            comparison
          </div>
          <h1>{data || own ? titles[mode][0] : "Compare payment exports"}</h1>
          {(data || own) && <p>{titles[mode][1]}</p>}
        </div>
        <div className="exlinks">
          <a className="out" href="#review">
            <ArrowLeft size={15} /> Testnet review
          </a>
          <a className="out" href="#diff">
            Compare traces <ArrowRight size={15} />
          </a>
        </div>
      </div>
      <div className="exline extoolbar">
        <div
          className="exmodes"
          role="group"
          aria-label="Compare payment exports"
        >
          {[
            "Same total",
            "After repair",
            "Order only",
            "Missing rows",
            "No payment ID",
            "Status only",
            "Use my CSVs",
          ].map((t, i) => (
            <button key={t} aria-pressed={i === mode} onClick={() => choose(i)}>
              {t}
            </button>
          ))}
        </div>
        <small>
          {own
            ? "Local test files"
            : "Local SDP exports · Synthetic payment states"}
        </small>
      </div>
      {own ? (
        <Own />
      ) : data ? (
        <SampleResult
          data={data}
          key={mode}
          mode={mode}
          restore={() => choose(0)}
        />
      ) : data === undefined ? (
        <p role="status">Checking the saved exports…</p>
      ) : (
        <div className="card exreason">
          <p role="alert">
            Saved exports could not be verified. No sample result is available.
          </p>
          <button className="primary" onClick={() => load(undefined)}>
            Retry loading
          </button>
        </div>
      )}
      <details open={own} className="card exhelp">
        <summary>How to verify this with the original exports</summary>
        <p>
          We ran{" "}
          <a href={source} target="_blank" rel="noreferrer">
            Stellar’s open-source payment export handler
          </a>{" "}
          against a local PostgreSQL database. A test supplied synthetic status
          values and mocked the account role. The exported files are unedited.
          No funds moved.
        </p>
        <p>
          Choose <b>Use my CSVs</b>. Open instructions.csv, base.csv and
          change.csv. Match <code>paymentID</code> to{" "}
          <code>ExternalPaymentID</code>, then check the receiver’s external ID
          and amount. The comparison requires one complete batch per file and
          the same asset and issuer across runs.
        </p>
        <p>
          If your instructions omit the <code>paymentID</code> column, use one
          complete batch per export, blank external payment IDs and one payment
          per receiver ID. Try the three <b>sample-</b> files below. Memo
          routing is unsupported. Capture each file at the agreed checkpoint. A
          later export cannot establish an earlier status.
        </p>
        <div className="exlinks">
          {data &&
            samples.map((n) => (
              <button key={n} onClick={() => downloadText(n + ".csv", data[n])}>
                <Download />
                {n}.csv
              </button>
            ))}
        </div>
      </details>
    </div>
  );
}
