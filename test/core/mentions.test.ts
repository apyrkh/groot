import { afterEach, describe, expect, test } from "bun:test";
import { wordRegex } from "../../src/core/dependents";
import {
  findMentions,
  findUnreadMentions,
  mentionsInText,
  unreadNote,
} from "../../src/core/mentions";
import { MAX_TEXT_FILE_BYTES } from "../../src/core/source-text";
import type { Runtime } from "../../src/runtime";
import { makeEnv, type TestEnv } from "../fake-lsp/helpers";

describe("mentionsInText", () => {
  const word = wordRegex("Foo");
  test("whole words only, one entry per line, 1-based lines", () => {
    const text = "FooBar\nnew Foo(Foo)\n$Foo Foo$ _Foo\n// Foo here\r\nx.Foo()";
    expect(mentionsInText(text, word)).toEqual([
      { line: 2, text: "new Foo(Foo)" },
      { line: 4, text: "// Foo here" },
      { line: 5, text: "x.Foo()" },
    ]);
  });
  test("edited places are skipped; a line with another use stays", () => {
    const text = "import { Foo } from 'x';\nFoo(); // Foo";
    const skip = new Set(["1:10", "2:1"]);
    expect(mentionsInText(text, word, skip)).toEqual([{ line: 2, text: "Foo(); // Foo" }]);
    expect(mentionsInText(text, word, new Set(["1:10", "2:1", "2:11"]))).toEqual([]);
  });
});

describe("mentionsInText: path pattern and edit ranges", () => {
  const path = /(?<![\w$])util[./]math(?![\w$])/g;
  test("a match that overlaps an edited range is skipped", () => {
    const text =
      'import { add } from "./util/math";\n// see util/math\nfrom pkg.util.math import add';
    // The edit covers the string contents of line 1, and only `math` on line 3.
    const ranges = [
      { start: { line: 1, column: 22 }, end: { line: 1, column: 33 } },
      { start: { line: 3, column: 15 }, end: { line: 3, column: 19 } },
    ];
    expect(mentionsInText(text, path, new Set(), ranges)).toEqual([
      { line: 2, text: "// see util/math" },
    ]);
  });
  test("both separators match, a longer name does not", () => {
    const text = "a/util/math\nb.util.math\nutil/mathx\nmyutil/math";
    expect(mentionsInText(text, path).map((m) => m.line)).toEqual([1, 2]);
  });
});

describe("findMentions", () => {
  let env: TestEnv;
  afterEach(() => env.cleanup());

  test("edited files first, then the other files, each by path and line", async () => {
    env = makeEnv();
    const edited = env.file("src/z.fake", "Widget a\n// Widget doc\n");
    env.file("src/a.fake", "x\nWidget title\n");
    env.file("lib/b.fake", "WidgetFactory\nWidget()\n");
    env.file("node_modules/x/a.fake", "Widget in ignored dir");
    env.file("notes.txt", "Widget in a file the provider does not claim");
    const r = await findMentions(env.runtime, env.provider, env.root, "Widget", [
      {
        path: edited,
        before: "Widget a\n// Widget doc\n",
        after: "Gadget a\n// Widget doc\n",
        positions: [{ line: 1, column: 1 }],
      },
    ]);
    expect(r.walkCapped).toBe(false);
    expect(r.lines.map((m) => [m.path.slice(env.root.length + 1), m.line, m.text])).toEqual([
      ["src/z.fake", 2, "// Widget doc"],
      ["lib/b.fake", 2, "Widget()"],
      ["src/a.fake", 2, "Widget title"],
    ]);
  });

  test("shown lines of an edited file come from the text after the edit", async () => {
    env = makeEnv();
    const p = env.file("a.fake", "Widget(); // Widget\n");
    const r = await findMentions(env.runtime, env.provider, env.root, "Widget", [
      {
        path: p,
        before: "Widget(); // Widget\n",
        after: "Gadget(); // Widget\n",
        positions: [{ line: 1, column: 1 }],
      },
    ]);
    expect(r.lines.map((m) => m.text)).toEqual(["Gadget(); // Widget"]);
  });

  test("a moved edited file is listed and sorted under its new path", async () => {
    env = makeEnv();
    const a = env.file("a/x.fake", "Widget a\n// Widget\n");
    const b = env.file("b/old.fake", "Widget b\n// Widget\n");
    const r = await findMentions(env.runtime, env.provider, env.root, "Widget", [
      { path: a, before: "Widget a\n// Widget\n", positions: [{ line: 1, column: 1 }] },
      {
        path: b,
        moveTo: `${env.root}/a/new.fake`,
        before: "Widget b\n// Widget\n",
        positions: [{ line: 1, column: 1 }],
      },
    ]);
    expect(r.lines.map((m) => m.path.slice(env.root.length + 1))).toEqual([
      "a/new.fake",
      "a/x.fake",
    ]);
  });

  test("a 1 MB file is scanned; one over the limit and unread ones are named", async () => {
    env = makeEnv();
    env.file("big.fake", `Widget ${"x".repeat(1_000_001)}`);
    const huge = env.file("huge.fake", `Widget ${"x".repeat(MAX_TEXT_FILE_BYTES)}`);
    const locked = env.file("locked.fake", "Widget");
    const gone = env.file("gone.fake", "Widget");
    env.file("sub/a.fake", "Widget");
    const denied = Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    const missing = Object.assign(new Error("ENOENT: no such file"), { code: "ENOENT" });
    const runtime: Runtime = {
      ...env.runtime,
      readFile: (p) =>
        p === locked || p === gone
          ? Promise.reject(p === gone ? missing : denied)
          : env.runtime.readFile(p),
      readdir: (p) => (p === `${env.root}/sub` ? Promise.reject(denied) : env.runtime.readdir(p)),
    };
    const r = await findMentions(runtime, env.provider, env.root, "Widget", []);
    expect(r.lines.map((m) => m.path)).toEqual([`${env.root}/big.fake`]);
    expect(r.tooLarge).toEqual([huge]);
    expect(r.failed).toEqual([locked, `${env.root}/sub`]);
  });

  test("a cancelled call returns no lines", async () => {
    env = makeEnv();
    env.file("a.fake", "Widget");
    const ac = new AbortController();
    ac.abort();
    const r = await findMentions(env.runtime, env.provider, env.root, "Widget", [], ac.signal);
    expect(r.lines).toEqual([]);
  });

  test("a pattern needle searches files that hold its text", async () => {
    env = makeEnv();
    env.file("a.fake", "load('../util/math')\n");
    env.file("b.fake", "math only\n");
    const r = await findMentions(
      env.runtime,
      env.provider,
      env.root,
      {
        regex: /(?<![\w$])util[./]math(?![\w$])/g,
        contains: "math",
      },
      [],
    );
    expect(r.lines.map((m) => [m.path.slice(env.root.length + 1), m.line])).toEqual([
      ["a.fake", 1],
    ]);
  });
});

describe("files no server reads", () => {
  let env: TestEnv;
  afterEach(() => env.cleanup());
  const provider = () => ({ ...env.provider, textOnlyExtensions: [".vue", ".astro"] });

  test("counted by line and file, whole words only, ignored folders left out", async () => {
    env = makeEnv();
    env.file("src/a.fake", "Widget\n");
    env.file("src/App.vue", "<Widget />\nWidget() Widget\nWidgets\n");
    env.file("src/pages/x.astro", "import { Widget } from './w';\n");
    env.file("src/p.svelte", "Widget\n");
    env.file("node_modules/x/b.vue", "Widget\n");
    env.file("README.md", "Widget\n");
    const r = await findUnreadMentions(env.runtime, provider(), env.root, "Widget");
    expect(r).toEqual({
      lines: 3,
      files: 2,
      exts: [".astro", ".vue"],
      paths: [`${env.root}/src/App.vue`, `${env.root}/src/pages/x.astro`],
      walkCapped: false,
    });
  });

  test("no list, or no match: nothing", async () => {
    env = makeEnv();
    env.file("src/App.vue", "Gadget\n");
    expect(await findUnreadMentions(env.runtime, env.provider, env.root, "Gadget")).toBeUndefined();
    expect(await findUnreadMentions(env.runtime, provider(), env.root, "Widget")).toBeUndefined();
  });

  test("findMentions counts them as well, apart from its lines", async () => {
    env = makeEnv();
    env.file("src/b.fake", "// Widget\n");
    env.file("src/App.vue", "<Widget />\n");
    const r = await findMentions(env.runtime, provider(), env.root, "Widget", []);
    expect(r.lines.map((m) => m.path.slice(env.root.length + 1))).toEqual(["src/b.fake"]);
    expect(r.unread).toMatchObject({ lines: 1, files: 1, exts: [".vue"], walkCapped: false });
  });

  test("note wording", () => {
    const shown = (p: string) => p.slice("/w/".length);
    const one = {
      lines: 1,
      files: 1,
      exts: [".vue"],
      paths: ["/w/src/App.vue"],
      walkCapped: false,
    };
    expect(unreadNote(one, shown)).toBe("(also 1 text mention in src/App.vue, not checked)");
    expect(unreadNote({ ...one, lines: 3, files: 2, paths: ["/w/a.vue", "/w/b.vue"] }, shown)).toBe(
      "(also 3 text mentions in a.vue, b.vue, not checked)",
    );
    expect(
      unreadNote(
        { lines: 12, files: 8, exts: [".astro", ".mdx"], walkCapped: true },
        shown,
        "not renamed",
      ),
    ).toBe("(also at least 12 text mentions in 8 .astro/.mdx files, not checked, not renamed)");
  });
});
