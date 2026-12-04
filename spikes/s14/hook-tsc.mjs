#!/usr/bin/env node
// S14: PostToolUse command hook. Runs the project's own `tsc --noEmit` after an Edit/Write on a
// TS file and returns the errors to the model as additionalContext. Spike code, not a product.
// Env: S14_TSCONFIG (default tsconfig.json), S14_LOG (append one JSON line per run).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const input = JSON.parse(await new Promise((res) => {
  let s = "";
  process.stdin.on("data", (c) => (s += c)).on("end", () => res(s));
}));
const file = input.tool_input?.file_path ?? "";
if (!/\.(ts|tsx|mts)$/.test(file)) process.exit(0);
const t = performance.now();
const r = spawnSync(join(input.cwd, "node_modules/.bin/tsc"), ["--noEmit", "-p", process.env.S14_TSCONFIG ?? "tsconfig.json"], { cwd: input.cwd, encoding: "utf8" });
const errors = r.stdout.split("\n").filter((l) => /error TS/.test(l));
const ms = Math.round(performance.now() - t);
const rel = file.startsWith(`${input.cwd}/`) ? file.slice(input.cwd.length + 1) : file;
if (process.env.S14_LOG) {
  appendFileSync(process.env.S14_LOG, `${JSON.stringify({ tool: input.tool_name, file: rel, ms, errors: errors.length, inEdited: errors.filter((l) => l.startsWith(rel)).length })}\n`);
}
if (errors.length === 0) process.exit(0);
const shown = errors.slice(0, 10).join("\n");
const more = errors.length > 10 ? `\n... and ${errors.length - 10} more` : "";
console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: `tsc reports ${errors.length} error(s) after this edit:\n${shown}${more}` } }));
