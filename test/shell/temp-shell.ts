// The shell command, in process, over a temp project, for one engine.
import { join } from "node:path";
import { createToolCore } from "../../src/core/tool-core";
import { createLogger } from "../../src/logger";
import { createTsProvider } from "../../src/providers/ts";
import { detectRuntime } from "../../src/runtime";
import { shellDeps } from "../../src/shell/deps";
import { runShell } from "../../src/shell/shell";
import { allTools } from "../../src/tools";
import { commandCore } from "../command-core";
import { type TempOptions, tempProject } from "../fixture-helpers";

export const ENGINES = ["tsgo", "ts-ls"] as const;

const runtime = { ...detectRuntime(), writeStderr: () => {} };
const logger = createLogger(runtime, "error");

export function tempShell(
  engine: (typeof ENGINES)[number],
  files: Record<string, string>,
  opts: TempOptions = {},
) {
  const fx = tempProject(files, opts);
  const providers = [createTsProvider({ logger, engine })];
  const core = commandCore(() => createToolCore({ runtime, logger, providers, tools: allTools }));
  const deps = shellDeps(runtime, core, providers, fx.dir);
  return {
    dir: fx.dir,
    deps,
    sh: (...argv: string[]) => runShell(deps, argv),
    path: (rel: string) => join(fx.dir, rel),
    async cleanup() {
      await core.dispose();
      fx.cleanup();
    },
  };
}
