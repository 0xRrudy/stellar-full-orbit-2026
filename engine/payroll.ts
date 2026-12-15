import { parse } from "csv-parse/sync";
import { roles } from "./plan.js";
import { parseScenarios, valid } from "./scenarios.js";

// The output is built from decimal amounts and positional labels only.
// Do not pass parser exceptions to callers. They can include the original row.
export function payrollGroups(input: string) {
  valid(Buffer.byteLength(input) <= 65536, "CSV exceeds 64 KiB");
  let table: string[][];
  try {
    table = parse(input, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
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
  valid(
    table.length >= 4 && table.length <= 24 && table.length % 4 === 0,
    "Use 4 to 24 rows in complete groups of four. No rows are dropped.",
  );
  const amounts = table.map((row) => row[header.indexOf("amount")]);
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
