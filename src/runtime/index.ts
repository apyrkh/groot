import { createBunRuntime } from "./bun";
import { createNodeRuntime } from "./node";
import type { Runtime } from "./types";

export type {
  DirEntry,
  FileStat,
  Runtime,
  RuntimeName,
  SpawnedProcess,
  SpawnOptions,
  StderrConsole,
  StdoutConsoleMethod,
} from "./types";

export function detectRuntime(): Runtime {
  return typeof Bun !== "undefined" ? createBunRuntime() : createNodeRuntime();
}
