import { expect, test } from "bun:test";
import { detectRuntime } from "../src/runtime";

test("detects Bun when running under bun test", () => {
  expect(detectRuntime().name).toBe("bun");
});
