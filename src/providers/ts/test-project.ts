// A test file that only a sibling test config (`tsconfig.test.json`) owns: tsserver never loads
// that config, so it checks the file in an inferred project, with false errors. groot reads the
// config with the project's own `tsc --showConfig` and opens it in tsserver as an external
// project; tsgo has no such API, so there the file is "not checked".

import { dirname, resolve } from "../../core/paths";
import type { NotChecked } from "../../lsp/diagnostics";
import type { DiagnosticsPullInput, EngineContext } from "../types";
import { testConfigsOf } from "./test-configs";

/** The end of every "not checked" reason. */
const OWN_CHECK = "run the project's own check for that config";
const SHOW_CONFIG_TIMEOUT_MS = 20_000;

/** For tsgo: a test-config file is not checked (tsgo loads no other config). */
export async function tsgoTestConfigCheck(
  ctx: EngineContext,
  input: DiagnosticsPullInput,
): Promise<NotChecked | undefined> {
  const [config] = await testConfigsOf(ctx.runtime, ctx.root, input.path);
  return config ? { config, why: `which tsgo cannot load; ${OWN_CHECK}` } : undefined;
}

interface ShownConfig {
  options: Record<string, unknown>;
  /** Absolute paths. */
  files: string[];
}

/** Compiler options that hold a path (`--showConfig` prints them relative to the config). */
const PATH_OPTIONS = [
  "baseUrl",
  "rootDir",
  "outDir",
  "outFile",
  "declarationDir",
  "tsBuildInfoFile",
];
const PATH_LIST_OPTIONS = ["typeRoots", "rootDirs"];

/**
 * The options with every path made absolute: an external project has no config file, so
 * tsserver would read a relative path from its own working directory, not the config's folder.
 */
export function absoluteOptions(
  options: Record<string, unknown>,
  dir: string,
): Record<string, unknown> {
  const out = { ...options };
  const abs = (v: unknown) => (typeof v === "string" ? resolve(dir, v) : v);
  for (const k of PATH_OPTIONS) if (k in out) out[k] = abs(out[k]);
  for (const k of PATH_LIST_OPTIONS)
    if (Array.isArray(out[k])) out[k] = (out[k] as unknown[]).map(abs);
  // `paths` targets are relative to `baseUrl` when it is set, else to the config's folder.
  const paths = out.paths;
  if (paths && typeof paths === "object" && !Array.isArray(paths)) {
    const base = typeof out.baseUrl === "string" ? out.baseUrl : dir;
    out.paths = Object.fromEntries(
      Object.entries(paths).map(([k, v]) => [
        k,
        Array.isArray(v) ? v.map((t) => (typeof t === "string" ? resolve(base, t) : t)) : v,
      ]),
    );
  }
  return out;
}

/** `tsc -p <config> --showConfig` with the TypeScript the server runs; undefined on a failure. */
function showConfig(
  ctx: EngineContext,
  tscScript: string,
  config: string,
): Promise<ShownConfig | undefined> {
  return new Promise((done) => {
    const decoder = new TextDecoder();
    let text = "";
    const proc = ctx.runtime.spawn(
      ctx.runtime.execPath,
      [tscScript, "-p", config, "--showConfig"],
      {
        cwd: dirname(config),
      },
    );
    const timer = setTimeout(() => proc.kill("SIGKILL"), SHOW_CONFIG_TIMEOUT_MS);
    proc.onStdout((c) => {
      text += decoder.decode(c, { stream: true });
    });
    proc.onExit((code) => {
      clearTimeout(timer);
      if (code !== 0) return done(undefined);
      try {
        const cfg = JSON.parse(text + decoder.decode()) as {
          compilerOptions?: unknown;
          files?: unknown;
        };
        const files = Array.isArray(cfg.files)
          ? cfg.files.filter((f) => typeof f === "string")
          : [];
        done({
          options: absoluteOptions(
            (cfg.compilerOptions ?? {}) as Record<string, unknown>,
            dirname(config),
          ),
          files: files.map((f) => resolve(dirname(config), f)),
        });
      } catch {
        done(undefined);
      }
    });
  });
}

/**
 * Per tsserver server: the test configs opened as external projects, and the project to ask
 * for each checked file. `diagnosticsCheck` opens the project (once per config) and says "not
 * checked" when that fails; `projectOf` then names it for the diagnostics requests.
 */
export function tsserverTestProjects(ctx: EngineContext, tsserverPath: string) {
  const tsc = `${dirname(dirname(tsserverPath))}/bin/tsc`;
  const opened = new Map<string, Promise<Set<string> | undefined>>();
  const projects = new Map<string, string>();

  const open = async (input: DiagnosticsPullInput, config: string) => {
    const shown = await showConfig(ctx, tsc, config);
    if (!shown) return undefined;
    const res = (await input
      .request("workspace/executeCommand", {
        command: "typescript.tsserverRequest",
        arguments: [
          "openExternalProject",
          {
            projectFileName: config,
            rootFiles: shown.files.map((fileName) => ({ fileName })),
            options: shown.options,
          },
        ],
      })
      .catch(() => null)) as { success?: boolean } | null;
    return res && res.success !== false ? new Set(shown.files) : undefined;
  };

  return {
    projectOf: (path: string): string | undefined => projects.get(path),
    async check(input: DiagnosticsPullInput): Promise<NotChecked | undefined> {
      const configs = await testConfigsOf(ctx.runtime, ctx.root, input.path);
      if (configs.length === 0) return undefined;
      let failed: string | undefined;
      for (const config of configs) {
        let pending = opened.get(config);
        if (!pending) {
          pending = open(input, config);
          opened.set(config, pending);
        }
        const files = await pending;
        if (!files) failed ??= config;
        else if (files.has(input.path)) {
          projects.set(input.path, config);
          return undefined;
        }
      }
      // tsc read every config and none lists the file: it is not theirs, so checked as before.
      if (failed === undefined) return undefined;
      return { config: failed, why: `which groot could not load; ${OWN_CHECK}` };
    },
  };
}
