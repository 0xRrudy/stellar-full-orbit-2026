// Import from an isolated JS integration test. No packages or network access.
// Keep asset and recipient keys in the test, emit only one-based row numbers.
function check(ok, message) {
  if (!ok) throw Error(message);
}
function units(value) {
  check(
    typeof value === "string" && /^(0|[1-9]\d{0,37})$/.test(value),
    "Expected unsigned base-unit strings",
  );
  return BigInt(value);
}
function identity(key) {
  check(
    typeof key === "string" && key.trim().length > 0,
    "Missing test identity",
  );
  return key;
}
function mapping(initial) {
  const list = initial?.balances;
  check(
    Array.isArray(list) && list.length > 0 && list.length <= 1000,
    "Expected 1–1,000 destinations",
  );
  const keys = Array.from(list, (row) => identity(row?.key));
  check(new Set(keys).size === keys.length, "Duplicate destination");
  return { asset: identity(initial.asset), keys };
}

function record(run, { asset, keys }) {
  function read(snapshot) {
    check(
      snapshot?.asset === asset &&
        Array.isArray(snapshot.balances) &&
        snapshot.balances.length === keys.length,
      "Incomplete snapshot or changed asset",
    );
    const balances = keys.map((key, i) => {
      const dest = snapshot.balances[i];
      check(dest?.key === key, "Destination order changed");
      return units(dest.balance);
    });
    return { balances, reserve: units(snapshot.reserve) };
  }
  let prior = read(run.initial);
  function observe(snapshot) {
    const now = read(snapshot);
    const credits = now.balances.map((v, i) => v - prior.balances[i]);
    check(
      credits.every((v) => v >= 0n),
      "Unexpected recipient debit",
    );
    const moved = credits.reduce((a, b) => a + b, 0n);
    check(prior.reserve - now.reserve === moved, "Unreconciled transfer");
    prior = now;
    return { credits, moved };
  }
  check(
    Array.isArray(run.window) &&
      run.window.length > 0 &&
      run.window.length <= 4000,
    "Expected 1–4,000 attempts",
  );
  const window = Array.from(run.window, (attempt) => {
    const row = attempt?.row;
    check(
      Number.isInteger(row) && row >= 1 && row <= keys.length,
      "Invalid attempted row",
    );
    const { credits, moved } = observe(attempt.snapshot);
    check(credits[row - 1] === moved, "Unexpected destination credited");
    return { row, credit: String(moved) };
  });
  const held = String(prior.reserve);
  const recovery = observe(run.afterRepair).credits.map(String);
  const finalReserve = String(prior.reserve);
  const retry = String(observe(run.afterRetry).moved);
  return {
    format: "payoutdiff.credits.v1",
    window,
    held,
    recovery,
    finalReserve,
    retry,
  };
}

// Both runs must use the same canonical asset ID and ordered set of payees.
// The test owns the issuer, funding, eligibility and exact attempt count.
export function recordPair(baseline, candidate) {
  const ids = mapping(baseline.initial);
  return { baseline: record(baseline, ids), candidate: record(candidate, ids) };
}
