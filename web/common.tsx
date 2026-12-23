import { experiment, sample } from "../engine/experiment";
import { type Step } from "../engine/review";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Activity,
  ClipboardCheck,
  SlidersHorizontal,
  FlaskConical,
  ArrowUpRight,
  Check,
  Copy,
  Database,
  GitCompareArrows,
  Layers,
  LockKeyhole,
} from "lucide-react";

// Some browsers disable WebAssembly. Keep the saved evidence usable and
// never present a browser calculation if the scheduler cannot run.
export function Simulation({ children }: { children: ReactNode }) {
  const [available] = useState(() => {
    try {
      experiment(sample(1));
      return true;
    } catch {
      return false;
    }
  });
  if (available) return children;
  return (
    <div className="headline" role="alert">
      <div>
        <h1>Simulation unavailable</h1>
        <p>
          This browser could not run the WebAssembly scheduler. Use a browser
          with WebAssembly support or run <code>npm run demo</code> locally. You
          can still inspect{" "}
          <a className="out" href="#evidence">
            the recorded transactions
          </a>
          .
        </p>
      </div>
    </div>
  );
}

type Embedded = { files?: Record<string, string> };
export const portable = Boolean((globalThis as Embedded).files);
export function file(name: string) {
  return (globalThis as Embedded).files?.[name] ?? "./" + name;
}
export const labels = {
  baseline: "Baseline",
  fifo: "FIFO",
  split: "Smaller batch",
  atomic: "Atomic batch",
  healthy: "Healthy run",
};
export const pages = [
  ["fifo", "Queue regression", GitCompareArrows],
  ["preflight", "Preflight", ClipboardCheck],
  ["split", "Smaller batch", Layers],
  ["atomic", "Atomic policy", LockKeyhole],
  ["healthy", "Healthy run", Activity],
  ["policy", "Try a policy", SlidersHorizontal],
  ["lab", "Build lab", FlaskConical],
  ["evidence", "Evidence", Database],
] as const;
export type Page = (typeof pages)[number][0];
export const short = (s: string) => s.slice(0, 7) + "…" + s.slice(-6);
const explorer = (key: string, kind = "tx") =>
  "https://stellar.expert/explorer/testnet/" + kind + "/" + key;
export function Link({
  id,
  kind = "tx",
  label,
  children,
}: {
  id: string;
  kind?: string;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <a
      className="out"
      target="_blank"
      rel="noreferrer"
      title={id}
      aria-label={label}
      href={explorer(id, kind)}
    >
      {children ?? short(id)} <ArrowUpRight size={14} />
    </a>
  );
}
export function CopyValue({
  value,
  label = "Copy full ID",
}: {
  value: string;
  label?: string;
}) {
  const [copied, set] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const version = useRef(0);
  useEffect(() => {
    set(false);
    return () => {
      version.current++;
      window.clearTimeout(timer.current);
    };
  }, [value]);
  return (
    <button
      className="icon"
      title={copied ? "Copied" : label}
      aria-label={copied ? "Copied" : label}
      onClick={async () => {
        const current = ++version.current;
        try {
          await navigator.clipboard.writeText(value);
          if (current !== version.current) return;
          set(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => set(false), 1600);
        } catch {
          if (current === version.current) window.prompt(label, value);
        }
      }}
    >
      {copied ? <Check /> : <Copy />}
    </button>
  );
}
export const phase = (s: Step, i: number) =>
  s.phase === "retry"
    ? "Retry"
    : s.phase === "window"
      ? "Call " + (i + 1)
      : "Recovery " + (i - 3);

export function save(filename: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data) + "\n"], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(name: string, body: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([body], {
      type: name.endsWith(".csv")
        ? "text/csv;charset=utf-8"
        : "text/plain;charset=utf-8",
    }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
