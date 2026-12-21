import { CreditComparison } from "./CreditComparison";
import { OpenCase } from "./OpenCase";
import { isStop, Walkthrough } from "./Walkthrough";
import { PolicyLab } from "./PolicyLab";
import { file, pages, Simulation } from "./common";
import { Panel } from "./ReviewPanel";
import { Lab } from "./Lab";
import { Evidence } from "./Evidence";
import { validateDemo, type DemoReport as Report } from "../engine/report";
import { Preflight } from "./Preflight";
import { Activity, useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Download, ExternalLink, Orbit } from "lucide-react";
import "./style.css";
import mark from "./mark.svg?inline";

function App({ data }: { data: Report }) {
  const current = () => {
    const route = location.hash.slice(1);
    if (route === "diff") return "diff" as const;
    if (route === "case") return "case" as const;
    return isStop(route)
      ? route
      : (pages.find(([v]) => v === route)?.[0] ?? "fifo");
  };
  const [page, show] = useState(current);
  // Keep user inputs in this document only. Mount a workspace on first use.
  const [visited, visit] = useState(() => new Set([page]));
  const [exporting, toggle] = useState(false);
  useEffect(() => {
    const update = () => {
      toggle(false);
      const next = current();
      visit((seen) => (seen.has(next) ? seen : new Set([...seen, next])));
      show(next);
      window.scrollTo(0, 0);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") toggle(false);
    };
    window.addEventListener("hashchange", update);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const go = (id: string) => {
    location.hash = id;
  };
  return (
    <>
      <header>
        <div className="wrap top">
          <a className="brand" href="#fifo">
            <img alt="" src={mark} />
            PayoutDiff
          </a>
          <div className="network">
            <Orbit />
            {page === "diff"
              ? "Local comparison"
              : page === "policy" || page === "review/try"
                ? "Browser WASM"
                : page === "lab" || page === "case"
                  ? "Local Soroban host"
                  : "Stellar Testnet"}
          </div>
          {page === "diff" ||
          page === "case" ||
          page === "lab" ||
          page === "policy" ||
          page === "review/try" ||
          page === "preflight" ? (
            <span className="recorded">Local files only</span>
          ) : (
            <>
              <span className="recorded">
                <i />
                Recorded run{" "}
                <span>
                  ·{" "}
                  {new Date(data.generated).toLocaleDateString("en-US", {
                    timeZone: "UTC",
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </span>
              </span>
              <div className="export">
                <button
                  className="download"
                  aria-expanded={exporting}
                  onClick={() => toggle(!exporting)}
                >
                  <Download />
                  Export
                </button>
                {exporting && (
                  <>
                    <button
                      className="backdrop"
                      tabIndex={-1}
                      aria-label="Close export menu"
                      onClick={() => toggle(false)}
                    />
                    <div className="menu">
                      {Object.entries({
                        "Report data": "report.json",
                        "XDR archive": "archive.json",
                        "SHA-256 checksum": "SHA256SUMS",
                        "FIFO review": "summary.md",
                      }).map(([name, filename]) => (
                        <a
                          key={filename}
                          download={filename}
                          href={file(filename)}
                          onClick={() => toggle(false)}
                        >
                          {name}
                          <Download size={15} />
                        </a>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </header>
      <nav>
        <div className="wrap tabs">
          {pages.map(([v, label, Icon]) => (
            <a
              key={v}
              aria-current={page === v ? "page" : undefined}
              href={"#" + v}
            >
              <Icon />
              <span className="wide">{label}</span>
              <span className="mobilelabel">
                {
                  {
                    fifo: "Queue",
                    preflight: "Check",
                    split: "Batch",
                    atomic: "Atomic",
                    healthy: "Healthy",
                    lab: "Lab",
                    policy: "Try",
                    evidence: "Evidence",
                  }[v]
                }
              </span>
              {v === "evidence" && <span className="count">{data.count}</span>}
            </a>
          ))}
        </div>
      </nav>
      <main className="wrap">
        {(
          [
            "case",
            "diff",
            "policy",
            "preflight",
            "lab",
            "review",
            "review/try",
          ] as const
        ).map(
          (id) =>
            visited.has(id) && (
              <Activity key={id} mode={page === id ? "visible" : "hidden"}>
                {id === "diff" ? (
                  <CreditComparison />
                ) : id === "case" ? (
                  <OpenCase />
                ) : id === "policy" ? (
                  <Simulation>
                    <PolicyLab />
                  </Simulation>
                ) : id === "preflight" ? (
                  <Simulation>
                    <Preflight data={data} />
                  </Simulation>
                ) : id === "lab" ? (
                  <Lab />
                ) : (
                  <Walkthrough data={data} stop={id} />
                )}
              </Activity>
            ),
        )}
        {page === "review/check" && <Walkthrough data={data} stop={page} />}
        {page === "evidence" && <Evidence data={data} />}
        {!isStop(page) &&
          page !== "diff" &&
          page !== "case" &&
          page !== "policy" &&
          page !== "lab" &&
          page !== "preflight" &&
          page !== "evidence" && (
            <Panel key={page} data={data} id={page} go={go} />
          )}
      </main>
      <footer className="wrap">
        <span>
          Test assets only ·{" "}
          {page === "diff"
            ? "Supplied observations"
            : page === "policy" || page === "review/try"
              ? "Local policy simulation"
              : page === "preflight"
                ? "Read-only checks"
                : "Archived results"}
        </span>
        <a
          href="https://github.com/0xRrudy/stellar-full-orbit-2026"
          target="_blank"
          rel="noreferrer"
        >
          Source on GitHub <ExternalLink size={13} />
        </a>
      </footer>
    </>
  );
}

const root = createRoot(document.getElementById("root")!);
fetch(file("report.json"))
  .then((r) => {
    if (!r.ok) throw Error("Report unavailable");
    return r.json();
  })
  .then((data: Report) => root.render(<App data={validateDemo(data)} />))
  .catch(() =>
    root.render(
      <main className="wrap">
        <h1>Recheck the archive</h1>
        <p>
          Report data is missing or inconsistent. Reopen the original file or
          rebuild with <code>npm run portable</code> from a complete checkout.
        </p>
      </main>,
    ),
  );
