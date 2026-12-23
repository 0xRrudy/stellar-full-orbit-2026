import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reviewMatrix, matrixMarkdown } from "../engine/matrix.js";

test("PR 1 replays the two delays and the restored queue with the same nine policies", () => {
  const policies = JSON.parse(readFileSync("fixtures/policies.json", "utf8"));
  const read = (key: string) => {
    const path = "fixtures/pr/" + key;
    const report = reviewMatrix(
      JSON.parse(readFileSync(path + ".json", "utf8")),
    );
    assert.deepEqual(report.raw.scenarios, policies);
    assert.equal(report.decision, key);
    assert.equal(matrixMarkdown(report), readFileSync(path + ".md", "utf8"));
    return report;
  };
  const hold = read("hold"),
    pass = read("pass");
  assert.equal(hold.cases.length, 9);
  assert.equal(hold.gaps, 0);
  assert.equal(hold.holds, 2);
  assert.deepEqual(
    hold.cases
      .filter((c) => c.decision === "hold")
      .map((c) => [c.name, c.delta.indexOf("new"), c.newlyLate]),
    [
      ["Two blocked", 3, "400000000"],
      ["Two per call", 3, "400000000"],
    ],
  );
  assert.equal(pass.cases.filter((c) => c.decision === "pass").length, 9);
  assert.notEqual(hold.raw.builds[0].sha256, hold.raw.builds[1].sha256);
  for (const build of pass.raw.builds)
    assert.deepEqual(build, hold.raw.builds[0]);
  for (const [i, pair] of pass.raw.observations.entries()) {
    assert.deepEqual(pair[0], hold.raw.observations[i][0]);
    assert.deepEqual(pair[1], pair[0]);
  }
});
