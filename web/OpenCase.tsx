import { useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  CircleCheck,
  CirclePause,
  Download,
  GitPullRequest,
  Terminal,
  FileJson,
  ArrowRight,
} from "lucide-react";
import {
  creditReview,
  creditSummary,
  type Credits,
  type CreditPolicy,
} from "../engine/credits";
import { units } from "../engine/review";
import { upstreamLink } from "../engine/dispatch";
import { parseInput } from "../engine/input";
import { save, CopyValue, short } from "./common";
import policyData from "../fixtures/sdp/policy.json";
import continuous from "../fixtures/sdp/continuous.json";
import retry from "../fixtures/sdp/retry.json";
import move from "../fixtures/sdp/move.json";
import reference from "../fixtures/sdp/reference.json";
import entry from "../action/index.mjs?raw";
import manifest from "../action.yml?raw";
import "./case.css";

const policy = policyData as CreditPolicy;
const source =
  "https://github.com/stellar/stellar-disbursement-platform-backend/blob/3388d1b50da7eb416e6f79e5d7d8bd432d641788/internal/data/disbursement_instructions_test.go#L43-L95";
const runs = [
  { id: "continuous", label: "Always retry", trace: continuous as Credits },
  { id: "retry", label: "Retry once", trace: retry as Credits },
  { id: "move", label: "Move on", trace: move as Credits },
];
function downloadText(name: string, body: string) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([body], { type: "text/plain;charset=utf-8" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Trial() {
  const [rules, setRules] = useState(JSON.stringify(policy, null, 2));
  const [input, setInput] = useState(JSON.stringify(retry, null, 2));
  const [output, setOutput] = useState("");
  const assess = () => {
    try {
      if (
        [rules, input].some(
          (text) => new TextEncoder().encode(text).length > 524288,
        )
      )
        throw Error();
      setOutput(creditSummary(parseInput(rules), parseInput(input)));
    } catch {
      setOutput(
        "RECHECK · Supply valid policy and trace JSON up to 512 KiB each. Check row numbers, attempt count and base-unit strings.",
      );
    }
  };
  return (
    <details className="casecustom card">
      <summary>Check your own test data</summary>
      <p>
        Paste fictional test observations. The review runs in this tab. Use one
        destination per attempt, decimal amounts in the policy and integer
        strings in 10⁻⁷ units in the trace. Each input is limited to 512 KiB.
      </p>
      <div className="casefields">
        <label>
          Reviewer policy
          <textarea
            spellCheck={false}
            value={rules}
            onChange={(e) => {
              setRules(e.target.value);
              setOutput("");
            }}
          />
        </label>
        <label>
          Candidate credits
          <textarea
            spellCheck={false}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setOutput("");
            }}
          />
        </label>
      </div>
      <div className="caselinks">
        <button className="primary" onClick={assess}>
          Review locally <ArrowRight />
        </button>
        <button
          className="out"
          onClick={() => {
            setRules(JSON.stringify(policy, null, 2));
            setInput(JSON.stringify(move, null, 2));
            setOutput("");
          }}
        >
          Load passing example
        </button>
        {output.startsWith("##") && (
          <button
            className="out"
            onClick={() => downloadText("review.md", output)}
          >
            <Download /> Job summary
          </button>
        )}
      </div>
      {output && (
        <pre className="customresult" role="status">
          {output}
        </pre>
      )}
    </details>
  );
}
export function OpenCase() {
  const [selected, setSelected] = useState(1);
  const { id, trace } = runs[selected];
  const review = creditReview(policy, trace);
  const pass = review.decision === "pass";
  const command = "node index.mjs policy.json " + id + ".json";
  return (
    <div className="opencase">
      <div className="headline">
        <div>
          <div className="kicker">
            <span className="verdict neutral">
              <GitPullRequest /> Open-source case
            </span>{" "}
            <span>Recorded Soroban host · 3 attempts</span>
          </div>
          <h1>Can one retry delay another payout?</h1>
          <p>
            Row 1 cannot receive DEMO. Change the retry rule while keeping the
            contract and cutoff fixed.
          </p>
        </div>
        <a className="out" href="#fifo">
          <ArrowLeft size={15} /> Testnet review
        </a>
      </div>
      <div className="casegrid">
        <section className="card caseroute">
          <h2>Dispatch policy</h2>
          <div className="casetoggle" role="group" aria-label="Dispatch policy">
            {runs.map((run, i) => (
              <button
                key={run.id}
                aria-pressed={i === selected}
                onClick={() => setSelected(i)}
              >
                {run.label}
              </button>
            ))}
          </div>
          <div className={"casestatus " + (pass ? "good" : "bad")}>
            <span>{review.decision.toUpperCase()}</span>
            <span>{units(review.missing)} DEMO late</span>
          </div>
          <div className="caseattempts">
            {trace.window.map((s, i) => (
              <div className={s.credit === "0" ? "refused" : "sent"} key={i}>
                <small>Attempt {i + 1}</small>
                <strong>Row {s.row}</strong>
                <span>
                  {s.credit === "0" ? "Refused" : "+" + units(s.credit)}
                </span>
              </div>
            ))}
          </div>
          <div className="casetable">
            <div>
              <span>Claim</span>
              <span>Due</span>
              <span>At cutoff</span>
              <span>After repair</span>
            </div>
            {policy.amounts.map((amount, i) => (
              <div key={i}>
                <b>Row {i + 1}</b>
                <span>{amount}</span>
                <span
                  className={
                    i === 0 ? "" : review.late.includes(i + 1) ? "red" : "green"
                  }
                >
                  {i === 0
                    ? "Blocked"
                    : review.late.includes(i + 1)
                      ? "Late"
                      : "Paid"}
                </span>
                <span>
                  {units(BigInt(review.paid[i]) + BigInt(trace.recovery[i]))}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="caseverdict card" aria-live="polite">
          <div>
            <span className={"verdict " + (pass ? "good" : "bad")}>
              {pass ? <CircleCheck /> : <CirclePause />}
              {review.decision.toUpperCase()}
            </span>{" "}
            GitHub Action · local replay
          </div>
          <h2>
            {units(review.missing)} <small>DEMO late</small>
          </h2>
          <p>
            {pass
              ? "Both eligible claims made the cutoff. Row 1 keeps its right to 100.01 DEMO."
              : selected === 1
                ? "The second attempt went to row 1 again. Row 3 lost its turn and had to wait for repair."
                : "All three attempts went to row 1. Neither eligible recipient got a turn."}
          </p>
          <dl>
            <div>
              <dt>Eligible paid on time</dt>
              <dd>
                {review.eligible - review.late.length} / {review.eligible}
              </dd>
            </div>
            <div>
              <dt>Reserved at cutoff</dt>
              <dd>{units(trace.held)}</dd>
            </div>
            <div>
              <dt>Extra paid on repeat</dt>
              <dd>{units(trace.retry)}</dd>
            </div>
          </dl>
          <button
            className="out"
            onClick={() =>
              downloadText(id + ".md", creditSummary(policy, trace))
            }
          >
            <Download /> Job summary
          </button>
        </section>
      </div>
      <section className="card caserun">
        <div className="casetitle">
          <Terminal />
          <h2>Run this check with Node 24</h2>
        </div>
        <p>
          Save the script and both JSON files together. Run the command in that
          folder. The script uses Node built-ins and works offline.
        </p>
        <div className="casecommand">
          <code>{command}</code>
          <CopyValue value={command} />
        </div>
        <div className="caselinks">
          <button
            className="out"
            onClick={() => downloadText("index.mjs", entry)}
          >
            <Download /> index.mjs
          </button>
          <button className="out" onClick={() => save("policy.json", policy)}>
            <FileJson /> policy.json
          </button>
          <button className="out" onClick={() => save(id + ".json", trace)}>
            <FileJson /> {id}.json
          </button>
        </div>
        <details>
          <summary>Add to a GitHub workflow</summary>
          <p>
            Place{" "}
            <button
              className="out"
              onClick={() => downloadText("action.yml", manifest)}
            >
              action.yml <Download />
            </button>{" "}
            and <code>action/index.mjs</code> under{" "}
            <code>.github/actions/payoutdiff/</code>. Use a trusted checkout for
            the Action and the policy. Generate fresh credit observations in the
            candidate test.
          </p>
          <pre>
            {"uses: ./.github/actions/payoutdiff\nwith:\n  policy: policy.json\n  trace: " +
              id +
              ".json"}
          </pre>
          <p>
            Only PASS succeeds. HOLD and RECHECK fail the step. A supplied trace
            cannot prove what code produced it.
          </p>
        </details>
      </section>
      <Trial />
      <section className="casesources">
        <h2>Where the evidence comes from</h2>
        <p>
          We used the amounts from a{" "}
          <a className="out" href={source} target="_blank" rel="noreferrer">
            Stellar Disbursement Platform test <ArrowUpRight size={14} />
          </a>{" "}
          with the unchanged{" "}
          <a
            className="out"
            href={upstreamLink}
            target="_blank"
            rel="noreferrer"
          >
            Stellar Merkle distribution example <ArrowUpRight size={14} />
          </a>
          . We supplied the retry policies and eligibility conditions. Setup and
          issuer authorization are mocked locally. This experiment makes no
          claim about SDP behavior or adoption.
        </p>
        <div className="caselinks">
          <code>npm run case</code>
          <span title={reference.sha256}>
            WASM {short(reference.sha256)}{" "}
            <CopyValue value={reference.sha256} />
          </span>
          <span title={reference.root}>
            Merkle root {short(reference.root)}{" "}
            <CopyValue value={reference.root} />
          </span>
        </div>
      </section>
    </div>
  );
}
