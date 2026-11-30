import type { Logger } from "../../logger";
import type { Engine, EngineContext, LanguageProvider } from "../types";
import { createEngine, type TsEngineId } from "./engines";
import { tsImportLine, tsOutlineLabel } from "./outline";
import { isolatedTsDirs } from "./test-configs";
import { majorOf, workspaceTypeScript } from "./typescript";

const LANGUAGE_IDS: Record<string, string> = {
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescriptreact",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascriptreact",
};

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u;
const RESERVED = new Set(
  "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await".split(
    " ",
  ),
);

const SPEC_FILE = /\.(test|spec)\.[^/]+$/;
const SPEC_DIR = /(^|\/)(test|tests|__tests__)\//;
/** Tool configs (`vite.config.ts`, `.eslintrc.cjs`) and declaration files. */
const AUXILIARY_FILE = /(?:^|\/)(?:[^/]*\.config\.[^/.]+|\.[^/]+|[^/]*\.d\.[cm]?ts)$/;

export interface TsProviderOptions {
  /** Value of GROOT_TS_ENGINE. */
  engine?: string | undefined;
  /** Value of GROOT_TS_SERVER_PATH: the engine binary. */
  serverPath?: string | undefined;
  logger: Logger;
}

export function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

const ENGINE_IDS: readonly string[] = ["ts-ls", "vtsls", "tsgo"];

export function createTsProvider(opts: TsProviderOptions): LanguageProvider {
  let id: TsEngineId | undefined;
  if (opts.engine !== undefined && opts.engine !== "") {
    if (ENGINE_IDS.includes(opts.engine)) id = opts.engine as TsEngineId;
    else opts.logger.warn(`unknown GROOT_TS_ENGINE "${opts.engine}", using the default`);
  }
  const chosen: Engine | undefined = id ? createEngine(id, opts.serverPath) : undefined;
  const tsLs = createEngine("ts-ls", opts.serverPath);
  const tsgo = createEngine("tsgo", undefined);
  // The fallback of tsgo never gets the override: that path is a TypeScript 7 tsc.
  const tsLsFallback = createEngine("ts-ls", undefined);

  async function engines(ctx: EngineContext): Promise<Engine[]> {
    if (id === "tsgo" && chosen) return [chosen, tsLsFallback];
    if (chosen) return [chosen];
    // Default: tsgo on a TypeScript 7 workspace. The override has meant the ts-ls binary.
    if (opts.serverPath) return [tsLs];
    const ws = await workspaceTypeScript(ctx);
    return majorOf(ws?.version) >= 7 ? [tsgo, tsLsFallback] : [tsLs];
  }

  return {
    id: "ts",
    extensions: Object.keys(LANGUAGE_IDS),
    rootMarkers: ["package.json", "tsconfig.json", "jsconfig.json"],
    projectMarkers: ["package.json"],
    ignoredDirs: ["node_modules", ".git", "dist", "build", "coverage"],
    readiness: { quietMs: 500, capMs: 15_000 },
    languageIdFor: (path) => LANGUAGE_IDS[extensionOf(path)],
    projectKey(relPath, isProjectDir, isIsolated) {
      let dir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      while (dir !== "" && !isProjectDir(dir)) {
        dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
      }
      const rel = dir === "" ? relPath : relPath.slice(dir.length + 1);
      const spec = SPEC_FILE.test(rel) || SPEC_DIR.test(rel);
      // Without a tsconfig that owns it, a test file is an inferred project of its own.
      if (spec && isIsolated?.(dir)) return `${dir}:spec:${rel}`;
      return `${dir}:${spec ? "spec" : "build"}`;
    },
    isolatedDirs: (runtime, root, projectDirs) => isolatedTsDirs(runtime, root, projectDirs),
    auxiliaryFile: (relPath) => AUXILIARY_FILE.test(relPath),
    outlineLabel: tsOutlineLabel,
    importLine: tsImportLine,
    validateNewName(name, oldName) {
      // A private name (`#count`) stays private: any identifier name after the `#`.
      if (oldName.startsWith("#")) {
        return name.startsWith("#") && IDENTIFIER.test(name.slice(1))
          ? undefined
          : `"${name}" must be a private name like "#${name.replace(/^#/, "")}" (the old name is ${oldName})`;
      }
      if (!IDENTIFIER.test(name)) return `"${name}" is not a valid identifier`;
      if (RESERVED.has(name)) return `"${name}" is a reserved word`;
      return undefined;
    },
    engines,
  };
}
