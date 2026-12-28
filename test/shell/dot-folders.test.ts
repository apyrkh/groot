// Files whose path has a name that starts with a dot: the default include of a tsconfig.json leaves
// them out, so no loaded config owns them, and a write must still reach their uses.
import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ENGINES, tempShell } from "./temp-shell";

const OPTIONS =
  '"strict":true,"module":"esnext","moduleResolution":"bundler","noEmit":true,"types":[]';
const FILES = {
  "package.json": '{"name":"app","type":"module"}\n',
  "src/theme.ts": "export const brand = 1;\n",
  "src/app.ts": 'import { brand } from "./theme";\n\nexport const app = brand;\n',
};
const use = (path: string) => `import { brand } from "${path}";\n\nexport const own = brand;\n`;
const DOTTED = {
  ".storybook/preview.ts": use("../src/theme"),
  ".storybook/deep/more.ts": use("../../src/theme"),
  ".lint.ts": use("./src/theme"),
  "src/.dev/tool.ts": use("../theme"),
};

/** Configs that load `src` and none of the files of `DOTTED`. */
const CONFIGS: Record<string, string> = {
  "no include": `{"compilerOptions":{${OPTIONS}}}\n`,
  "an include with wildcards": `{"compilerOptions":{${OPTIONS}},"include":["**/*",".storybook"]}\n`,
  "an extended config that is not installed": `{"extends":"@tsconfig/none/tsconfig.json","compilerOptions":{${OPTIONS}}}\n`,
};

describe.each([...ENGINES])("files with a dot name (%s)", (engine) => {
  describe.each(Object.entries(CONFIGS))("%s", (_name, config) => {
    const shell = tempShell(engine, { ...FILES, ...DOTTED, "tsconfig.json": config });
    afterAll(() => shell.cleanup());
    const read = (rel: string) => readFileSync(shell.path(rel), "utf8");

    test("refs lists their uses, rename and mv write them", async () => {
      const refs = await shell.sh("refs", "brand");
      for (const rel of Object.keys(DOTTED)) expect(refs.stdout).toContain(rel);

      const rename = await shell.sh("rename", "brand", "accent");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      for (const rel of Object.keys(DOTTED)) expect(read(rel)).not.toContain("brand");

      const mv = await shell.sh("mv", "src/theme.ts", "src/ui/theme.ts");
      expect([mv.stderr, mv.code]).toEqual(["", 0]);
      expect(read(".storybook/preview.ts")).toContain('"../src/ui/theme"');
      expect(read(".storybook/deep/more.ts")).toContain('"../../src/ui/theme"');
      expect(read(".lint.ts")).toContain('"./src/ui/theme"');
      expect(read("src/.dev/tool.ts")).toContain('"../ui/theme"');
    });
  });

  describe.each([
    ["dot folder", ".tools/used.ts", ""],
    ["folder outside `include`", "tools/used.ts", ',"include":["src"]'],
  ])("a file in a %s that an included file imports", (_where, file, include) => {
    // The server reads it with the `paths` of tsconfig.json, so nothing is missing.
    const shell = tempShell(engine, {
      ...FILES,
      "tsconfig.json": `{"compilerOptions":{${OPTIONS},"paths":{"@/*":["./src/*"]}}${include}}\n`,
      [file]: `${use("@/theme")}// brand\n`,
      "src/main.ts": `export * from "../${file.replace(".ts", "")}";\n`,
    });
    afterAll(() => shell.cleanup());

    test("check, rename and mv work as for an included file", async () => {
      const check = await shell.sh("check", file);
      expect(check.stdout).toStartWith(`clean: ${file}\n`);
      const rename = await shell.sh("rename", "brand", "accent");
      expect([rename.stderr, rename.code]).toEqual(["", 0]);
      const mv = await shell.sh("mv", "src/theme.ts", "src/ui/theme.ts");
      expect([mv.stderr, mv.code]).toEqual(["", 0]);
      expect(readFileSync(shell.path(file), "utf8")).toBe(
        'import { accent } from "@/ui/theme";\n\nexport const own = accent;\n// brand\n',
      );
    });
  });

  describe("a file that reads the `paths` of a config that does not load it", () => {
    const text = use("@/theme");
    const shell = tempShell(engine, {
      ...FILES,
      "tsconfig.json": `{"compilerOptions":{${OPTIONS},"paths":{"@/*":["./src/*"]}}}\n`,
      ".storybook/preview.ts": text,
    });
    afterAll(() => shell.cleanup());

    test("rename is refused and names it", async () => {
      const { stderr, code } = await shell.sh("rename", "brand", "accent");
      expect(code).toBe(1);
      expect(stderr).toContain("nothing written");
      expect(stderr).toContain(".storybook/preview.ts");
      expect(readFileSync(shell.path(".storybook/preview.ts"), "utf8")).toBe(text);
    });
  });

  describe.each([
    [
      // A declaration map makes the server show the source as the definition.
      "the build output, by `imports` of package.json",
      {
        "package.json": '{"name":"app","type":"module","imports":{"#app/*":"./dist/*.js"}}\n',
        "dist/theme.js": "export const brand = 1;\n",
        "dist/theme.d.ts": "export declare const brand = 1;\n//# sourceMappingURL=theme.d.ts.map\n",
        "dist/theme.d.ts.map":
          '{"version":3,"file":"theme.d.ts","sourceRoot":"","sources":["../src/theme.ts"],"names":[],"mappings":"AAAA,eAAO,MAAM,KAAK,IAAI,CAAC"}',
        "tools/used.ts": use("#app/theme"),
      },
    ],
    [
      "a `declare module`",
      {
        "tools/modules.d.ts": 'declare module "#app/*" {\n  export const brand: number;\n}\n',
        "tools/used.ts": `/// <reference path="./modules.d.ts" />\n${use("#app/theme")}`,
      },
    ],
  ])("a `paths` key that leads the server to %s", (_where, files) => {
    const shell = tempShell(engine, {
      ...FILES,
      "tsconfig.json": `{"compilerOptions":{${OPTIONS},"paths":{"#app/*":["./src/*","./dist/*"]}},"include":["src"]}\n`,
      ...files,
    });
    afterAll(() => shell.cleanup());

    test("rename is refused and names the file", async () => {
      const { stderr, code } = await shell.sh("rename", "brand", "accent", "src/theme.ts:1");
      expect(code).toBe(1);
      expect(stderr).toContain("nothing written");
      expect(stderr).toContain("tools/used.ts");
      expect(readFileSync(shell.path("tools/used.ts"), "utf8")).toBe(files["tools/used.ts"]);
    });
  });

  describe("check of a file that no config loads", () => {
    const shell = tempShell(engine, {
      ...FILES,
      "tsconfig.json": CONFIGS["no include"] as string,
      "node_modules/@types/node/package.json":
        '{"name":"@types/node","version":"1.0.0","types":"index.d.ts"}\n',
      "node_modules/@types/node/index.d.ts": "declare const process: { cwd(): string };\n",
      ".storybook/main.ts": "export const dir: string = process.cwd();\n",
      ".storybook/bad.ts": "export const dir: number = process.cwd();\n",
    });
    afterAll(() => shell.cleanup());

    test("the installed types are known, and a real error is reported", async () => {
      const { stdout } = await shell.sh("check", ".storybook/main.ts", ".storybook/bad.ts");
      expect(stdout).toContain("clean: .storybook/main.ts");
      expect(stdout).toContain("TS2322");
      expect(stdout).not.toContain("process");
    });
  });
});
