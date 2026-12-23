import { useId, useRef, useState, type ChangeEvent } from "react";
import { FileInput } from "lucide-react";
import { useFileImport } from "./imports";
import { readCreditInput } from "../engine/credit-diff";
import {
  prepareCreditPolicy,
  creditReview,
  type Credits,
  type CreditPolicy,
} from "../engine/credits";

type Field = { text: string; source: string; fileError?: string };
const examples = (values: string[]): Field[] =>
  values.map((text) => ({ text, source: text ? "Example" : "Empty" }));

// Both editors validate the complete set together, so the files can be
// selected in any order. A failed replacement cannot reuse a previous PASS.
export function useCreditFields(
  defaults: () => string[],
  clear: () => void,
  targetId?: string,
) {
  const [fields, edit] = useState(() => examples(defaults()));
  const [error, fail] = useState<{ index: number; reason: string } | null>(
    null,
  );
  const controls = useRef<(HTMLTextAreaElement | null)[]>([]);
  const id = useId();
  const resultId = targetId ?? id + "-result";
  const pickers = useRef<(HTMLInputElement | null)[]>([]);
  const labels =
    fields.length === 3
      ? ["Reviewer policy", "Baseline credits", "Candidate credits"]
      : ["Reviewer policy", "Candidate credits"];
  function update(i: number, changes: Partial<Field>) {
    edit((prev) => prev.map((v, j) => (i === j ? { ...v, ...changes } : v)));
    fail(null);
    clear();
  }
  const { open, cancel, loading, pendingIndex } = useFileImport(
    524288,
    "Choose a JSON file up to 512 KiB",
    (text, file, i) => {
      const data = readCreditInput(text);
      if (i === 0) prepareCreditPolicy(data);
      else if (data?.format !== "payoutdiff.credits.v1")
        throw Error("Choose a credit trace");
      update(i, { text, source: file.name, fileError: undefined });
    },
    (reason, i) =>
      update(i, {
        fileError:
          reason +
          ". Previous text retained. Choose another file or edit the text.",
      }),
  );
  function load(i: number, event: ChangeEvent<HTMLInputElement>) {
    if (!event.target.files?.length) return;
    clear();
    fail(null);
    void open(event, i);
  }
  function reset(next: string[]) {
    cancel();
    edit(examples(next));
    fail(null);
    clear();
  }
  const disabled = loading || fields.some((field) => field.fileError);
  function read() {
    if (disabled) return null;
    let index = 0;
    try {
      const policy: CreditPolicy = readCreditInput(fields[0].text);
      prepareCreditPolicy(policy);
      const traces: Credits[] = [];
      for (index = 1; index < fields.length; index++) {
        const trace: Credits = readCreditInput(fields[index].text);
        creditReview(policy, trace);
        traces.push(trace);
      }
      fail(null);
      // Both editors render the decision below a tall form. Move focus only
      // after a successful submission, including a repeat of the same input.
      requestAnimationFrame(() => {
        const result = document.getElementById(resultId);
        if (!result?.getClientRects().length) return;
        result.focus({ preventScroll: true });
        result.scrollIntoView({ block: "start" });
      });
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
      {labels.map((label, i) => {
        const field = fields[i];
        const pending = pendingIndex === i;
        const issue =
          !pending &&
          (field.fileError ?? (error?.index === i ? error.reason : null));
        const inputId = id + "-" + i;
        return (
          <div className="creditfield" key={label}>
            <div className="fieldtools">
              <label htmlFor={inputId}>{label}</label>
              <input
                hidden
                type="file"
                accept=".json,application/json"
                ref={(el) => {
                  pickers.current[i] = el;
                }}
                onChange={(event) => load(i, event)}
              />
              <button
                className="openjson"
                aria-label={"Open JSON for " + label}
                disabled={loading && !pending}
                onClick={() => pickers.current[i]?.click()}
              >
                <FileInput size={15} /> Open JSON
              </button>
            </div>
            <span className="fieldsource" aria-live="polite">
              {pending ? "Reading file…" : <bdi>{field.source}</bdi>}
            </span>
            <textarea
              id={inputId}
              ref={(el) => {
                controls.current[i] = el;
              }}
              value={field.text}
              spellCheck={false}
              autoComplete="off"
              aria-invalid={issue ? true : undefined}
              aria-describedby={issue ? inputId + "-error" : undefined}
              onChange={(e) => {
                if (pending) cancel();
                const text = e.target.value;
                update(i, {
                  text,
                  source: text ? "Edited" : "Empty",
                  fileError: undefined,
                });
              }}
            />
            {issue && (
              <span id={inputId + "-error"} className="inputerror" role="alert">
                RECHECK · {label} · {issue}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
  return { inputs, reset, read, disabled, resultId };
}
