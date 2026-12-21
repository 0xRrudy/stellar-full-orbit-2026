import { labels, short, Link, CopyValue, phase } from "./common";
import { plan } from "../engine/plan";
import { units, type Review } from "../engine/review";
import { useRef, useEffect } from "react";
import {
  ChevronRight,
  CircleCheck,
  CircleDashed,
  FileSearch,
  X,
} from "lucide-react";

function Settlement({ call }: { call: number | null }) {
  return call && call <= 4 ? <>Call {call}</> : <>Held</>;
}

export function Ledger({
  run,
  base,
  recovery,
  setRecovery,
  open,
}: {
  run: Review;
  base?: Review;
  recovery: boolean;
  setRecovery: (v: boolean) => void;
  open: (n: number) => void;
}) {
  return (
    <section className="card ledger">
      <div className="cardhead">
        <h2>Claim ledger</h2>
        {plan[run.id].frozen ? (
          <div className="toggle">
            {["Deadline", "After repair"].map((label, i) => (
              <button
                key={label}
                onClick={() => setRecovery(!!i)}
                aria-pressed={recovery === !!i}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <span className="caps">All eligible</span>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Claim</th>
            <th>Due</th>
            {base && <th className="base">Baseline</th>}
            <th>{base ? "Candidate" : "Payment"}</th>
            <th>Status</th>
            <th>
              <span className="sr-only">Details</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {run.claims.map((c, i) => {
            const held = !c.required && !c.onTime;
            const status = recovery
              ? c.settled
                ? c.onTime
                  ? "On time"
                  : c.late
                    ? "Recovered"
                    : "Paid"
                : "Unpaid"
              : held
                ? run.id === "atomic"
                  ? "All held"
                  : "Ineligible"
                : c.late
                  ? "Late"
                  : "On time";
            const tone =
              !recovery && held
                ? "neutral"
                : status === "Late" || status === "Unpaid"
                  ? "bad"
                  : "good";
            return (
              <tr
                key={i}
                onClick={(e) => {
                  e.currentTarget
                    .querySelector("button")
                    ?.focus({ preventScroll: true });
                  open(i);
                }}
              >
                <td>
                  <button aria-label={"Inspect claim " + c.role}>
                    <span className="avatar">{c.role}</span>
                    <span className="index">
                      #{String(i + 1).padStart(2, "0")}
                    </span>
                  </button>
                </td>
                <td>{units(c.due)}</td>
                {base && (
                  <td className="base">
                    {recovery ? (
                      base.claims[i].settled ? (
                        "Paid"
                      ) : (
                        "Held"
                      )
                    ) : (
                      <Settlement call={base.claims[i].call} />
                    )}
                  </td>
                )}
                <td>
                  {recovery ? (
                    c.settled ? (
                      "Paid"
                    ) : (
                      "Held"
                    )
                  ) : (
                    <Settlement call={c.call} />
                  )}
                </td>
                <td>
                  <span className={"badge " + tone}>
                    <i />
                    {status}
                  </span>
                </td>
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="hint">
        <FileSearch size={15} />
        Select a claim to inspect its payment trail.
      </div>
    </section>
  );
}

export function Claim({
  run,
  base,
  index,
  close,
}: {
  run: Review;
  base?: Review;
  index: number;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  const c = run.claims[index];
  const prior = base?.claims[index].call;
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-label="Claim details"
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogbody">
        <div className="cardhead">
          <span className="caps">
            {labels[run.id]} / Claim #{String(index + 1).padStart(2, "0")}
          </span>
          <button className="icon" aria-label="Close details" onClick={close}>
            <X />
          </button>
        </div>
        <h1>
          Claim {c.role} · {units(c.due)} DEMO
        </h1>
        <p>
          {c.late
            ? "This claim was eligible and unpaid at the deadline."
            : c.onTime
              ? "This claim was paid within the four-call window."
              : run.id === "atomic"
                ? "The entire group waited until A could receive DEMO."
                : "The issuer temporarily disabled this trustline."}
        </p>
        <div className="details">
          {[
            ["Recipient", run.addresses[index]],
            ["Contract", run.vault],
            ["WASM", run.digest],
          ].map(([k, id]) => (
            <div key={k}>
              {k}
              <code title={id}>{short(id)}</code>
              <CopyValue value={id} label={"Copy " + k.toLowerCase()} />
            </div>
          ))}
        </div>
        <h2>Payment trail</h2>
        {base && prior && (
          <p>
            Baseline paid on{" "}
            <Link id={base.steps[prior - 1].hash}>
              {prior <= 4 ? "call " + prior : "recovery"}
            </Link>
          </p>
        )}
        <ol className="trail">
          {run.steps.map((s, i) => {
            const moved = s.transfers.find((t) => t.index === index);
            return (
              <li key={s.hash}>
                {moved ? <CircleCheck className="green" /> : <CircleDashed />}
                <span>
                  <strong>{phase(s, i)}</strong>
                  <small>Ledger {s.ledger}</small>
                </span>
                <b>
                  {moved ? "+" + units(moved.amount) + " DEMO" : "No transfer"}
                </b>
                <Link id={s.hash} label={"Open transaction for " + phase(s, i)}>
                  Tx
                </Link>
              </li>
            );
          })}
        </ol>
        <p className="note">
          Amounts come from committed Stellar Asset Contract events and
          recipient trustline changes. Fees are excluded.
        </p>
      </div>
    </dialog>
  );
}
