import { ArrowUpRight, GitPullRequest } from "lucide-react";

const repo = "https://github.com/0xRrudy/stellar-full-orbit-2026";
export function PullRequestProof() {
  return (
    <section className="pr-proof" aria-label="GitHub verification">
      <div>
        <a href={repo + "/pull/1"} target="_blank" rel="noreferrer">
          <GitPullRequest size={16} /> Pull request #1 · Self-test{" "}
          <ArrowUpRight size={15} />
        </a>
        <p>
          Separate queue test. Ending a batch early left D short by 40 DEMO.
          Restoring the last slot cleared all nine checks.{" "}
          <a
            className="pr-details"
            href={repo + "/blob/main/docs/field-test.md"}
            target="_blank"
            rel="noreferrer"
          >
            Read the saved results
          </a>
        </p>
      </div>
      <div className="pr-runs">
        <a
          href={repo + "/actions/runs/51408301096/job/158845438251"}
          target="_blank"
          rel="noreferrer"
        >
          HOLD · 2 of 9 <ArrowUpRight size={14} />
        </a>
        <a
          href={repo + "/actions/runs/51408907977/job/158847541062"}
          target="_blank"
          rel="noreferrer"
        >
          PASS · 9 of 9 <ArrowUpRight size={14} />
        </a>
      </div>
    </section>
  );
}
