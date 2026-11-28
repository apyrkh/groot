import { describe, expect, test } from "bun:test";
import { createLogger, parseLogLevel } from "../src/logger";
import { detectRuntime, type Runtime } from "../src/runtime";

function fakeRuntime(lines: string[]): Runtime {
  return { ...detectRuntime(), writeStderr: (t) => void lines.push(t) };
}

describe("logger", () => {
  test("default level writes info and error, not debug", () => {
    const lines: string[] = [];
    const log = createLogger(fakeRuntime(lines), parseLogLevel(undefined));
    log.error("e");
    log.info("i");
    log.debug("d");
    expect(lines.join("")).toContain("error: e");
    expect(lines.join("")).toContain("info: i");
    expect(lines.join("")).not.toContain("debug");
  });

  test("error level writes only errors", () => {
    const lines: string[] = [];
    const log = createLogger(fakeRuntime(lines), parseLogLevel("error"));
    log.error("e");
    log.info("i");
    expect(lines).toHaveLength(1);
  });

  test("debug level writes everything", () => {
    const lines: string[] = [];
    const log = createLogger(fakeRuntime(lines), parseLogLevel("debug"));
    log.error("e");
    log.info("i");
    log.debug("d");
    expect(lines).toHaveLength(3);
  });

  test("value is case-insensitive", () => {
    expect(parseLogLevel("DEBUG")).toBe("debug");
    expect(parseLogLevel(" Error ")).toBe("error");
  });

  test("unknown value falls back to info", () => {
    expect(parseLogLevel("loud")).toBe("info");
    expect(parseLogLevel("")).toBe("info");
  });

  test("logs go to stderr only", () => {
    const lines: string[] = [];
    createLogger(fakeRuntime(lines), "info").info("x");
    expect(lines).toEqual(["[groot-mcp] info: x\n"]);
  });
});
