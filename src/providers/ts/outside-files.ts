// Files that no loaded config owns: tests that tsconfig.json leaves out, scripts, plain JS. Both
// servers put them in one inferred project per root, which has no `types`: `bun:test` or a
// global `expect` do not resolve there, and the names in their arguments are no references.

import { dirname, join, relative } from "../../core/paths";
import { parseJsonc } from "../config-files";
import type { BeforeOpenInput, EngineContext, EngineSetup } from "../types";
import { isTestPath } from "./language";
import { type FileOwner, fileOwners } from "./test-configs";

/** Asked for in every outside file; the server skips a package that is not installed. */
const RUNTIME_TYPES = ["node", "bun"];
/** Test runners with global names, for test files. */
const RUNNER_TYPES = ["jest", "mocha", "jasmine", "vitest/globals"];

/** How one server loads the test configs that own a file. */
export interface TestProjects {
  /** Makes the server load one of the file's test configs; false when none of them holds it. */
  load(io: BeforeOpenInput, path: string, owner: FileOwner): Promise<boolean>;
  /** True when a test config loaded for another file holds this one too. */
  holds(path: string, owner: FileOwner): boolean;
}

/**
 * Before an open: the project of its test config for a file that one owns, else the installed
 * types. A document in `node_modules/.groot` names them: it is on no disk and in no
 * tsconfig, so it joins the inferred project, and names resolve as in the files of its package.
 */
export function outsideFiles(
  ctx: EngineContext,
  projects: TestProjects,
): Required<Pick<EngineSetup, "beforeOpen" | "readBeside">> {
  const { runtime, root } = ctx;
  const ownerOf = fileOwners(runtime, root);
  const done = new Map<string, Promise<void>>();

  const packageDir = async (file: string): Promise<string> => {
    let dir = dirname(file);
    while (dir !== root && !(await runtime.exists(join(dir, "package.json")))) dir = dirname(dir);
    return dir;
  };
  const prepare = async (path: string, io: BeforeOpenInput) => {
    if (path.includes("/node_modules/")) return;
    const owner = await ownerOf(path);
    if (owner.owned) return;
    if (owner.tests.length > 0 && (await projects.load(io, path, owner))) return;
    const dir = join(await packageDir(path), "node_modules/.groot");
    const show = (name: string, types: readonly string[]) =>
      io.show(
        join(dir, name),
        "typescript",
        types.map((t) => `/// <reference types="${t}" />\n`).join(""),
      );
    show("types.d.ts", RUNTIME_TYPES);
    if (isTestPath(relative(root, path))) show("test-types.d.ts", RUNNER_TYPES);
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
      return owner.tests.length > 0 && projects.holds(path, owner);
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
  const holds = (config: string | undefined, tests: readonly string[]) =>
    linked.get(config ?? "")?.some((t) => tests.includes(t)) === true;
  return {
    holds: (_path, { config, tests, sure }) => sure === true && holds(config, tests),
    async load(io, _path, { config, tests }) {
      // One config for each file: a linked one that no open file uses would not be loaded.
      if (holds(config, tests)) return true;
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
