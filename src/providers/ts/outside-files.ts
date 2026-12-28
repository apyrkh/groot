// Files that no loaded config owns: tests that tsconfig.json leaves out, scripts, plain JS. Both
// servers put them in one inferred project per root, which has no `types`: `bun:test` or a
// global `expect` do not resolve there, and the names in their arguments are no references.

import { dirname, isInside, join, relative } from "../../core/paths";
import { parseJsonc } from "../config-files";
import type {
  BeforeOpenInput,
  DiagnosticsPullInput,
  EngineContext,
  EngineSetup,
  OpenDocument,
} from "../types";
import { isTestPath } from "./language";
import { configReader, packagesOf, type ProjectConfig, resolveIn } from "./project-configs";
import { type FileOwner, fileOwners } from "./test-configs";
import { couldNotLoad } from "./test-project";

/** Asked for in every outside file; the server skips a package that is not installed. */
const RUNTIME_TYPES = ["node", "bun"];
/** Test runners with global names, for test files. */
const RUNNER_TYPES = ["jest", "mocha", "jasmine", "vitest/globals"];
/** The path of an import, a `require` or a mock (`vi.mock("x")`) that is not relative. */
const MODULE_PATH = /\b(?:from|import|require|mock)\w*\s*\(?\s*["']([^"'\n.][^"'\n]*)["']/g;
/** What an import path may leave out; `.js` stands for `.ts` too. */
const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];
const ENDINGS = ["", ...EXTENSIONS, ...EXTENSIONS.map((e) => `/index${e}`)];

/** How one server loads the test configs that own a file. */
export interface TestProjects {
  /** Makes the server load one of the file's test configs; false when none of them holds it. */
  load(io: BeforeOpenInput, owner: FileOwner): Promise<boolean>;
  /** True when a test config that was loaded, maybe for another file, owns this one. */
  loaded(owner: FileOwner): boolean;
}

/**
 * Before an open: the project of its test config for a file that one owns, when the server can
 * load it (`projects`), else the types of that config, else the installed ones. A document in
 * `node_modules/.groot` names them: it is on no disk and in no tsconfig, so it joins the
 * inferred project, and names resolve as in the files of its package.
 */
export function outsideFiles(
  ctx: EngineContext,
  projects?: TestProjects,
): Pick<EngineSetup, "beforeOpen" | "readBeside" | "partlyRead" | "diagnosticsCheck"> {
  const { runtime, root } = ctx;
  const ownerOf = fileOwners(runtime, root);
  const readConfigs = configReader(runtime, root);
  const done = new Map<string, Promise<void>>();
  /** The files in the inferred project, with the config that holds their settings. */
  const inferred = new Map<string, string | undefined>();

  const packageDir = async (file: string): Promise<string> => {
    let dir = dirname(file);
    while (dir !== root && !(await runtime.exists(join(dir, "package.json")))) dir = dirname(dir);
    return dir;
  };
  /** The `types` of a config for a document in `from`; undefined when it names none. */
  const typesOf = async (config: string, from: string): Promise<string[] | undefined> => {
    const [cfg] = await readConfigs([relative(root, config)]);
    if (!cfg?.types || cfg.types.names.includes("*")) return undefined;
    const up = "../".repeat(relative(root, from).split("/").length);
    return Promise.all(
      cfg.types.names.map(async (name) => {
        if (/^\.\.?\//.test(name)) return up + (resolveIn(cfg.types?.dir ?? "", name) ?? name);
        for (const at of cfg.typeRoots)
          if (await runtime.exists(join(root, at, name))) return `${up}${at}/${name}`;
        return name;
      }),
    );
  };
  const prepare = async (path: string, io: BeforeOpenInput) => {
    if (`/${relative(root, path)}`.includes("/node_modules/")) return;
    const owner = await ownerOf(path);
    if (owner.owned) return;
    const [config] = owner.tests;
    if (config && (await projects?.load(io, owner))) return;
    if (!owner.above) inferred.set(path, config ?? owner.config);
    const dir = join(await packageDir(path), "node_modules/.groot");
    const show = (name: string, types: readonly string[]) =>
      io.show(
        join(dir, name),
        "typescript",
        types.map((t) => `/// <reference types="${t}" />\n`).join(""),
      );
    const own = config && (await typesOf(config, dir));
    // Two folders of one package may each have a config of this name.
    if (config && own) return show(`${relative(root, config).replaceAll("/", "__")}.d.ts`, own);
    show("types.d.ts", RUNTIME_TYPES);
    if (isTestPath(relative(root, path))) show("test-types.d.ts", RUNNER_TYPES);
  };

  /** True when a folder above the file has the package that an import names. */
  const installed = async (file: string, name: string): Promise<boolean> => {
    const id = name.split("/", name.startsWith("@") ? 2 : 1).join("/");
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      if (await runtime.exists(join(dir, "node_modules", id))) return true;
      if (dir === root) return false;
    }
  };

  /**
   * True when a package.json above the file may name the module without the config: by `imports`,
   * or as the package itself. That may be the build output, and a declaration map then makes the
   * server show the source as the definition, so its answer proves nothing.
   */
  const inPackage = async (file: string, name: string): Promise<boolean> =>
    (await packagesOf(runtime, root, relative(root, file))).some((p) =>
      name.startsWith("#")
        ? p.data.imports !== undefined
        : p.name !== undefined && `${name}/`.startsWith(`${p.name}/`),
    );

  /**
   * The files that an import path may mean by the `paths` and `baseUrl` of a config: those of the
   * first target that exists, of the closest key. Empty when the config does not name the path.
   */
  const targetsOf = async (cfg: ProjectConfig, name: string): Promise<string[]> => {
    const base = cfg.baseUrl === undefined ? [] : [{ key: "*", target: `${cfg.baseUrl}/*` }];
    const matches = [...cfg.paths, ...base].flatMap(({ key, target }) => {
      const [start = "", end] = key.split("*");
      if (end === undefined) return name === key ? [{ rank: Infinity, target }] : [];
      if (!name.startsWith(start) || !name.endsWith(end)) return [];
      const rest = name.slice(start.length, name.length - end.length);
      return [{ rank: start.length, target: target.replace("*", () => rest) }];
    });
    matches.sort((a, b) => (a.rank === b.rank ? 0 : b.rank - a.rank));
    for (const { target } of matches) {
      const to = join(root, target).replace(/\.[cm]?js$/, "");
      const found = await Promise.all(ENDINGS.map((e) => runtime.exists(to + e)));
      if (found.includes(true)) return ENDINGS.filter((_, i) => found[i]).map((e) => to + e);
    }
    return [];
  };

  /**
   * True when the server finds one of `targets` for the import path at `offset`: a file that no
   * `include` names is still in the project of a config when a file of that project imports it.
   * Another file is not enough: it may be a `declare module`, or come from another config.
   */
  const resolved = async (
    doc: OpenDocument,
    text: string,
    offset: number,
    targets: readonly string[],
  ): Promise<boolean> => {
    const before = text.slice(0, offset).split(/\r\n|\r|\n/);
    const position = { line: before.length - 1, character: (before.at(-1) ?? "").length };
    const params = { textDocument: { uri: doc.uri }, position };
    const answer = await doc.request("textDocument/definition", params);
    // A target that cannot be read is no match.
    const real = (path: string) => runtime.realpath(path).catch(() => undefined);
    const wanted = await Promise.all(targets.map(real));
    for (const at of [answer ?? []].flat() as { uri?: string; targetUri?: string }[]) {
      const uri = at.targetUri ?? at.uri;
      const path = uri?.startsWith("file:") ? await real(runtime.fromFileUri(uri)) : undefined;
      if (path === undefined) continue;
      if (wanted.includes(path)) return true;
      // Only a folder: its package.json names the file.
      const [folder] = wanted;
      if (wanted.length === 1 && folder !== undefined && isInside(path, folder)) return true;
    }
    return false;
  };

  return {
    beforeOpen(path, io) {
      let pending = done.get(path);
      if (!pending) {
        pending = prepare(path, io);
        done.set(path, pending);
      }
      return pending;
    },
    async readBeside(path) {
      const owner = await ownerOf(path);
      return owner.sure === true && projects?.loaded(owner) === true;
    },
    ...(projects && {
      async diagnosticsCheck({ path }: DiagnosticsPullInput) {
        const owner = await ownerOf(path);
        const [config] = owner.tests;
        return config && !projects.loaded(owner) ? couldNotLoad(config) : undefined;
      },
    }),
    async partlyRead(doc, text) {
      const { path } = doc;
      const config = inferred.get(path);
      if (!config) return undefined;
      const [cfg] = await readConfigs([relative(root, config)]);
      if (!cfg) return undefined;
      const places = new Map<string, number[]>();
      for (const { 0: all, 1: name = "", index } of text.matchAll(MODULE_PATH))
        // One character before the closing quote: inside the path.
        places.set(name, [...(places.get(name) ?? []), index + all.length - 2]);
      for (const [name, offsets] of places) {
        const targets = await targetsOf(cfg, name);
        if (targets.length === 0 || (await installed(path, name))) continue;
        if (await inPackage(path, name)) return config;
        // One place is enough: the others may be in a comment or a mock.
        let found = false;
        for (const at of offsets) found ||= await resolved(doc, text, at, targets);
        if (!found) return config;
      }
      return undefined;
    },
  };
}

/**
 * For tsgo, which reads an open document before the disk, also a config: tsconfig.json with a
 * link to the test configs in `references`, so the server finds them as it finds any project.
 */
export function linkedTestProjects(ctx: EngineContext): TestProjects {
  /** The test configs linked for an open file, by their tsconfig.json. */
  const linked = new Map<string, string[]>();
  const loaded = ({ config, tests }: FileOwner) =>
    linked.get(config ?? "")?.some((t) => tests.includes(t)) === true;
  return {
    loaded,
    async load(io, owner) {
      const { config, tests } = owner;
      // One config for each file: a linked one that no open file uses would not be loaded.
      if (loaded(owner)) return true;
      const [first] = tests;
      if (!config || !first) return false;
      const raw = await ctx.runtime.readFile(config).catch(() => undefined);
      const all = [...new Set([...(linked.get(config) ?? []), first])];
      const paths = all.map((t) => `./${relative(dirname(config), t)}`);
      const text = raw === undefined ? undefined : withReferences(raw, paths);
      if (text === undefined) return false;
      linked.set(config, all);
      io.show(config, "json", text);
      return true;
    },
  };
}

/**
 * The text of a config with more `references`. They stand before the last brace, after the old
 * ones as a second property (the last one wins): every other place keeps its line and column, so
 * an edit of the config that the server sends for a file move still fits the disk. Undefined when
 * the text has no such place (a brace in a comment at its end).
 */
export function withReferences(raw: string, paths: readonly string[]): string | undefined {
  const end = raw.lastIndexOf("}");
  for (const comma of [",", ""]) {
    try {
      const old = (parseJsonc(raw) as { references?: unknown }).references;
      const refs = [...(Array.isArray(old) ? old : []), ...paths.map((path) => ({ path }))];
      const text = `${raw.slice(0, end)}${comma}"references":${JSON.stringify(refs)}${raw.slice(end)}`;
      const now = (parseJsonc(text) as { references?: unknown }).references;
      if (JSON.stringify(now) === JSON.stringify(refs)) return text;
    } catch {
      // Not JSON with this comma: try without it.
    }
  }
  return undefined;
}
