// Assemble one HTML document with the same verified data as the static site.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const text = (file) => readFileSync("dist/" + file, "utf8");
const files = Object.fromEntries(
  [
    "report.json",
    "lab.json",
    "archive.json",
    "horizon.json",
    "summary.md",
    "SHA256SUMS",
  ].map((name) => {
    const mime = name.endsWith(".json") ? "application/json" : "text/plain";
    return [
      name,
      "data:" +
        mime +
        ";base64," +
        readFileSync("dist/" + name).toString("base64"),
    ];
  }),
);
const html = text("index.html")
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
writeFileSync("dist/PayoutDiff.html", html);
