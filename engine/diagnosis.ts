import { type Assessment, compare, units } from "./review.js";
import { roles } from "./plan.js";

export function diagnose(base: Assessment, candidate: Assessment) {
  const diff = compare(base, candidate);
  const stuck = candidate.policy.blocked.findIndex(Boolean);
  const delayed = candidate.claims.filter((c) => c.late);
  const late = delayed.reduce((s, c) => s + BigInt(c.shortfall), 0n);
  const other = candidate.issues.filter((s) => s !== "Deadline missed");
  const improved = roles.filter((_, i) => diff.delta[i] === "improved");
  if (other.length)
    return {
      title: "Settlement violation",
      detail: other.join(" · "),
      action:
        "Inspect transfers, balances, paid flags and the reserve before changing the schedule.",
    };
  if (diff.newlyLate === null)
    return {
      title: "Incomplete evidence",
      detail: [...base.gaps, ...candidate.gaps].join(" · "),
      action: "Recollect the missing evidence and repeat the comparison.",
    };
  if (!delayed.length)
    return {
      title: improved.length ? "Previous delay resolved" : "Deadline met",
      detail: improved.length
        ? improved.join(", ") + " now paid on time."
        : "No eligible claims remain unpaid at the cutoff.",
      action: "Keep this policy in the release checks.",
    };
  const impact =
    delayed.map((c) => c.role).join(", ") +
    " still owed " +
    units(late) +
    " DEMO at the cutoff.";
  const capacity = candidate.policy.deadline * candidate.policy.batch;
  if (capacity < candidate.claims.filter((c) => c.required).length)
    return {
      title: "Insufficient processing capacity",
      detail: impact,
      action:
        "Increase the batch size or processing budget, then test the same claims.",
    };
  const suffix =
    stuck !== -1 &&
    candidate.claims.slice(0, stuck).every((c) => c.onTime) &&
    delayed.every((c) => roles.indexOf(c.role) > stuck && c.received === "0");
  if (suffix && delayed.every((c) => base.claims[roles.indexOf(c.role)].onTime))
    return {
      title: "Likely head-of-line blocking",
      detail: "The first blocked claim is " + roles[stuck] + ". " + impact,
      action:
        "For independent claims, defer " +
        roles[stuck] +
        ", retain its reserve and advance. Retry it after authorization returns.",
    };
  return {
    title: "Deadline missed",
    detail: impact,
    action:
      "Check the processing budget and order. Replay both builds after making a change.",
  };
}
