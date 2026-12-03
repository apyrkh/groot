import type { Logger } from "../../logger";
import { caseInsensitivePlatform } from "../config-files";
import type { Engine, EngineLink, LanguageProvider } from "../types";
import { pyScopeOf, readPyPaths } from "./config";
import { createPyEngines, type PyEngineId } from "./engines";
import { pyImportLine, pyOutlineLabel } from "./outline";

const LANGUAGE_IDS: Record<string, string> = {
  ".py": "python",
  ".pyi": "python",
};

const IDENTIFIER = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;
const KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " ",
  ),
);

export interface PyProviderOptions {
  /** Value of GROOT_PY_ENGINE: `basedpyright` or `pyright`. */
  engine?: string | undefined;
  /** Value of GROOT_PY_SERVER_PATH: the language server binary. */
  serverPath?: string | undefined;
  logger: Logger;
}

function extensionOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

const ENGINE_IDS: readonly string[] = ["basedpyright", "pyright"];

export function createPyProvider(opts: PyProviderOptions): LanguageProvider {
  let id: PyEngineId | undefined;
  if (opts.engine !== undefined && opts.engine !== "") {
    if (ENGINE_IDS.includes(opts.engine)) id = opts.engine as PyEngineId;
    else opts.logger.warn(`unknown GROOT_PY_ENGINE "${opts.engine}", using the default`);
  }
  const links: Record<PyEngineId, EngineLink> = {
    basedpyright: { name: "basedpyright", url: "https://github.com/DetachHead/basedpyright" },
    pyright: { name: "pyright", url: "https://github.com/microsoft/pyright" },
  };
  return {
    id: "py",
    label: "Python",
    engineLinks: [links[id ?? "basedpyright"]],
    extensions: Object.keys(LANGUAGE_IDS),
    rootMarkers: ["pyproject.toml", "pyrightconfig.json", "setup.py", "setup.cfg"],
    projectMarkers: ["pyproject.toml", "pyrightconfig.json", "setup.py"],
    ignoredDirs: [
      ".git",
      ".venv",
      "venv",
      "__pycache__",
      "node_modules",
      "site-packages",
      ".tox",
      ".nox",
      ".mypy_cache",
      ".pytest_cache",
      ".ruff_cache",
    ],
    readiness: { quietMs: 500, capMs: 15_000 },
    languageIdFor: (path) => LANGUAGE_IDS[extensionOf(path)],
    // One server analyzes the whole workspace as one project, whatever pyproject files it holds.
    projectKey: () => "",
    // Files the server does not load (outside `include`, in `exclude`) it searches only while
    // they are open: each is isolated, so the dependents step opens it when it uses the name.
    fileScope: async (runtime, root, _scan, engineId) =>
      pyScopeOf(await readPyPaths(runtime, root, engineId), {
        engineId,
        ignoreCase: caseInsensitivePlatform(runtime.platform),
      }),
    outlineLabel: pyOutlineLabel,
    importLine: pyImportLine,
    // basedpyright: one quick fix per module, titled as the import line it adds.
    importFixModule: (title) =>
      /^(?:from (\S+) import [\w.]+|import ([\w.]+))$/.exec(title)?.slice(1).find(Boolean),
    validateNewName(name) {
      if (!IDENTIFIER.test(name)) return `"${name}" is not a valid identifier`;
      if (KEYWORDS.has(name)) return `"${name}" is a reserved word`;
      return undefined;
    },
    engines: (ctx): Promise<Engine[]> => createPyEngines(ctx, id, opts.serverPath),
  };
}
