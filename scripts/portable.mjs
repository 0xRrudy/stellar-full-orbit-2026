// Assemble one HTML document with the same verified data as the static site.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const text = (file) => readFileSync("dist/" + file, "utf8");
const files = Object.fromEntries(
  [
    "report.json",
    "lab.json",
    "archive.json",
    "horizon.json",
    "exports.json",
    "schedules.json",
    "summary.md",
    "SHA256SUMS",
  ].map((name) => {
    // Chromium adds .txt to extensionless text/plain data downloads.
    const mime =
      name === "SHA256SUMS"
        ? "application/octet-stream"
        : name.endsWith(".json")
          ? "application/json"
          : "text/plain";
    return [
      name,
      "data:" +
        mime +
        ";base64," +
        readFileSync("dist/" + name).toString("base64"),
    ];
  }),
);
const built = text("index.html");
const policy = (scripts) =>
  "default-src 'none'; " +
  "script-src " +
  scripts +
  " 'wasm-unsafe-eval'; " +
  "style-src 'self' 'unsafe-inline'; " +
  "font-src 'self' data:; img-src 'self' data:; " +
  "connect-src 'self' data: https://horizon-testnet.stellar.org; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const withPolicy = (page, scripts) => {
  assert(page.includes("<title>"), "Missing HTML head for security policy");
  return page.replace(
    "<title>",
    '<meta http-equiv="Content-Security-Policy" content="' +
      policy(scripts) +
      '">\n    <title>',
  );
};
const html = built
  .replace(
    /<script type="module" crossorigin src="([^"]+)"><\/script>/,
    (_, path) =>
      '<script type="module">globalThis.files=' +
      JSON.stringify(files) +
      ";\n" +
      text(path).replace(/<\/script/gi, "<\\/script") +
      "</script>",
  )
  .replace(
    /<link rel="stylesheet" crossorigin href="([^"]+)">/,
    (_, path) => "<style>" + text(path) + "</style>",
  );
assert(
  html.includes("globalThis.files=") &&
    html.includes("<style>") &&
    !html.includes('src="./assets/'),
);
const inline = html.match(/<script type="module">([\s\S]*?)<\/script>/);
assert(inline, "Expected one embedded script");
const digest = createHash("sha256").update(inline[1]).digest("base64");
writeFileSync("dist/index.html", withPolicy(built, "'self'"));
writeFileSync(
  "dist/PayoutDiff.html",
  withPolicy(html, "'sha256-" + digest + "'"),
);
