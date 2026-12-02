import { expect, test } from "bun:test";
import { encode } from "gpt-tokenizer";
import { presentProviders } from "../../src/core/present";
import { GUIDE, renderServerInstructions } from "../../src/guide";
import { createLogger } from "../../src/logger";
import { createJavaProvider } from "../../src/providers/java";
import { createPyProvider } from "../../src/providers/py";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const logger = createLogger(runtime, "error");
const providers = [
  createTsProvider({ engine: undefined, serverPath: undefined, logger }),
  createPyProvider({ engine: undefined, serverPath: undefined, logger }),
  createJavaProvider({ serverPath: undefined, javaHome: undefined, logger }),
];
const withFiles = (files: string[]) => ({
  exists: async (p: string) => files.includes(p),
});

test("only languages with a marker in the directory are present", async () => {
  const java = await presentProviders(withFiles(["/w/pom.xml"]), "/w", providers);
  expect(java.map((p) => p.id)).toEqual(["java"]);
  const none = await presentProviders(withFiles([]), "/w", providers);
  expect(none).toEqual([]);
});

test("the instructions name the engine and link of active languages only", async () => {
  const active = await presentProviders(
    withFiles(["/w/pom.xml", "/w/pyproject.toml"]),
    "/w",
    providers,
  );
  const text = renderServerInstructions(active);
  expect(text).toContain("- Java: jdtls (https://github.com/eclipse-jdtls/eclipse.jdt.ls)");
  expect(text).toContain("- Python: basedpyright (https://github.com/DetachHead/basedpyright)");
  expect(text).not.toContain("TypeScript");
  expect(text).not.toContain("typescript-language-server");
  expect(renderServerInstructions([])).toBe(GUIDE);
});

test("the TypeScript line names both servers; all lines stay within 90 tokens", () => {
  const lines = renderServerInstructions(providers).slice(GUIDE.length);
  expect(lines).toContain(
    "- TypeScript: typescript-language-server (https://github.com/typescript-language-server/typescript-language-server), tsgo (https://github.com/microsoft/typescript-go)",
  );
  expect(encode(lines).length).toBeLessThanOrEqual(90);
});
