import { dirname, join } from "node:path";
import type { BesideRule } from "../../src/core/ignored";
import type { Engine, EngineSetup, LanguageProvider } from "../../src/providers/types";
import type { Scenario } from "./server";

const defaultServerPath = () => join(dirname(import.meta.path), "server.ts");

export interface FakeOptions {
  /** Path of the fake server script; the node harness passes it in. */
  serverPath?: string;
  quietMs?: number;
  capMs?: number;
  /** Readiness strategy of the fake engine. */
  readiness?: "pull-diagnostics";
  /** Like ts-ls: `workspace/symbol` searches only projects that have an open file. */
  workspaceSymbolPerProject?: boolean;
  /** Progress titles (`t0`, `t1`, …) the engine says belong to one request, not to loading. */
  ignoreProgressTitles?: string[];
  /** Engines tried before the fake engine (for fallback tests). */
  before?: Engine[];
  /** Ready-signal strategy: ready on this notification when its params have `ready: true`. */
  readySignal?: string;
  /** The provider's import ceiling (with `readySignal`). */
  importCeilingMs?: number;
  /** Changes the engine setup (for example a getter that throws). */
  wrapSetup?: (setup: EngineSetup) => EngineSetup;
  /** The provider's `ignoredBesideBuildFile`. */
  ignoredBeside?: BesideRule;
  /** The provider's `importLine`: lines that start with `import `. */
  importLine?: boolean;
  /** The provider's `importFixModule`: `Add import from "m"` and `Update import from "m"`. */
  importFix?: boolean;
}

/** Test-only provider for `.fake` files. It proves the provider interface has no TS in it. */
export function createFakeProvider(
  scenario: Scenario = {},
  opts: FakeOptions = {},
): LanguageProvider {
  const engine: Engine = {
    id: "fake-engine",
    prepare: async () => {
      const setup: EngineSetup = {
        command: "bun",
        args: [opts.serverPath ?? defaultServerPath()],
        env: { FAKE_LSP: JSON.stringify(scenario) },
        configuration: (section) => ({ section }),
        ...(opts.readiness ? { readiness: opts.readiness } : {}),
        ...(opts.workspaceSymbolPerProject ? { workspaceSymbolPerProject: true } : {}),
        ...(opts.ignoreProgressTitles
          ? {
              ignoreProgress: (t: string | undefined) =>
                opts.ignoreProgressTitles?.includes(t ?? "") === true,
            }
          : {}),
        ...(opts.readySignal
          ? {
              readySignal: {
                method: opts.readySignal,
                test: (p: unknown) => (p as { ready?: boolean } | null)?.ready === true,
              },
            }
          : {}),
      };
      return opts.wrapSetup ? opts.wrapSetup(setup) : setup;
    },
  };
  return {
    id: "fake",
    label: "Fake",
    engineLinks: [],
    extensions: [".fake"],
    rootMarkers: ["fake.root"],
    projectMarkers: ["proj.json"],
    ignoredDirs: ["node_modules", ".git"],
    ...(opts.ignoredBeside ? { ignoredBesideBuildFile: opts.ignoredBeside } : {}),
    ...(opts.importLine
      ? { importLine: (lines: readonly string[], i: number) => /^import /.test(lines[i] ?? "") }
      : {}),
    ...(opts.importFix
      ? { importFixModule: (t: string) => /^(?:Add|Update) import from "(.+)"$/.exec(t)?.[1] }
      : {}),
    readiness: {
      quietMs: opts.quietMs ?? 100,
      capMs: opts.capMs ?? 3000,
      ...(opts.importCeilingMs !== undefined ? { importCeilingMs: opts.importCeilingMs } : {}),
    },
    languageIdFor: (p) => (p.endsWith(".fake") ? "fake" : undefined),
    projectKey(relPath, isProjectDir) {
      let dir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      while (dir !== "" && !isProjectDir(dir)) {
        dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
      }
      return `${dir}:build`;
    },
    engines: async () => [...(opts.before ?? []), engine],
  };
}
