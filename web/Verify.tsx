import { archivedTransactions, verifySaved } from "../engine/saved-horizon";
import { useEffect, useRef, useState } from "react";
import { Globe2, ArrowUpRight, Square } from "lucide-react";
import type { Report } from "../engine/evidence";
import type { Archive } from "../engine/collect";
import {
  horizonLink,
  readHorizon,
  reviewSample,
  verifyHorizon,
} from "../engine/horizon";
import { readRecord } from "./records";
import { portable } from "./common";
import "./verify.css";

export function HorizonLink({
  hash,
  effects,
  label,
  context,
}: {
  hash: string;
  effects?: boolean;
  label?: string;
  context?: string;
}) {
  return (
    <a
      className="out hlink"
      target="_blank"
      rel="noreferrer"
      href={horizonLink(hash, effects)}
      title={hash}
      aria-label={
        context
          ? (effects ? "Transfers" : "Horizon") + " for " + context
          : undefined
      }
    >
      {label ?? (effects ? "Transfers" : "Horizon")} <ArrowUpRight size={13} />
    </a>
  );
}

function SavedCheck({ data }: { data: Report }) {
  const [result, display] = useState("");
  const active = useRef<AbortController | null>(null);
  const stop = () => {
    active.current?.abort();
    active.current = null;
  };
  useEffect(() => stop, []);
  const replay = async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    display("Checking the saved files…");
    try {
      const [archive, snapshot] = await Promise.all([
        readRecord("archive.json", signal),
        readRecord("horizon.json", signal),
      ]);
      const match = await verifySaved(
        data,
        archivedTransactions(archive),
        snapshot,
      );
      if (signal.aborted) return;
      display(
        "Saved match · " +
          match.checked +
          " transactions · " +
          match.calls +
          " calls · " +
          match.credits +
          " credits · captured " +
          snapshot.checkedAt.slice(0, 10) +
          " UTC · SHA-256 checks passed",
      );
    } catch {
      if (signal.aborted) return;
      // If one file failed, do not keep its sibling request running.
      controller.abort();
      display(
        "RECHECK · The saved files are missing or disagree. Open the original archive.",
      );
    } finally {
      if (active.current === controller) active.current = null;
    }
  };
  return (
    <details
      className="savedcheck"
      onToggle={(e) => {
        if (e.currentTarget.open) void replay();
        else stop();
      }}
    >
      <summary>
        Replay {data.count} saved receipts{portable ? " offline" : ""}
      </summary>
      <strong aria-live="polite">{result}</strong>
      <p>
        {portable
          ? "This copy includes the saved files."
          : "The saved files load from this site without contacting Horizon."}{" "}
        This checks file hashes against this build and compares saved Horizon
        responses with the archive and report. It cannot establish current
        network inclusion. Run <code>npm run verify:offline</code> for both
        archives, including signature and ledger checks.
      </p>
    </details>
  );
}

export function Verify({ data }: { data: Report }) {
  const active = useRef<AbortController | null>(null);
  const [check, show] = useState<{
    state: "idle" | "busy" | "match" | "recheck";
    text: string;
  }>({
    state: "idle",
    text: "Showing saved evidence. No live check yet.",
  });
  useEffect(() => () => active.current?.abort(), []);
  async function start() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    show({ state: "busy", text: "Loading the recorded calls…" });
    let archiveReady = false;
    try {
      const archive: Archive = await readRecord("archive.json", signal);
      const sample = reviewSample(archive, data);
      archiveReady = true;
      const result = await verifyHorizon(
        data,
        sample,
        (url) => readHorizon(url, signal),
        (n) =>
          !signal.aborted &&
          show({
            state: "busy",
            text: "Checking Testnet · " + n + " / " + sample.length + " calls",
          }),
      );
      if (signal.aborted) return;
      show({
        state: "match",
        text:
          "MATCH · " +
          result.calls +
          " calls and " +
          result.credits +
          " credits · " +
          new Date().toISOString().slice(0, 19).replace("T", " ") +
          " UTC",
      });
    } catch (e) {
      if (signal.aborted) return;
      show({
        state: "recheck",
        text: archiveReady
          ? "RECHECK · " +
            (e instanceof Error
              ? e.message.slice(0, 130)
              : "Horizon unavailable") +
            ". Use the saved replay or try again."
          : "RECHECK · Recording missing or different from this build. Reopen the original dashboard.",
      });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }
  const busy = check.state === "busy";
  return (
    <section className="card verify" aria-label="Independent transfer check">
      <div className="verifyhead">
        <div>
          <h2>Check transfers on Horizon</h2>
          <p>
            Compare 11 recorded calls with public Stellar Testnet data. Only
            transaction hashes are sent.
          </p>
        </div>
        {busy ? (
          <button
            className="primary"
            onClick={() => {
              active.current?.abort();
              active.current = null;
              show({
                state: "recheck",
                text: "RECHECK · Stopped before all calls were checked.",
              });
            }}
          >
            <Square /> Stop check
          </button>
        ) : (
          <button className="primary" onClick={start}>
            <Globe2 />
            {check.state === "idle" ? "Check 11 calls" : "Check again"}
          </button>
        )}
      </div>
      <div className={"vstate " + check.state} role="status">
        <i />
        {check.text}
      </div>
      <SavedCheck data={data} />
      {check.state === "recheck" && (
        <a
          className="out"
          href="https://github.com/0xRrudy/stellar-full-orbit-2026/actions/runs/50965829735"
          target="_blank"
          rel="noreferrer"
        >
          Earlier RPC and Horizon checks <ArrowUpRight size={14} />
        </a>
      )}
      <details>
        <summary>What does this verify?</summary>
        <p>
          Horizon checks the first baseline payout, all six FIFO calls and four
          smaller-batch calls. We compare transaction envelopes and results,
          then check DEMO debits and credits by issuer, destination and exact
          amount.
        </p>
        <p>
          Run <code>npm run verify:horizon</code> for all {data.count}{" "}
          transactions from the default archive. Use <code>npm run verify</code>{" "}
          to check Soroban ledger metadata while RPC history is available.
          Missing history leaves that check incomplete.{" "}
          <code>npm run demo</code> replays the archive offline after
          installation.
        </p>
      </details>
    </section>
  );
}
