import { expect, test } from "bun:test";
import { encode } from "gpt-tokenizer";
import { toolList } from "../../src/mcp/server";
import { allTools } from "../../src/tools";

/** Tool schemas are paid once per session. All tools together stay under this (o200k proxy). */
export const SCHEMA_BUDGET = 1800;

test("tool schemas stay within the token budget", () => {
  const tokens = encode(JSON.stringify(toolList(allTools))).length;
  expect(tokens).toBeLessThanOrEqual(SCHEMA_BUDGET);
});
