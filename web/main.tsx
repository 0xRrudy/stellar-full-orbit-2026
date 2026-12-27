import { CreditComparison } from "./CreditComparison";
import { ScheduleReview } from "./ScheduleReview";
import { ExportReviewPage } from "./ExportReviewPage";
import { OpenCase } from "./OpenCase";
import { isStop, Walkthrough } from "./Walkthrough";
import { PolicyLab } from "./PolicyLab";
import { file, pages, Simulation } from "./common";
import { readRecord } from "./records";
import { Panel } from "./ReviewPanel";
import { Lab } from "./Lab";
import { Evidence } from "./Evidence";
import { validateDemo, type DemoReport as Report } from "../engine/report";
import { Preflight } from "./Preflight";
import { Activity, useState, useEffect, useRef, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { Download, ExternalLink, Orbit } from "lucide-react";
import "./style.css";
import mark from "./mark.svg?inline";

function App({ data }: { data: Report }) {
  const current = () => {
    const route = location.hash.slice(1);
    if (route === "diff") return "diff" as const;
    if (route === "exports") return "exports" as const;
    if (route === "schedules") return "schedules" as const;
    if (route === "case") return "case" as const;
    return isStop(route)
      ? route
      : (pages.find(([v]) => v === route)?.[0] ?? "fifo");
  };
  const [page, show] = useState(current);
  const [comparisonMode, selectComparison] = useState(0);
  // Keep user inputs in this document only. Mount a workspace on first use.
  const [visited, visit] = useState(() => new Set([page]));
  const [exporting, toggle] = useState(false);
  const exportPanel = useRef<HTMLDivElement>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  const focusPage = useRef(false);
  const closeMenu = () => {
    toggle(false);
    exportButton.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!focusPage.current) return;
    focusPage.current = false;
    content.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    const update = () => {
      toggle(false);
      const next = current();
      visit((seen) => (seen.has(next) ? seen : new Set([...seen, next])));
      focusPage.current = true;
      show(next);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("hashchange", update);
    };
  }, []);
  useEffect(() => {
    if (!exporting) return;
    // Wait for the outside click before collapsing the panel. Closing it on
    // pointer down would move a navigation link out from under the pointer.
    const outside = (event: MouseEvent | FocusEvent) => {
      if (
        event.target instanceof Element &&
        (event.type === "click" || event.target.matches(":focus-visible")) &&
        !exportPanel.current?.contains(event.target)
      )
        toggle(false);
    };
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [exporting]);
  const go = (id: string) => {
    location.hash = id;
  };
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          content.current?.focus();
          content.current?.scrollIntoView({ block: "start" });
        }}
      >
        Skip to content
      </a>
      <header>
        <div className="wrap top">
          <a className="brand" href="#fifo">
            <img alt="" src={mark} />
            PayoutDiff
          </a>
          <div className="network">
            <Orbit />
            {page === "diff" || page === "schedules" || page === "exports"
              ? "Local comparison"
              : page === "policy" || page === "review/try"
                ? "Browser WASM"
                : page === "lab" || page === "case"
                  ? "Local Soroban host"
                  : "Stellar Testnet"}
          </div>
          {page === "diff" ||
          page === "exports" ||
          page === "schedules" ||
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
              <div
                className="export"
                ref={exportPanel}
                onKeyDown={(e) => {
                  if (exporting && e.key === "Escape") {
                    e.preventDefault();
                    closeMenu();
                  }
                }}
              >
                <button
                  className="download"
                  ref={exportButton}
                  aria-controls={exporting ? "exports" : undefined}
                  aria-label="Export recorded Testnet data"
                  aria-expanded={exporting}
                  onClick={(e) => {
                    e.currentTarget.focus({ preventScroll: true });
                    toggle(!exporting);
                  }}
                >
                  <Download />
                  Export
                </button>
                {exporting && (
                  <div className="menu" id="exports">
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
                        onClick={closeMenu}
                      >
                        {name}
                        <Download size={15} />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </header>
      <nav aria-label="Payout reviews">
        <div className="wrap tabs">
          {pages.map(([v, label, Icon]) => (
            <a
              key={v}
              aria-current={page === v ? "page" : undefined}
              aria-label={label}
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
      <main id="content" className="wrap" tabIndex={-1} ref={content}>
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
                  <CreditComparison
                    mode={comparisonMode}
                    pick={selectComparison}
                  />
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
        {page === "review/check" && (
          <Walkthrough
            data={data}
            stop={page}
            openExample={() => selectComparison(0)}
          />
        )}
        {page === "evidence" && <Evidence data={data} />}
        {page === "schedules" && <ScheduleReview />}
        {page === "exports" && <ExportReviewPage />}
        {!isStop(page) &&
          page !== "exports" &&
          page !== "schedules" &&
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
          {page === "exports"
            ? "CSV status snapshots"
            : page === "schedules"
              ? "Recorded local Soroban transfers"
              : page === "diff"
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

function Dashboard() {
  const [report, setReport] = useState<Report | null | undefined>();
  useEffect(() => {
    if (report !== undefined) return;
    const controller = new AbortController();
    readRecord("report.json", controller.signal)
      .then(validateDemo)
      .then((data) => {
        if (!controller.signal.aborted) setReport(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setReport(null);
      });
    return () => controller.abort();
  }, [report]);
  if (report) return <App data={report} />;
  return (
    <main className="wrap">
      {report === undefined ? (
        <p role="status">Checking the saved report…</p>
      ) : (
        <>
          <h1>Recheck the archive</h1>
          <p role="alert">
            Report data is missing or inconsistent. Retry the check. If the
            problem continues, reopen the original file or rebuild with{" "}
            <code>npm run portable</code> from a complete checkout.
          </p>
          <button className="primary" onClick={() => setReport(undefined)}>
            Retry report
          </button>
        </>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Dashboard />);
