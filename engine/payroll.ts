import { parse } from "csv-parse/browser/esm/sync";
import { roles } from "./plan.js";
import { amountToUnits, parseScenarios, valid } from "./scenarios.js";

// The output is built from decimal amounts and positional labels only.
// Do not pass parser exceptions to callers. They can include the original row.
// The upstream SDP sample uses ".1". Keep the JSON and on-chain formats strict.
export function csvAmount(value: string) {
  const decimal = value.startsWith(".") ? "0" + value : value;
  amountToUnits(decimal);
  return decimal;
}
function parseRows(input: string) {
  valid(new TextEncoder().encode(input).length <= 65536, "CSV exceeds 64 KiB");
  let table: string[][];
  try {
    table = parse(input, {
      bom: true,
      trim: true,
      skip_empty_lines: false,
      max_record_size: 4096,
    });
  } catch {
    throw Error("Invalid CSV. Check quoting, lengths and column counts.");
  }
  const header = table.shift();
  valid(
    header &&
      new Set(header).size === header.length &&
      header.includes("amount"),
    "Expected unique column names and an amount column",
  );
  const allowed = [
    "phone",
    "email",
    "id",
    "amount",
    "verification",
    "paymentID",
    "walletAddress",
    "walletAddressMemo",
  ];
  valid(
    header.every((field) => allowed.includes(field)),
    "Unsupported CSV header",
  );
  valid(table.length >= 1 && table.length <= 1000, "Use 1–1,000 data rows");
  const column = header.indexOf("amount");
  for (const [i, row] of table.entries()) {
    try {
      row[column] = csvAmount(row[column]);
    } catch {
      throw Error(
        "Check the amount in data row " +
          (i + 1) +
          ". Use a positive decimal with up to 7 fractional digits",
      );
    }
  }
  return { header, table };
}
export function readAmounts(input: string) {
  const { header, table } = parseRows(input);
  return table.map((row) => row[header.indexOf("amount")]);
}
export function readDestinations(input: string) {
  const { header, table } = parseRows(input);
  valid(
    header.includes("walletAddress"),
    "Supply a walletAddress and amount column",
  );
  valid(
    table.length <= 100,
    "A single Testnet read supports up to 100 instructions",
  );
  valid(
    table.every((r) => !r[header.indexOf("walletAddressMemo")]),
    "Memo routing is unsupported",
  );
  return table.map((row) => ({
    address: row[header.indexOf("walletAddress")],
    amount: row[header.indexOf("amount")],
  }));
}
export function payrollGroups(input: string) {
  const amounts = readAmounts(input);
  valid(
    amounts.length >= 4 && amounts.length <= 24 && amounts.length % 4 === 0,
    "Use 4 to 24 rows in complete groups of four. No rows are dropped.",
  );

  const groups = [];
  for (let i = 0; i < amounts.length; i += 4) {
    const scenarios = Array.from({ length: 16 }, (_, mask) => {
      const blocked = roles.filter((_, index) => mask & (1 << index));
      return {
        name: blocked.length ? "Blocked " + blocked.join("") : "All eligible",
        policy: "independent",
        batch: 1,
        deadline: 4,
        blocked,
        amounts: amounts.slice(i, i + 4),
      };
    });
    parseScenarios(scenarios);
    groups.push(scenarios);
  }
  return groups;
}
