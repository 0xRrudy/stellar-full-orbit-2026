import { test } from "node:test";
import assert from "node:assert/strict";
import { loadArchive, replay } from "../engine/evidence.js";
import { historical } from "../engine/trustlines.js";
import { validateDemo, type DemoReport } from "../engine/report.js";
import { experimentOptions } from "../engine/host-experiment.js";
import { parseInput } from "../engine/input.js";
import { readAmounts } from "../engine/payroll.js";

const archive = loadArchive("evidence");
const demo = {
  ...replay(archive).report,
  checks: {
    fifo: historical(archive).snapshot,
    healthy: historical(archive, "healthy").snapshot,
  },
};

test("the browser recalculates the walkthrough without trusting cached verdicts", () => {
  const data = structuredClone(demo);
  Object.assign(data.runs[1], {
    verdict: "pass",
    issues: [],
    claims: [],
    curve: [],
  });
  assert.deepEqual(validateDemo(data), demo);
});
test("misplaced demos, invalid receipts, fees and conflicting enrollments never render", () => {
  const changes: ((d: DemoReport) => void)[] = [
    (d) => {
      d.runs[1] = d.runs[0];
    },
    (d) => {
      d.runs.reverse();
    },
    (d) => {
      d.runs[0].steps[0].hash = d.shared[0].hash;
    },
    (d) => {
      d.runs[1].setup.enroll.order = 0;
    },
    (d) => {
      d.runs[2].setup.fund.ledger = 1;
    },
    (d) => {
      d.runs[1].steps[3].hash = "invalid";
    },
    (d) => {
      d.runs[1].steps[5].cost = undefined;
    },
    (d) => {
      d.runs[2].steps[0].cost!.charged = "1";
    },
    (d) => {
      d.runs[1].digest = d.runs[0].digest;
    },
    (d) => {
      d.runs[2].addresses[1] = d.runs[1].addresses[0];
    },
    (d) => {
      d.shared.pop();
    },
    (d) => {
      d.count--;
    },
    (d) => {
      d.checks.fifo.ledger++;
    },
    (d) => {
      d.checks.healthy.rows[0].status = "missing";
    },
    (d) => {
      d.checks.fifo.rows[1].amount = "0.1";
    },
    (d) => {
      d.checks.fifo.assetId = d.runs[0].vault;
    },
    (d) => {
      d.generated = "bad date";
    },
  ];
  for (const change of changes) {
    const data = structuredClone(demo);
    change(data);
    assert.throws(() => validateDemo(data), String(change));
  }
});
test("a malformed JSON file cannot quote private values in an error", () => {
  assert.throws(() => parseInput('{"key":private-name}'), {
    message: "Invalid JSON",
  });
});
test("imported plans and snapshots reject repeated fields, including escaped names", () => {
  for (const raw of [
    '{"amounts":["1"],"amounts":["100"]}',
    '{"rows":[{"status":"ready","st\\u0061tus":"missing"}]}',
    '{"outer":{"ledger":1,"ledger":2}}',
  ]) {
    assert.throws(() => parseInput(raw), { message: "Repeated field" });
  }
  assert.deepEqual(parseInput('{"a":{"row":1},"b":{"row":2}}'), {
    a: { row: 1 },
    b: { row: 2 },
  });
});
test("policy limits, ledger numbers and observation indices cannot round into valid integers", () => {
  for (const raw of [
    '{"attempts":1.99999999999999999}',
    '{"blocked":[1.00000000000000001]}',
    '{"index":1e-400}',
    '{"ledger":9007199254740993}',
    '{"retries":-0}',
  ])
    assert.throws(() => parseInput(raw), /whole numbers/);
  const data = {
    index: 0,
    amount: "0.0000001",
    note: 'e+1 "-0.1"',
    ledger: 6259785,
  };
  assert.deepEqual(parseInput(JSON.stringify(data)), data);
});
test("CLI rejects duplicate arguments instead of changing the deadline or policy", () => {
  for (const key of ["blocked", "retries", "size", "attempts", "plan"]) {
    assert.throws(
      () => experimentOptions(["--" + key, "1", "--" + key + "=2"]),
      /only once/,
    );
  }
  assert.equal(experimentOptions(["--attempts", "4"]).attempts, 4);
});
test("empty or invalid CSV instructions cannot renumber subsequent recipients", () => {
  for (const value of [
    "",
    "   ",
    '""',
    "0",
    "-1",
    "1e3",
    "1.00000001",
    "private-token",
  ]) {
    assert.throws(
      () => readAmounts("amount\r\n10\r\n" + value + "\r\n30\r\n"),
      (e) =>
        e instanceof Error &&
        /data row 2/.test(e.message) &&
        !e.message.includes("private-token"),
    );
  }
  assert.deepEqual(
    readAmounts('amount,id\r\n10,"line1\r\nline2"\r\n30,b\r\n'),
    ["10", "30"],
  );
  assert.throws(() => readAmounts("amount,id\n1,x\n\n2,z\n"));
});
