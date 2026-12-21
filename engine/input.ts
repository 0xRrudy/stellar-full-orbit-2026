// JSON.parse errors can quote parts of a private file. Keep those values
// out of the interface, logs and CI summaries.
export function parseInput(text: string, message = "Invalid JSON") {
  try {
    return JSON.parse(text);
  } catch {
    throw Error(message);
  }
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
