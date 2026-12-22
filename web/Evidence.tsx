import { Verify, HorizonLink } from "./Verify";
import { file, labels, Link, CopyValue, phase } from "./common";
import { roles } from "../engine/plan";
import { units, assess, type Ref } from "../engine/review";
import { type Report } from "../engine/evidence";
import { useState } from "react";
import {
  ArrowRight,
  Download,
  Search,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";

type Row = { tx: Ref; group: string; label: string; detail: string };
function rows(data: Report) {
  const items: Row[] = data.shared.map((tx, i) => ({
    tx,
    group: "Setup",
    label: ["Issue DEMO", "Deploy asset", "Upload baseline", "Upload FIFO"][i],
    detail: "—",
  }));
  for (const run of data.runs) {
    const group = labels[run.id];
    const { enroll, deploy, fund, repair } = run.setup;
    items.push(
      { group, tx: enroll, label: "Set up trustlines", detail: "—" },
      { group, tx: deploy, label: "Deploy queue", detail: "—" },
      { group, tx: fund, label: "Fund queue", detail: "100 DEMO" },
    );
    if (repair)
      items.push({ group, tx: repair, label: "Authorize A", detail: "—" });
    run.steps.forEach((tx, i) =>
      items.push({
        tx,
        group,
        label: phase(tx, i),
        detail:
          tx.transfers
            .map((t) => roles[t.index] + " +" + units(t.amount))
            .join(" · ") || "No transfer",
      }),
    );
  }
  return items.sort(
    (a, b) => a.tx.ledger - b.tx.ledger || a.tx.order - b.tx.order,
  );
}

export function Evidence({ data }: { data: Report }) {
  const [group, setGroup] = useState("All runs");
  const [q, search] = useState("");
  const [missing, demo] = useState(false);
  const records = rows(data).filter(
    (r) =>
      (group === "All runs" || group === r.group) &&
      [r.label, r.group, r.tx.hash, String(r.tx.ledger), r.detail]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase().trim()),
  );
  const trace = data.runs.find((r) => r.id === "split")!;
  const check = missing
    ? assess({
        ...trace,
        steps: trace.steps.map((s, i) =>
          i === 2 ? { ...s, transfers: [] } : s,
        ),
      })
    : trace;
  return (
    <>
      <div className="headline">
        <div>
          <h1>Transaction evidence</h1>
          <p>
            {data.count} recorded Stellar Testnet transactions · Protocol{" "}
            {data.protocol} ·{" "}
            <Link id={data.sac} kind="contract">
              DEMO asset contract
            </Link>
          </p>
        </div>
        <a
          className="primary"
          href={file("archive.json")}
          download="archive.json"
        >
          <Download />
          Download XDR archive
        </a>
      </div>
      <Verify data={data} />
      <div className={"explain check " + (missing ? "warn" : "")}>
        {missing ? <AlertTriangle /> : <ShieldCheck />}
        <div>
          <h3>
            {missing
              ? "Simulation · " + check.verdict.toUpperCase()
              : "Test a missing payment receipt"}
          </h3>
          <p>
            {missing
              ? "Claim C’s balance increased, but its transfer event is hidden. The smaller batch needs a recheck. The archive is unchanged."
              : "Hide C’s transfer event from the smaller batch and see how the reviewer handles incomplete evidence."}
          </p>
        </div>
        <button onClick={() => demo(!missing)}>
          {missing ? "Restore event" : "Simulate gap"} <ArrowRight />
        </button>
      </div>
      <section className="card receipts">
        <div className="cardhead">
          <h2 aria-live="polite" aria-atomic="true">
            Receipts <span className="count">{records.length}</span>
          </h2>
          <div className="filters">
            <label>
              <Search />
              <input
                type="search"
                placeholder="Hash, action or ledger"
                aria-label="Search evidence"
                value={q}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <select
              aria-label="Select run"
              onChange={(e) => setGroup(e.target.value)}
              value={group}
            >
              {["All runs", "Setup", ...Object.values(labels)].map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </div>
        </div>
        <table role="table" aria-label="Recorded Testnet transactions">
          <thead>
            <tr>
              <th>Run</th>
              <th>Action</th>
              <th>Ledger</th>
              <th>Movement · DEMO</th>
              <th>Transaction</th>
            </tr>
          </thead>
          <tbody>
            {records.map(({ tx, group, label, detail }) => (
              <tr role="row" key={tx.hash}>
                <td role="cell">{group}</td>
                <td role="cell" className="receipt-title">
                  {label}
                </td>
                <td role="cell" className="receipt-ledger">
                  <span className="phone">Ledger </span>
                  {tx.ledger}
                </td>
                <td role="cell" className="receipt-amount">
                  {detail}
                  {detail !== "—" &&
                    detail !== "No transfer" &&
                    !detail.includes("DEMO") && (
                      <span className="phone"> DEMO</span>
                    )}
                </td>
                <td role="cell" className="receipt-tx">
                  <Link
                    id={tx.hash}
                    label={"Open " + group + " " + label + " on Stellar Expert"}
                  />
                  <CopyValue
                    value={tx.hash}
                    label={"Copy transaction hash for " + group + " " + label}
                  />
                  <HorizonLink
                    hash={tx.hash}
                    effects={"phase" in tx}
                    context={group + " " + label}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!records.length && (
          <p className="empty">
            No matching transactions.{" "}
            <button
              onClick={() => {
                search("");
                setGroup("All runs");
              }}
            >
              Clear filters
            </button>
          </p>
        )}
      </section>
    </>
  );
}
