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
import { file } from "./common";
import "./verify.css";

export function HorizonLink({
  hash,
  effects,
  label,
}: {
  hash: string;
  effects?: boolean;
  label?: string;
}) {
  return (
    <a
      className="out hlink"
      target="_blank"
      rel="noreferrer"
      href={horizonLink(hash, effects)}
      title={hash}
    >
      {label ?? (effects ? "Transfers" : "Horizon")} <ArrowUpRight size={13} />
    </a>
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
    try {
      const response = await fetch(file("archive.json"), { signal });
      if (!response.ok) throw Error("Archive unavailable");
      const archive: Archive = await response.json();
      const sample = reviewSample(archive, data);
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
        text:
          "RECHECK · " +
          (e instanceof Error
            ? e.message.slice(0, 130)
            : "Horizon unavailable") +
          ". Use the saved replay or try again.",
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
