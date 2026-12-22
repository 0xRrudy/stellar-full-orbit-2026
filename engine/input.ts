export function decodeInput(bytes: Uint8Array, message = "Invalid UTF-8") {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error(message);
  }
}

// JSON.parse errors can quote parts of a private file. Keep those values
// out of the interface, logs and CI summaries.
export function parseInput(
  text: string,
  message = "Invalid JSON",
  numbers: "unsigned" | "credit" | "horizon" = "unsigned",
) {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error(message);
  }
  // Inspect tokens in the original, valid JSON. JSON.parse alone drops
  // earlier keys and can round a fractional attempt count to a whole number.
  // Project files store all asset amounts as strings.
  const stack: Set<string>[] = [];
  let key = "";
  for (const match of text.matchAll(
    /("(?:[^"\\]|\\.)*")(\s*:)?|[{}]|-?\d[\d.eE+-]*/g,
  )) {
    const token = match[0];
    if (match[2]) {
      key = JSON.parse(match[1]) as string;
      const fields = stack.at(-1);
      if (fields?.has(key)) throw Error("Repeated field");
      fields?.add(key);
    } else if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else if (!match[1]) {
      if (numbers === "credit" && !/^[1-9]\d{0,3}$/.test(token))
        throw Error("Use positive integer row IDs and attempts");
      // Only ledger is read as a number from live Horizon JSON. Other
      // endpoints can include measurements outside our file format.
      if (
        (numbers === "unsigned" ||
          (numbers === "horizon" && key === "ledger")) &&
        (!/^\d+$/.test(token) || !Number.isSafeInteger(Number(token)))
      )
        throw Error("Use whole numbers without decimals or exponents");
    }
  }
  return value;
}

export function uniqueOptions(tokens: { kind: string; name?: string }[]) {
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind !== "option" || !token.name) continue;
    if (seen.has(token.name))
      throw Error("Supply --" + token.name + " only once");
    seen.add(token.name);
  }
}
