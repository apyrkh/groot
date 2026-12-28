// Files of one name with different extensions (`used.ts` and `used.js`): an `include` loads only the
// one of the highest priority, so no loaded config owns the other, and a write must still reach it.
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { ENGINES, tempShell } from "./temp-shell";

const CONFIG = `{"compilerOptions":{"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true,"allowJs":true,"types":[]},"include":["src"]}\n`;
const FILES = {
  "package.json": '{"name":"app","type":"module"}\n',
  "tsconfig.json": CONFIG,
  "src/lib.ts": "export const boom = 1;\n",
};
const use = 'import { boom } from "./lib";\n\nexport const own = boom;\n';
const types = 'import { boom } from "./lib";\n\nexport declare const own: typeof boom;\n';

describe.each([...ENGINES])("files of one name (%s)", (engine) => {
  describe("each hidden file uses the name", () => {
    const users = {
      "src/used.ts": use,
      "src/used.js": use,
      "src/view.tsx": use,
      "src/view.jsx": use,
      "src/typed.ts": use,
      "src/typed.d.ts": types,
      "src/mod.mts": use,
      "src/mod.mjs": use,
    };
    const shell = tempShell(engine, { ...FILES, ...users });
    afterAll(() => shell.cleanup());
    const read = (rel: string) => readFileSync(shell.path(rel), "utf8");

    test("refs lists them, rename and mv write them", async () => {
      const refs = await shell.sh("refs", "boom");
      for (const rel of Object.keys(users)) expect(refs.stdout).toContain(rel);

      const rename = await shell.sh("rename", "boom", "crash", "src/lib.ts");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      for (const [rel, text] of Object.entries(users))
        expect([rel, read(rel)]).toEqual([rel, text.replaceAll("boom", "crash")]);

      const mv = await shell.sh("mv", "src/lib.ts", "src/core/lib.ts");
      expect([mv.stderr, mv.code]).toEqual(["", 0]);
      for (const rel of Object.keys(users)) expect(read(rel)).toContain('from "./core/lib"');
    });
  });

  describe("both files declare the name", () => {
    const own = "export const boom = 1;\nexport const twice = boom * 2;\n";
    const files = {
      "src/both.ts": own,
      "src/both.js": own,
      "src/user.ts": 'import { boom } from "./both";\n\nexport const a = boom;\n',
    };
    const shell = tempShell(engine, { ...FILES, "src/lib.ts": "export {};\n", ...files });
    afterAll(() => shell.cleanup());
    const read = (rel: string) => readFileSync(shell.path(rel), "utf8");

    test("rename changes the asked one with its uses, and not the other", async () => {
      const rename = await shell.sh("rename", "boom", "crash", "src/both.ts");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      expect(read("src/both.ts")).toBe(own.replaceAll("boom", "crash"));
      expect(read("src/user.ts")).toBe(files["src/user.ts"].replaceAll("boom", "crash"));
      expect(read("src/both.js")).toBe(own);

      const hidden = await shell.sh("rename", "boom", "bang", "src/both.js");
      expect([hidden.stderr, hidden.code]).toEqual(["", 0]);
      expect(read("src/both.js")).toBe(own.replaceAll("boom", "bang"));
      expect(read("src/both.ts")).toBe(own.replaceAll("boom", "crash"));
    });
  });

  describe("compiler output next to the sources, ignored by git", () => {
    const output = { "src/used.js": use, "src/used.d.ts": types };
    const shell = tempShell(engine, {
      ...FILES,
      ".gitignore": "src/*.js\nsrc/*.d.ts\n",
      "src/used.ts": use,
      ...output,
    });
    spawnSync("git", ["init", "-q"], { cwd: shell.dir });
    afterAll(() => shell.cleanup());

    test("rename leaves it alone", async () => {
      const rename = await shell.sh("rename", "boom", "crash", "src/lib.ts");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      expect(readFileSync(shell.path("src/used.ts"), "utf8")).toContain("own = crash");
      for (const [rel, text] of Object.entries(output))
        expect(readFileSync(shell.path(rel), "utf8")).toBe(text);
    });
  });

  describe("a source that git ignores hides a file that git keeps", () => {
    const shell = tempShell(engine, {
      ...FILES,
      ".gitignore": "src/used.ts\n",
      "src/used.ts": use,
      "src/used.js": use,
    });
    spawnSync("git", ["init", "-q"], { cwd: shell.dir });
    afterAll(() => shell.cleanup());

    test("rename writes the kept file", async () => {
      const rename = await shell.sh("rename", "boom", "crash", "src/lib.ts");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      expect(readFileSync(shell.path("src/used.js"), "utf8")).toContain("own = crash");
    });
  });
});
