import type { Logger } from "../../logger";
import type { Engine, EngineContext, EngineLink, LanguageProvider } from "../types";
import { createEngine, type TsEngineId } from "./engines";
import { tsOutlineExports } from "./exports";
import { TS_TEXT_ONLY_EXTENSIONS, tsNamelessImplementations } from "./implementations";
import { extensionOf, LANGUAGE_IDS } from "./language";
import { tsRelativePaths } from "./module-paths";
import { tsExportedAs, tsModuleUses } from "./other-names";
import { tsImportLine, tsInterfaceHead, tsOutlineLabel, tsOutlineLocal } from "./outline";
import { tsBuildFiles, unownedTsFiles } from "./owners";
import { tsConfigLines } from "./project-configs";
import { tsSignatureLines } from "./signature";
import { tsOutlineTestCalls, tsTestCallback } from "./test-calls";
import { isolatedTsDirs } from "./test-configs";
import { majorOf, workspaceTypeScript } from "./typescript";

const IDENTIFIER = /^[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u;
const RESERVED = new Set(
  "break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await".split(
    " ",
  ),
);

const SPEC_FILE = /\.(test|spec)\.[^/]+$/;
const SPEC_DIR = /(^|\/)(test|tests|__tests__)\//;
/** A declaration that starts with `export` (`export class`, `export default function`, ...). */
const EXPORTED = /^\s*export\s/;
/** Tool configs (`vite.config.ts`, `.eslintrc.cjs`) and declaration files. */
const AUXILIARY_FILE = /(?:^|\/)(?:[^/]*\.config\.[^/.]+|\.[^/]+|[^/]*\.d\.[cm]?ts)$/;

/** A test file by its path from the root: `*.test.*`, `*.spec.*`, or under a test folder. */
const isTestPath = (relPath: string) => SPEC_FILE.test(relPath) || SPEC_DIR.test(relPath);

/** The nearest directory of `relPath` that holds a project marker ("" is the root). */
function projectDirOf(relPath: string, isProjectDir: (relDir: string) => boolean): string {
  let dir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
  while (dir !== "" && !isProjectDir(dir)) {
    dir = dir.includes("/") ? dir.slice(0, dir.lastIndexOf("/")) : "";
  }
  return dir;
}

/** A spec file of the project in `dir`: `*.test.*`, `*.spec.*`, or under a test folder. */
function isSpec(relPath: string, dir: string): boolean {
  const rel = dir === "" ? relPath : relPath.slice(dir.length + 1);
  return SPEC_FILE.test(rel) || SPEC_DIR.test(rel);
}

export { extensionOf } from "./language";

export interface TsProviderOptions {
  /** Value of GROOT_TS_ENGINE. */
  engine?: string | undefined;
  /** Value of GROOT_TS_SERVER_PATH: the engine binary. */
  serverPath?: string | undefined;
  logger: Logger;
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

  async function engines(_ctx: EngineContext): Promise<Engine[]> {
    if (id === "tsgo" && chosen) return [chosen, tsLsFallback];
    if (chosen) return [chosen];
    // Default: tsgo (the workspace's TS 7, else the bundled one). The override without an
    // engine name means the ts-ls binary.
    if (opts.serverPath) return [tsLs];
    return [tsgo, tsLsFallback];
  }

  /**
   * tsgo is TypeScript 7: on a workspace below 7 it reports errors the project's own `tsc`
   * does not. Diagnostics there come from ts-ls with the workspace (or bundled) TypeScript 6.
   */
  async function diagnosticsEngines(
    ctx: EngineContext,
    servingEngineId: string,
  ): Promise<Engine[] | undefined> {
    if (servingEngineId !== "tsgo") return undefined;
    const ws = await workspaceTypeScript(ctx);
    return majorOf(ws?.version) >= 7 ? undefined : [tsLsFallback];
  }

  const envSettings = [
    ...(opts.engine ? [`GROOT_TS_ENGINE=${opts.engine}`] : []),
    ...(opts.serverPath ? [`GROOT_TS_SERVER_PATH=${opts.serverPath}`] : []),
  ];

  const links: Record<TsEngineId, EngineLink> = {
    "ts-ls": {
      name: "typescript-language-server",
      url: "https://github.com/typescript-language-server/typescript-language-server",
    },
    vtsls: { name: "vtsls", url: "https://github.com/yioneko/vtsls" },
    tsgo: { name: "tsgo", url: "https://github.com/microsoft/typescript-go" },
  };

  return {
    id: "ts",
    label: "TypeScript",
    envSettings,
    engineLinks: id ? [links[id]] : [links["ts-ls"], links.tsgo],
    extensions: Object.keys(LANGUAGE_IDS),
    textOnlyExtensions: TS_TEXT_ONLY_EXTENSIONS,
    rootMarkers: ["package.json", "tsconfig.json", "jsconfig.json"],
    projectMarkers: ["package.json", "tsconfig.json", "jsconfig.json"],
    ignoredDirs: ["node_modules", ".git"],
    buildDirs: ["dist", "build", "coverage"],
    buildFiles: tsBuildFiles,
    exportedAs: tsExportedAs,
    moduleUses: tsModuleUses,
    configLines: tsConfigLines,
    declaresType: (lineStart) => /(?:^|\s)(?:class|interface)\s+$/.test(lineStart),
    readiness: { quietMs: 500, capMs: 15_000 },
    languageIdFor: (path) => LANGUAGE_IDS[extensionOf(path)],
    projectKey(relPath, isProjectDir) {
      const dir = projectDirOf(relPath, isProjectDir);
      return `${dir}:${isSpec(relPath, dir) ? "spec" : "build"}`;
    },
    async fileScope(runtime, root, scan) {
      const [testDirs, unowned] = await Promise.all([
        isolatedTsDirs(runtime, root, scan.listings),
        unownedTsFiles(runtime, root, scan),
      ]);
      const isProjectDir = (d: string) => scan.projectDirs.has(d);
      // A file that no config owns is an inferred project of its own, seen only while open.
      // `exclude` stays "isolated" (opened), not "excluded": in a tsconfig.json it mostly
      // leaves tests out of the build, not vendored code.
      return (relPath) => {
        // Rule 1: a test file of a package whose tsconfig.json leaves the tests out and
        // links no test config.
        const dir = projectDirOf(relPath, isProjectDir);
        if (testDirs.has(dir) && isSpec(relPath, dir)) return "isolated";
        // Rule 2: no config owns the file.
        if (unowned(relPath)) return "isolated";
        return undefined;
      };
    },
    auxiliaryFile: (relPath) => AUXILIARY_FILE.test(relPath),
    outlineLabel: tsOutlineLabel,
    outlineLocal: tsOutlineLocal,
    testCallback: tsTestCallback,
    outlineTestCalls: tsOutlineTestCalls,
    outlineExports: tsOutlineExports,
    importLine: tsImportLine,
    relativePaths: tsRelativePaths,
    interfaceHead: tsInterfaceHead,
    namelessImplementations: tsNamelessImplementations,
    signatureLines: tsSignatureLines,
    identifierChars: "\\w$",
    // By syntax only: `export { a }` lists and barrels are not followed (tier 2).
    symbolTier({ relPath, inContainer, lineText }) {
      if (isTestPath(relPath)) return 3;
      return !inContainer && EXPORTED.test(lineText) ? 1 : 2;
    },
    isTestFile: isTestPath,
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
    diagnosticsEngines,
  };
}
