import { useId, useRef, useState } from "react";
import { readCreditInput } from "../engine/credit-diff";
import {
  prepareCreditPolicy,
  creditReview,
  type Credits,
  type CreditPolicy,
} from "../engine/credits";

// Both local editors use the same validation as the action. Attribute a failure
// to the input being checked, without quoting any pasted content.
export function useCreditFields(defaults: () => string[], clear: () => void) {
  const [fields, edit] = useState(defaults);
  const [error, fail] = useState<{ index: number; reason: string } | null>(
    null,
  );
  const controls = useRef<(HTMLTextAreaElement | null)[]>([]);
  const errorId = useId();
  const labels =
    fields.length === 3
      ? ["Reviewer policy", "Baseline credits", "Candidate credits"]
      : ["Reviewer policy", "Candidate credits"];
  function reset(next: string[]) {
    edit(next);
    fail(null);
    clear();
  }
  function read() {
    let index = 0;
    try {
      const policy: CreditPolicy = readCreditInput(fields[0]);
      prepareCreditPolicy(policy);
      const traces: Credits[] = [];
      for (index = 1; index < fields.length; index++) {
        const trace: Credits = readCreditInput(fields[index]);
        creditReview(policy, trace);
        traces.push(trace);
      }
      fail(null);
      return { policy, traces };
    } catch (e) {
      clear();
      fail({ index, reason: e instanceof Error ? e.message : "Invalid input" });
      controls.current[index]?.focus();
      return null;
    }
  }
  const inputs = (
    <div className="casefields">
      {labels.map((label, i) => (
        <label key={label}>
          {label}
          <textarea
            ref={(el) => {
              controls.current[i] = el;
            }}
            value={fields[i]}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={error?.index === i || undefined}
            aria-describedby={error?.index === i ? errorId : undefined}
            onChange={(e) =>
              reset(fields.map((v, j) => (i === j ? e.target.value : v)))
            }
          />
          {error?.index === i && (
            <span id={errorId} className="inputerror" role="alert">
              RECHECK · {label} · {error.reason}
            </span>
          )}
        </label>
      ))}
    </div>
  );
  return { inputs, reset, read };
}
