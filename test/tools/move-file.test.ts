import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createToolCore, type ToolSpec } from "../../src/core/tool-core";
import type { EngineSetup } from "../../src/providers/types";
import { allTools } from "../../src/tools";
import { mentionPattern, noEditSearch } from "../../src/tools/move-file";
import { makeEnv } from "../fake-lsp/helpers";
import type { Scenario } from "../fake-lsp/server";
import { expectGolden } from "./golden";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

const replace = (line: number, a: number, b: number, newText: string) => ({
  range: { start: { line, character: a }, end: { line, character: b } },
  newText,
});

/** Like ts-ls for `src/util/math.fake` → `src/lib/sum.fake`. */
const importEdit = {
  changes: {
    "{root}/src/app.fake": [replace(0, 21, 32, "./lib/sum")],
    "{root}/src/deep/x.fake": [replace(0, 21, 33, "../lib/sum")],
  },
};

/** The notifications the fake server got, and its open documents. */
const stateTool: ToolSpec = {
  name: "state",
  args: [],
  async run(ctx) {
    const { handle } = await ctx.server("src/app.fake");
    const s = await handle.request<{ received: string[]; openDocs: string[] }>("fake/state");
    const open = s.openDocs.map((u) => ctx.fromFileUri(u).slice(handle.root.length + 1)).sort();
    return { text: JSON.stringify({ received: s.received, open }) };
  },
};

function setup(scenario: Scenario, wrap?: (s: EngineSetup) => EngineSetup) {
  const env = makeEnv(
    { diagnosticsMs: 0, ...scenario },
    { quietMs: 50, ...(wrap ? { wrapSetup: wrap } : {}) },
  );
  cleanups.push(() => env.cleanup());
  env.file("src/util/math.fake", "export add\n");
  env.file("src/app.fake", 'import { add } from "./util/math";\n// see util/math\n');
  env.file("src/deep/x.fake", 'import { add } from "../util/math";\n');
  const core = createToolCore({
    runtime: env.runtime,
    logger: env.logger,
    providers: [env.provider],
    tools: [...allTools, stateTool],
  });
  cleanups.push(() => core.dispose());
  const run = (tool: string, args: Record<string, unknown>, signal?: AbortSignal) =>
    core.run(tool, args, { root: env.root, ...(signal ? { signal } : {}) });
  const read = (rel: string) => readFileSync(`${env.root}/${rel}`, "utf8");
  return { env, run, read };
}

const move = { file: "src/util/math.fake", newPath: "src/lib/sum.fake" };

describe("lsp_move_file", () => {
  test("dry run writes nothing; a real move edits importers, moves the file, tells the server", async () => {
    const { env, run, read } = setup({ willRenameEdit: importEdit });
    const dry = await run("lsp_move_file", { ...move, dryRun: true });
    expectGolden("move-dry", dry.text);
    expect(existsSync(`${env.root}/src/lib`)).toBe(false);
    expect(read("src/app.fake")).toContain("./util/math");

    const r = await run("lsp_move_file", move);
    expect(r.isError).toBeUndefined();
    expectGolden("move-applied", r.text);
    expect(existsSync(`${env.root}/src/util/math.fake`)).toBe(false);
    expect(read("src/lib/sum.fake")).toBe("export add\n");
    expect(read("src/app.fake")).toBe('import { add } from "./lib/sum";\n// see util/math\n');
    expect(read("src/deep/x.fake")).toBe('import { add } from "../lib/sum";\n');
    // The old folder stays, even when empty.
    expect(existsSync(`${env.root}/src/util`)).toBe(true);

    const s = JSON.parse((await run("state", {})).text) as { received: string[]; open: string[] };
    expect(s.received).toContain("workspace/willRenameFiles");
    expect(s.received).toContain("workspace/didChangeWatchedFiles");
    expect(s.received).not.toContain("workspace/didRenameFiles");
    expect(s.open).toContain("src/lib/sum.fake");
    expect(s.open).not.toContain("src/util/math.fake");
  });

  test("didRenameFiles only when the server declared it", async () => {
    const { run } = setup({ willRenameEdit: importEdit, didRename: true });
    await run("lsp_move_file", move);
    const s = JSON.parse((await run("state", {})).text) as { received: string[] };
    expect(s.received).toContain("workspace/didRenameFiles");
  });

  test("a null answer moves the file with 0 edits", async () => {
    const { env, run } = setup({ willRenameEdit: null });
    const r = await run("lsp_move_file", { file: "src/deep/x.fake", newPath: "src/deep/y.fake" });
    expect(r.text).toBe("Moved src/deep/x.fake → src/deep/y.fake: 0 edits (applied)");
    expect(existsSync(`${env.root}/src/deep/y.fake`)).toBe(true);
  });

  test("no edit while another file names the old path: refused, nothing written", async () => {
    const { env, run, read } = setup({ willRenameEdit: null });
    const r = await run("lsp_move_file", move);
    expect(r.isError).toBe(true);
    expectGolden("move-no-edit-refused", r.text);
    expect(read("src/util/math.fake")).toBe("export add\n");
    expect(existsSync(`${env.root}/src/lib`)).toBe(false);
    // A dry run shows the same lines, as a preview.
    const dry = await run("lsp_move_file", { ...move, dryRun: true });
    expect(dry.isError).toBeUndefined();
    expect(dry.text.split("\n")[0]).toBe(
      "Would move src/util/math.fake → src/lib/sum.fake: 0 edits (dry run, nothing written)",
    );
  });

  test("no edit while only files in the old folder import it: refused; a dry run lists them", async () => {
    const { env, run, read } = setup({ willRenameEdit: null });
    env.file("src/app.fake", "export app\n");
    env.file("src/deep/x.fake", "export x\n");
    env.file("src/util/sib.fake", 'import { add } from "./math";\n');
    env.file("src/util/sub/n.fake", 'import { add } from "../math";\n');
    const pure = { file: "src/util/math.fake", newPath: "src/lib/math.fake" };
    const r = await run("lsp_move_file", pure);
    expect(r.isError).toBe(true);
    expectGolden("move-no-edit-sibling-refused", r.text);
    expect(read("src/util/math.fake")).toBe("export add\n");
    expect(existsSync(`${env.root}/src/lib`)).toBe(false);
    const dry = await run("lsp_move_file", { ...pure, dryRun: true });
    expect(dry.isError).toBeUndefined();
    expect(dry.text).toContain('src/util/sib.fake:1: import { add } from "./math";');
    expect(dry.text).toContain('src/util/sub/n.fake:1: import { add } from "../math";');
  });

  test("with edits, the name alone in the old folder is not listed", async () => {
    const { env, run } = setup({
      willRenameEdit: {
        changes: {
          "{root}/src/util/sib.fake": [replace(0, 21, 27, "../lib/math")],
          "{root}/src/app.fake": [replace(0, 21, 32, "./lib/math")],
          "{root}/src/deep/x.fake": [replace(0, 21, 33, "../lib/math")],
        },
      },
    });
    env.file("src/util/sib.fake", 'import { add } from "./math";\nmath.add(1);\n');
    const r = await run("lsp_move_file", {
      file: "src/util/math.fake",
      newPath: "src/lib/math.fake",
    });
    expect(r.isError).toBeUndefined();
    expect(r.text).not.toContain("math.add");
  });

  test("no edit: the moved file's own lines do not block the move", async () => {
    const { env, run } = setup({ willRenameEdit: null });
    env.file("src/deep/solo.fake", "export solo // solo\n");
    const r = await run("lsp_move_file", {
      file: "src/deep/solo.fake",
      newPath: "src/deep/single.fake",
    });
    expect(r.isError).toBeUndefined();
    expect(existsSync(`${env.root}/src/deep/single.fake`)).toBe(true);
  });

  test("edits of the moved file under its new path apply to its content", async () => {
    const { read, run } = setup({
      willRenameEdit: { changes: { "{root}/src/lib/sum.fake": [replace(0, 7, 10, "sum")] } },
    });
    const r = await run("lsp_move_file", move);
    expect(r.text.split("\n")[1]).toBe("src/util/math.fake: 1:8");
    expect(read("src/lib/sum.fake")).toBe("export sum\n");
  });
});

describe("lsp_move_file refusals", () => {
  const cases: [string, Record<string, unknown>, string][] = [
    ["a folder", { file: "src/util", newPath: "src/lib" }, "is a folder"],
    [
      "an existing target",
      { file: "src/util/math.fake", newPath: "src/app.fake" },
      "the target exists: src/app.fake",
    ],
    [
      "another language",
      { file: "src/util/math.fake", newPath: "src/util/math.py" },
      "not a Fake source file name",
    ],
    [
      "the same path",
      { file: "src/util/math.fake", newPath: "src/util/math.fake" },
      "nothing to do",
    ],
    [
      "a letter-case change only",
      { file: "src/util/math.fake", newPath: "src/util/Math.fake" },
      "differs only in letter case",
    ],
    [
      "a path under a file",
      { file: "src/util/math.fake", newPath: "src/app.fake/math.fake" },
      "the target is under a file, not a folder: src/app.fake",
    ],
    [
      "outside the root",
      { file: "src/util/math.fake", newPath: "../x.fake" },
      "outside the workspace root",
    ],
    [
      "an ignored folder",
      { file: "src/util/math.fake", newPath: "node_modules/x.fake" },
      "under node_modules",
    ],
  ];
  for (const [what, args, text] of cases) {
    test(what, async () => {
      const { read, run } = setup({ willRenameEdit: importEdit });
      const r = await run("lsp_move_file", args);
      expect(r.isError).toBe(true);
      expect(r.text).toContain(text);
      expect(read("src/util/math.fake")).toBe("export add\n");
    });
  }

  test("a source outside the workspace says the source is outside", async () => {
    const { env, run } = setup({ willRenameEdit: importEdit });
    const other = makeEnv();
    cleanups.push(() => other.cleanup());
    other.file("src/x.fake", "export x\n");
    const r = await run("lsp_move_file", {
      file: `${other.root}/src/x.fake`,
      newPath: "src/x.fake",
    });
    expect(r).toEqual({
      text: `the source is outside the workspace root: ${other.root}/src/x.fake`,
      isError: true,
    });
    expect(existsSync(`${other.root}/src/x.fake`)).toBe(true);
    expect(existsSync(`${env.root}/src/x.fake`)).toBe(false);
  });

  test("a source typed through a symlinked folder of the root is inside", async () => {
    const { env, run } = setup({ willRenameEdit: importEdit });
    const other = makeEnv();
    cleanups.push(() => other.cleanup());
    symlinkSync(env.root, `${other.root}/alias`);
    const r = await run("lsp_move_file", {
      file: `${other.root}/alias/src/util/math.fake`,
      newPath: "src/lib/sum.fake",
      dryRun: true,
    });
    expect(r.isError).toBeUndefined();
    expect(r.text).toContain("dry run, nothing written");
  });

  test("a symbolic link", async () => {
    const { env, run } = setup({ willRenameEdit: importEdit });
    symlinkSync(`${env.root}/src/util/math.fake`, `${env.root}/src/link.fake`);
    const r = await run("lsp_move_file", { file: "src/link.fake", newPath: "src/moved.fake" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("does not move a symbolic link");
    expect(existsSync(`${env.root}/src/util/math.fake`)).toBe(true);
  });

  test("a server without willRenameFiles", async () => {
    const { run } = setup({});
    const r = await run("lsp_move_file", move);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("cannot update imports for a file move");
  });

  describe("edits under node_modules", () => {
    const depEdit = (extra: Record<string, unknown[]> = {}) => ({
      changes: {
        ...importEdit.changes,
        "{root}/src/util/math.fake": [replace(0, 0, 6, "export")],
        "{root}/node_modules/dep/t.fake": [replace(0, 8, 15, "../x")],
        ...extra,
      },
    });
    /** The engine marks `../../x` → `../x` edits as unrelated; records what it was asked. */
    const marking = (asked: string[]) => (s: EngineSetup) => ({
      ...s,
      unrelatedMoveEdit: (e: { path: string; oldText: string; newText: string }) => {
        asked.push(e.path);
        return e.oldText === "../../x";
      },
    });

    test("unrelated edits are not applied, the move goes on, a note says so", async () => {
      const asked: string[] = [];
      const { env, run, read } = setup({ willRenameEdit: depEdit() }, marking(asked));
      env.file("node_modules/dep/t.fake", 'import "../../x";\n');
      const dry = await run("lsp_move_file", { ...move, dryRun: true });
      expect(dry.isError).toBeUndefined();
      expectGolden("move-unrelated-dry", dry.text);
      const r = await run("lsp_move_file", move);
      expect(r.isError).toBeUndefined();
      expectGolden("move-unrelated", r.text);
      expect(read("node_modules/dep/t.fake")).toBe('import "../../x";\n');
      expect(read("src/app.fake")).toContain("./lib/sum");
      // Never asked about the moved file's own edits.
      expect(asked).not.toContain(`${env.root}/src/util/math.fake`);
      expect(asked).toContain(`${env.root}/node_modules/dep/t.fake`);
    });

    test("an edit the engine does not mark still refuses the move", async () => {
      const { env, run, read } = setup({ willRenameEdit: depEdit() }, marking([]));
      env.file("node_modules/dep/t.fake", 'import "../../y";\n');
      const r = await run("lsp_move_file", move);
      expect(r).toEqual({
        text: "move refused: the file is used in node_modules/dep/t.fake (under node_modules); groot does not edit that",
        isError: true,
      });
      expect(read("src/util/math.fake")).toBe("export add\n");
      expect(existsSync(`${env.root}/src/lib`)).toBe(false);
    });

    test("a workspace package linked into node_modules is edited at its real path", async () => {
      const linked = {
        "{root}/node_modules/linked/y.fake": [replace(0, 21, 37, "../src/lib/sum")],
      };
      const { env, run, read } = setup({ willRenameEdit: depEdit(linked) }, marking([]));
      env.file("node_modules/dep/t.fake", 'import "../../x";\n');
      env.file("packages/linked/y.fake", 'import { add } from "../src/util/math";\n');
      symlinkSync(`${env.root}/packages/linked`, `${env.root}/node_modules/linked`, "dir");
      const r = await run("lsp_move_file", move);
      expect(r.isError).toBeUndefined();
      expect(r.text).toContain("packages/linked/y.fake: 1:22");
      expect(read("packages/linked/y.fake")).toBe('import { add } from "../src/lib/sum";\n');
    });
  });

  test("a file operation in the edit is refused", async () => {
    const { env, run } = setup({
      willRenameEdit: { documentChanges: [{ kind: "create", uri: "{root}/src/new.fake" }] },
    });
    const r = await run("lsp_move_file", move);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("create of");
    expect(existsSync(`${env.root}/src/lib`)).toBe(false);
  });

  test("a failed write restores the files and removes the new folder", async () => {
    const { env, run, read } = setup({ willRenameEdit: importEdit });
    // A read-only importer: the guard refuses before any write.
    chmodSync(`${env.root}/src/deep/x.fake`, 0o444);
    const r = await run("lsp_move_file", move);
    chmodSync(`${env.root}/src/deep/x.fake`, 0o644);
    expect(r.isError).toBe(true);
    expect(r.text).toContain("read-only");
    expect(read("src/util/math.fake")).toBe("export add\n");
    expect(read("src/app.fake")).toContain("./util/math");
    expect(existsSync(`${env.root}/src/lib`)).toBe(false);
  });

  test("a cancel right after the new folders were made: the answer comes when they are gone", async () => {
    const ac = new AbortController();
    const { env, run } = setup({ willRenameEdit: importEdit });
    const { mkdir } = env.runtime;
    let made: string[] = [];
    env.runtime.mkdir = async (path) => {
      made = await mkdir(path);
      ac.abort();
      return made;
    };
    const target = { ...move, newPath: "src/new/deep/sum.fake" };
    const r = await run("lsp_move_file", target, ac.signal);
    expect(r).toEqual({ text: "cancelled", isError: true });
    expect(made).toHaveLength(2);
    expect(existsSync(`${env.root}/src/new`)).toBe(false);
    expect(existsSync(`${env.root}/src/util/math.fake`)).toBe(true);
  });

  test("a cancel during the write: all is written, the server is not told", async () => {
    const ac = new AbortController();
    const { env, run, read } = setup({ willRenameEdit: importEdit, didRename: true });
    const { rename } = env.runtime;
    env.runtime.rename = (from, to) => {
      ac.abort();
      return rename(from, to);
    };
    const r = await run("lsp_move_file", move, ac.signal);
    expect(r.isError).toBeUndefined();
    expect(r.text).toEndWith("(interrupted during the write; the move was applied)");
    expect(read("src/lib/sum.fake")).toBe("export add\n");
    expect(read("src/app.fake")).toContain("./lib/sum");
    expect((await run("state", {})).text).not.toContain("workspace/didRenameFiles");
  });

  test("a folder that existed before is kept after a failure", async () => {
    const { env, run } = setup({ willRenameEdit: importEdit });
    mkdirSync(`${env.root}/src/lib`);
    writeFileSync(`${env.root}/src/lib/keep.fake`, "x\n");
    chmodSync(`${env.root}/src/deep/x.fake`, 0o444);
    await run("lsp_move_file", move);
    chmodSync(`${env.root}/src/deep/x.fake`, 0o644);
    expect(existsSync(`${env.root}/src/lib/keep.fake`)).toBe(true);
  });
});

describe("mentionPattern", () => {
  const hits = (p: { regex: RegExp }, text: string) => [...text.matchAll(p.regex)].map((m) => m[0]);
  test("pure move: parent and name with / or .", () => {
    const p = mentionPattern("/w", "/w/src/util/math.ts", "/w/src/lib/math.ts");
    expect(hits(p, "./util/math pkg.util.math math util/mathx")).toEqual([
      "util/math",
      "util.math",
    ]);
    expect(p.contains).toBe("math");
  });
  test("a new name: the old name alone", () => {
    const p = mentionPattern("/w", "/w/src/util/math.ts", "/w/src/util/sum.ts");
    expect(hits(p, "from .math import x; mathx")).toEqual(["math"]);
  });
  test("a file at the root: the name alone", () => {
    const p = mentionPattern("/w", "/w/math.py", "/w/lib/math.py");
    expect(hits(p, "import math")).toEqual(["math"]);
  });
});

describe("noEditSearch", () => {
  const m = (path: string, text: string) => ({ path, line: 1, text });
  test("pure move: the name alone under the old folder, the folder form elsewhere", () => {
    const s = noEditSearch("/w", "/w/src/util/math.ts", "/w/src/lib/math.ts");
    expect(s?.pattern.contains).toBe("math");
    expect(
      [..."./math ../math .math mathx".matchAll(s?.pattern.regex ?? /x/g)].map((x) => x[0]),
    ).toEqual(["math", "math", "math"]);
    expect(s?.keep(m("/w/src/util/a.ts", 'from "./math"'))).toBe(true);
    expect(s?.keep(m("/w/src/util/sub/b.ts", 'from "../math"'))).toBe(true);
    expect(s?.keep(m("/w/src/other/c.ts", "const math = 1"))).toBe(false);
    expect(s?.keep(m("/w/src/other/c.ts", 'from "../util/math"'))).toBe(true);
    // The moved file's own lines: the folder form only.
    expect(s?.keep(m("/w/src/util/math.ts", "// math"))).toBe(false);
  });
  test("a new name or a root file: none (mentionPattern already uses the name alone)", () => {
    expect(noEditSearch("/w", "/w/src/util/math.ts", "/w/src/util/sum.ts")).toBeUndefined();
    expect(noEditSearch("/w", "/w/math.py", "/w/lib/math.py")).toBeUndefined();
  });
});
