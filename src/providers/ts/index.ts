import type { Logger } from "../../logger";
import type { Engine, LanguageProvider } from "../types";
import { createEngine, type TsEngineId } from "./engines";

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

export function createTsProvider(opts: TsProviderOptions): LanguageProvider {
  let id: TsEngineId = "ts-ls";
  if (opts.engine !== undefined && opts.engine !== "") {
    if (opts.engine === "vtsls" || opts.engine === "ts-ls") id = opts.engine;
    else opts.logger.warn(`unknown GROOT_TS_ENGINE "${opts.engine}", using ts-ls`);
  }
  const engine: Engine = createEngine(id, opts.serverPath);

  return {
    id: "ts",
    extensions: Object.keys(LANGUAGE_IDS),
    rootMarkers: ["package.json", "tsconfig.json", "jsconfig.json"],
    projectMarkers: ["package.json"],
    ignoredDirs: ["node_modules", ".git", "dist", "build", "coverage"],
    readiness: { quietMs: 500, capMs: 15_000 },
    languageIdFor: (path) => LANGUAGE_IDS[extensionOf(path)],
    projectKey(relPath, isProjectDir) {
      let dir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      while (dir !== "" && !isProjectDir(dir)) {
        dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
      }
      const rel = dir === "" ? relPath : relPath.slice(dir.length + 1);
      const kind = SPEC_FILE.test(rel) || SPEC_DIR.test(rel) ? "spec" : "build";
      return `${dir}:${kind}`;
    },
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
    engine: () => engine,
  };
}
