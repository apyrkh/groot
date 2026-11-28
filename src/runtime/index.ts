import { createBunRuntime } from "./bun";
import { createNodeRuntime } from "./node";
import type { Runtime } from "./types";

export type { Runtime, RuntimeName, StderrConsole, StdoutConsoleMethod } from "./types";

export function detectRuntime(): Runtime {
  return typeof Bun !== "undefined" ? createBunRuntime() : createNodeRuntime();
}
