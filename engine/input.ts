// JSON.parse errors can quote parts of a private file. Keep those values
// out of the interface, logs and CI summaries.
export function parseInput(text: string, message = "Invalid JSON") {
  let value: any;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error(message);
  }
  // JSON.parse silently keeps the final value of a repeated field. An import
  // with two policies or two snapshots must never depend on field order.
  const stack: Set<string>[] = [];
  for (const match of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)) {
    if (match[2]) {
      const key = JSON.parse(match[1]) as string;
      const fields = stack.at(-1);
      if (fields?.has(key)) throw Error("Repeated field");
      fields?.add(key);
    } else if (match[0] === "{") stack.push(new Set());
    else if (match[0] === "}") stack.pop();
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
