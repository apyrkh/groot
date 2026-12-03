// Script checks over the files an agent left in its copy: diff guards, typecheck, the repo's own
// tests, and an AST check for click. Each returns pass or fail with the first reason.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import * as ts from "typescript-6";
import { clickPython, git } from "../workspace";
import type { CheckResult } from "./answer";

const ok: CheckResult = { pass: true, reason: "ok" };
const fail = (reason: string): CheckResult => ({ pass: false, reason });

function run(dir: string, cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, {
    cwd: dir,
    encoding: "utf8",
    timeout: 300_000,
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return { ok: r.status === 0, tail: out.trim().split("\n").slice(-5).join("\n") };
}

/** The first failing step, or ok. */
function all(steps: (() => CheckResult)[]): CheckResult {
  for (const s of steps) {
    try {
      const r = s();
      if (!r.pass) return r;
    } catch (e) {
      return fail(`check error: ${(e as Error).message.split("\n")[0]}`);
    }
  }
  return ok;
}

const unchanged =
  (dir: string, ...paths: string[]) =>
  () => {
    const r = spawnSync("git", ["-C", dir, "diff", "--quiet", "HEAD", "--", ...paths]);
    return r.status === 0 ? ok : fail(`changed: ${paths.join(" ")}`);
  };

const cmd =
  (dir: string, name: string, c: string, args: string[], env = {}) =>
  () => {
    const r = run(dir, c, args, env);
    return r.ok ? ok : fail(`${name} failed:\n${r.tail}`);
  };

const read = (dir: string, file: string) => readFileSync(join(dir, file), "utf8");

/** Lines that hold `word` as code: not a comment line, not inside a '...' or "..." string. */
export function codeLinesWith(text: string, word: string): string[] {
  const re = new RegExp(`\\b${word}\\b`);
  return text.split("\n").filter((line) => {
    const t = line.trim();
    if (/^(\/\/|\/\*|\*)/.test(t)) return false;
    return re.test(line.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''"));
  });
}

const VITEST = ["--coverage.enabled=false"];

export function checkHonoRename(dir: string): CheckResult {
  return all([
    () =>
      /export\s+(?:const|function)\s+joinPaths\b/.test(read(dir, "src/utils/url.ts"))
        ? ok
        : fail("src/utils/url.ts does not export joinPaths"),
    () => {
      const files = git(dir, ["ls-files", "src"])
        .split("\n")
        .filter((f) => /\.tsx?$/.test(f) && !f.startsWith("src/client/"));
      const left = files.filter((f) => codeLinesWith(read(dir, f), "mergePath").length > 0);
      return left.length === 0 ? ok : fail(`mergePath left in code: ${left.join(", ")}`);
    },
    unchanged(dir, "src/client"),
    cmd(dir, "tsc", "node_modules/.bin/tsc", ["-p", "tsconfig.build.json", "--noEmit"]),
    cmd(dir, "vitest", "node_modules/.bin/vitest", [
      "run",
      ...VITEST,
      "src/utils/url.test.ts",
      "src/hono.test.ts",
      "src/client/utils.test.ts",
    ]),
  ]);
}

/** Relative import specifiers of a TS/JS file (`from '...'`, `import('...')`, `import '...'`). */
function relativeImports(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    out.push(m[1] as string);
  }
  return out;
}

const HONO_URL_OLD = "src/utils/url";
const HONO_URL_NEW = "src/http/url.ts";

/** hono-move-url: the file moved, nothing imports the old path, jsr.json follows, it builds and tests pass. */
export function checkHonoMoveUrl(dir: string): CheckResult {
  return all([
    () =>
      !existsSync(join(dir, `${HONO_URL_OLD}.ts`)) && existsSync(join(dir, HONO_URL_NEW))
        ? ok
        : fail(`expected ${HONO_URL_NEW} and no ${HONO_URL_OLD}.ts`),
    () => {
      const files = git(dir, [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "src",
        "benchmarks",
      ])
        .split("\n")
        .filter((f) => /\.(ts|tsx|mts|cts)$/.test(f) && existsSync(join(dir, f)));
      const left = files.filter((f) =>
        relativeImports(read(dir, f)).some((spec) => {
          const target = normalize(join(dirname(f), spec)).replace(/\.(ts|js)$/, "");
          return target === HONO_URL_OLD;
        }),
      );
      return left.length === 0 ? ok : fail(`still imports ${HONO_URL_OLD}: ${left.join(", ")}`);
    },
    () => {
      const exportsMap = (JSON.parse(read(dir, "jsr.json")) as { exports?: Record<string, string> })
        .exports;
      return exportsMap?.["./utils/url"] === `./${HONO_URL_NEW}`
        ? ok
        : fail(
            `jsr.json "./utils/url" is ${exportsMap?.["./utils/url"]}, expected ./${HONO_URL_NEW}`,
          );
    },
    cmd(dir, "tsc", "node_modules/.bin/tsc", ["-p", "tsconfig.build.json", "--noEmit"]),
    () => {
      const urlTest = ["src/http/url.test.ts", "src/utils/url.test.ts"].find((f) =>
        existsSync(join(dir, f)),
      );
      return cmd(dir, "vitest", "node_modules/.bin/vitest", [
        "run",
        ...VITEST,
        ...(urlTest ? [urlTest] : []),
        "src/hono.test.ts",
        "src/utils/mount.test.ts",
        "src/helper/route/index.test.ts",
        "src/middleware/mount/index.test.ts",
      ])();
    },
  ]);
}

export function checkHonoFix(dir: string): CheckResult {
  return all([
    unchanged(dir, "*.test.ts"),
    cmd(dir, "vitest", "node_modules/.bin/vitest", [
      "run",
      ...VITEST,
      "src/utils/url.test.ts",
      "src/hono.test.ts",
    ]),
  ]);
}

/** Syntax errors of a TS file (no type check: tse has no offline typecheck, see design). */
function syntaxErrors(file: string, text: string): number {
  const r = ts.transpileModule(text, { fileName: file, reportDiagnostics: true });
  return r.diagnostics?.length ?? 0;
}

export function checkTseRename(dir: string): CheckResult {
  return all([
    () => {
      const r = spawnSync(
        "git",
        ["-C", dir, "grep", "-l", "-w", "isTypeAnyType", "--", "packages"],
        {
          encoding: "utf8",
        },
      );
      const left = (r.stdout ?? "")
        .split("\n")
        .filter((f) => f !== "" && !f.endsWith("CHANGELOG.md"));
      return left.length === 0 ? ok : fail(`isTypeAnyType left in: ${left.join(", ")}`);
    },
    () =>
      /export\s+function\s+isAnyType\b/.test(read(dir, "packages/type-utils/src/predicates.ts"))
        ? ok
        : fail("predicates.ts does not export isAnyType"),
    () => {
      // Every file that used the old name now uses the new one as often.
      const before = git(dir, ["grep", "-c", "-w", "isTypeAnyType", "HEAD", "--", "packages"]);
      for (const line of before.split("\n").filter(Boolean)) {
        const m = /^HEAD:(.+):(\d+)$/.exec(line);
        if (!m?.[1] || m[1].endsWith("CHANGELOG.md")) continue;
        const now = (read(dir, m[1]).match(/\bisAnyType\b/g) ?? []).length;
        if (now < Number(m[2])) return fail(`${m[1]}: ${now} isAnyType, want ${m[2]}`);
      }
      return ok;
    },
    () => {
      const changed = git(dir, ["diff", "--name-only", "HEAD", "--", "packages"])
        .split("\n")
        .filter((f) => /\.tsx?$/.test(f));
      const bad = changed.filter((f) => {
        try {
          return syntaxErrors(f, read(dir, f)) > 0;
        } catch {
          return false; // deleted file
        }
      });
      return bad.length === 0 ? ok : fail(`syntax errors in: ${bad.join(", ")}`);
    },
  ]);
}

/** Uses of `word` in code lines (as `codeLinesWith`: comments and string contents ignored). */
export function codeCount(text: string, word: string): number {
  const re = new RegExp(`\\b${word}\\b`, "g");
  let n = 0;
  for (const line of codeLinesWith(text, word)) {
    n += (line.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").match(re) ?? []).length;
  }
  return n;
}

const TSE_RENAME_PACKAGES = ["packages/type-utils", "packages/eslint-plugin"];

/**
 * `getTypeName` of type-utils renamed to `getTypeNameOf` in type-utils and eslint-plugin, and
 * the unrelated `getTypeName` of packages/website left alone. Module paths (strings) are free.
 */
export function checkTseTypeNameRename(dir: string): CheckResult {
  const files = () =>
    // Tracked and new files that exist now: the agent may also rename getTypeName.ts.
    git(dir, ["ls-files", "--cached", "--others", "--exclude-standard", ...TSE_RENAME_PACKAGES])
      .split("\n")
      .filter((f) => /\.tsx?$/.test(f) && existsSync(join(dir, f)));
  return all([
    () => {
      const left = files().filter((f) => codeCount(read(dir, f), "getTypeName") > 0);
      return left.length === 0 ? ok : fail(`getTypeName left in: ${left.join(", ")}`);
    },
    () => {
      const exported = files()
        .filter((f) => f.startsWith("packages/type-utils/src/"))
        .some((f) =>
          /export\s+(?:function|const|let)\s+getTypeNameOf\b|export\s*\{[^}]*\bgetTypeNameOf\b/.test(
            read(dir, f),
          ),
        );
      return exported ? ok : fail("type-utils does not export getTypeNameOf");
    },
    () => {
      // Every file that used the old name now uses the new one as often.
      for (const f of files()) {
        let before: string;
        try {
          before = git(dir, ["show", `HEAD:${f}`]);
        } catch {
          continue; // a new file
        }
        const want = codeCount(before, "getTypeName");
        const now = codeCount(read(dir, f), "getTypeNameOf");
        if (now < want) return fail(`${f}: ${now} getTypeNameOf, want ${want}`);
      }
      return ok;
    },
    () => {
      const changed = git(dir, ["diff", "--name-only", "HEAD", "--", "packages"])
        .split("\n")
        .filter((f) => /\.tsx?$/.test(f));
      const bad = changed.filter((f) => {
        try {
          return syntaxErrors(f, read(dir, f)) > 0;
        } catch {
          return false; // deleted file
        }
      });
      return bad.length === 0 ? ok : fail(`syntax errors in: ${bad.join(", ")}`);
    },
    unchanged(dir, "packages/website"),
  ]);
}

// Python AST check for click-rename: Context has run_command and no invoke; Command and Group
// keep invoke.
const CLICK_AST = `
import ast, sys
tree = ast.parse(open("src/click/core.py").read())
cls = {n.name: {f.name for f in n.body if isinstance(f, (ast.FunctionDef, ast.AsyncFunctionDef))}
       for n in tree.body if isinstance(n, ast.ClassDef)}
errs = []
if "run_command" not in cls.get("Context", ()): errs.append("Context has no run_command")
if "invoke" in cls.get("Context", ()): errs.append("Context still has invoke")
for c in ("Command", "Group"):
    if "invoke" not in cls.get(c, ()): errs.append(c + " lost invoke")
print("; ".join(errs)); sys.exit(1 if errs else 0)
`;

/** `runner.invoke(` calls in click's tests at the pinned commit (they are `CliRunner.invoke`). */
export const CLICK_RUNNER_INVOKES = 487;

export function checkClickRename(dir: string): CheckResult {
  return all([
    () => {
      const r = run(dir, clickPython, ["-c", CLICK_AST]);
      return r.ok ? ok : fail(`AST: ${r.tail}`);
    },
    () => {
      const out = git(dir, ["grep", "-c", "-F", "runner.invoke(", "--", "tests"]);
      const n = out
        .split("\n")
        .filter(Boolean)
        .reduce((s, l) => s + Number(l.split(":").pop()), 0);
      return n === CLICK_RUNNER_INVOKES
        ? ok
        : fail(`runner.invoke( count ${n}, want ${CLICK_RUNNER_INVOKES}`);
    },
    cmd(dir, "pytest", clickPython, ["-m", "pytest", "-q", "-p", "no:cacheprovider", "tests"], {
      PYTHONPATH: "src",
      PYTHONDONTWRITEBYTECODE: "1",
    }),
  ]);
}

const VUE_SRC = "packages/runtime-core/src";
export const VUE_OLD = `${VUE_SRC}/componentProps.ts`;
export const VUE_NEW = `${VUE_SRC}/componentPropsValidation.ts`;
/** The modules runtime-core may import from; relative paths must stay in its `src`. */
const VUE_ALLOWED = new Set(["@vue/shared", "@vue/reactivity"]);

/** The file text without its import declarations and blank lines, and the module of each import. */
function splitImports(file: string, text: string): { rest: string; modules: string[] } {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const modules: string[] = [];
  let rest = text;
  for (const st of [...sf.statements].reverse()) {
    if (!ts.isImportDeclaration(st)) continue;
    modules.unshift((st.moduleSpecifier as ts.StringLiteral).text);
    // From the import itself: comments before it (its leading trivia) are code, and stay.
    rest = rest.slice(0, st.getStart(sf)) + rest.slice(st.getEnd());
  }
  // Blank lines do not count: a server may insert imports with blank lines around them.
  return { rest: rest.replace(/^[ \t]*\r?\n/gm, ""), modules };
}

export function checkVueFixImports(dir: string): CheckResult {
  return all([
    () => {
      const changed = git(dir, ["status", "--porcelain", "--untracked-files=all"])
        .split("\n")
        .filter(Boolean)
        .map((l) => l.slice(3))
        .filter((f) => f !== VUE_OLD && f !== VUE_NEW);
      return changed.length === 0 ? ok : fail(`changed: ${changed.join(", ")}`);
    },
    () => {
      for (const f of [VUE_OLD, VUE_NEW]) {
        const now = splitImports(f, read(dir, f)).rest;
        const before = splitImports(f, git(dir, ["show", `HEAD:${f}`])).rest;
        if (now !== before) return fail(`code other than imports changed in ${f}`);
      }
      return ok;
    },
    () => {
      const bad = splitImports(VUE_NEW, read(dir, VUE_NEW)).modules.filter(
        (m) => !VUE_ALLOWED.has(m) && !m.startsWith("./"),
      );
      return bad.length === 0 ? ok : fail(`${VUE_NEW} imports from ${bad.join(", ")}`);
    },
    cmd(dir, "tsc", "node_modules/.bin/tsc", ["--noEmit", "-p", "tsconfig.json"]),
    cmd(dir, "vitest", "node_modules/.bin/vitest", [
      "run",
      ...VITEST,
      "packages/runtime-core/__tests__/componentProps.spec.ts",
    ]),
  ]);
}
