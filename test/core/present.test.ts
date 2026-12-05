import { expect, test } from "bun:test";
import { encode } from "gpt-tokenizer";
import { presentProviders } from "../../src/core/present";
import {
  renderInstructions,
  renderServerInstructions,
  SERVER_INSTRUCTIONS_MAX_CHARS,
} from "../../src/guide";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import type { LanguageProvider } from "../../src/providers/types";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const logger = createLogger(runtime, "error");
const ts = createTsProvider({ engine: undefined, serverPath: undefined, logger });
/** A second language, to prove the choice is by marker and not by name. */
const other: LanguageProvider = {
  ...ts,
  id: "other",
  label: "Other",
  extensions: [".other"],
  rootMarkers: ["other.toml"],
  projectMarkers: ["other.toml"],
  engineLinks: [{ name: "other-ls", url: "https://example.com/other-ls" }],
};
const providers = [ts, other];
const withFiles = (files: string[]) => ({
  exists: async (p: string) => files.includes(p),
});

test("only languages with a marker in the directory are present", async () => {
  const found = await presentProviders(withFiles(["/w/other.toml"]), "/w", providers);
  expect(found.map((p) => p.id)).toEqual(["other"]);
  const none = await presentProviders(withFiles([]), "/w", providers);
  expect(none).toEqual([]);
});

test("the instructions name the engine and link of active languages only", async () => {
  const active = await presentProviders(withFiles(["/w/other.toml"]), "/w", providers);
  const text = renderServerInstructions(active);
  expect(text).toContain("- Other: other-ls (https://example.com/other-ls)");
  expect(text.slice(text.indexOf("Language servers:"))).not.toContain("TypeScript");
  expect(text).not.toContain("typescript-language-server");
  expect(renderServerInstructions([])).toBe(renderInstructions("mcp"));
});

test("the TypeScript line names both servers; all lines stay within 90 tokens", () => {
  const all = renderServerInstructions([ts]);
  // A client that cuts long instructions keeps all of it, with every language present.
  expect(all.length).toBeLessThanOrEqual(SERVER_INSTRUCTIONS_MAX_CHARS);
  expect(all).toStartWith(`${renderInstructions("mcp")}Language servers:\n`);
  const lines = all.slice(renderInstructions("mcp").length);
  expect(lines).toContain(
    "- TypeScript: typescript-language-server (https://github.com/typescript-language-server/typescript-language-server), tsgo (https://github.com/microsoft/typescript-go)",
  );
  expect(encode(lines).length).toBeLessThanOrEqual(90);
});
