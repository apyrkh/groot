// What `mv` lists: the paths that no longer lead to their file, and no others.
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, renameSync } from "node:fs";
import type { LockResult } from "../../src/core/write-lock";
import { runShell } from "../../src/shell/shell";
import { ENGINES, tempShell } from "./temp-shell";

const open: { cleanup(): Promise<void> }[] = [];
afterEach(async () => {
  for (const p of open.splice(0)) await p.cleanup();
});
const shell = (engine: (typeof ENGINES)[number], files: Record<string, string>) => {
  const p = tempShell(engine, files);
  open.push(p);
  return p;
};
const HEADER = /^text mentions not updated/;
/** The lines of the list, without the header. */
const listed = (stdout: string) => {
  const lines = stdout.trimEnd().split("\n");
  const at = lines.findIndex((l) => HEADER.test(l));
  return at < 0 ? [] : lines.slice(at + 1);
};

for (const engine of ENGINES)
  describe(`mv lists the paths that break (${engine})`, () => {
    test("a path with a query, in an importer and in the moved file", async () => {
      const p = shell(engine, {
        "src/main.ts":
          'export const m = 1;\nexport const page = (x: string) => import(`./page.ts?x=${x}`);\nexport const self = "./main.ts#top";\n',
        "src/page.ts": "export const p = 1;\n",
        "src/app.ts":
          'import { m } from "./main";\nexport const load = (x: string) => import(`./main.ts?page=${x}`);\nexport const raw = "./main?raw";\nexport const other = "./page?raw";\nexport const a = m;\n',
      });
      const out = await p.sh("mv", "src/main.ts", "src/ui/main.ts");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      expect(listed(out.stdout)).toEqual([
        "src/app.ts:2: export const load = (x: string) => import(`./main.ts?page=${x}`);",
        'src/app.ts:3: export const raw = "./main?raw";',
        "src/ui/main.ts:2: export const page = (x: string) => import(`./page.ts?x=${x}`);",
      ]);
    });

    test("only importers with a query: moved, and listed", async () => {
      const line = 'export const url = "./main.ts?url";';
      const p = shell(engine, {
        "src/main.ts": "export const m = 1;\n",
        "src/app.ts": `${line}\n`,
      });
      const out = await p.sh("mv", "src/main.ts", "src/ui/main.ts");
      expect(out).toMatchObject({ code: 0, stderr: "" });
      expect(listed(out.stdout)).toEqual([`src/app.ts:1: ${line}`]);
    });

    test("a stylesheet and a folder beside the moved file", async () => {
      const p = shell(engine, {
        "src/ui/chart.ts":
          'export const css = new URL("./chart.css", import.meta.url);\nexport const dir = new URL("./img/", import.meta.url);\nexport const up = new URL("../theme.css", import.meta.url);\nexport const none = "./gone.css";\nexport const dots = ["./", "../"];\n',
        "src/ui/chart.css": "a {}\n",
        "src/ui/img/a.svg": "<svg/>\n",
        "src/theme.css": "a {}\n",
      });
      const out = await p.sh("mv", "src/ui/chart.ts", "src/sim/chart.ts");
      expect(out.code).toBe(0);
      expect(listed(out.stdout)).toEqual([
        'src/sim/chart.ts:1: export const css = new URL("./chart.css", import.meta.url);',
        'src/sim/chart.ts:2: export const dir = new URL("./img/", import.meta.url);',
      ]);
    });

    test("a folder of the same depth, and a name in the same folder: nothing to list", async () => {
      const p = shell(engine, {
        "src/a/x.ts":
          'import { d } from "../dep/dep";\nexport const x = d;\nexport const s = "../dep/dep";\n',
        "src/dep/dep.ts": "export const d = 1;\n",
        "src/c/a/x.ts": "export const own = 1;\n",
        "src/c/use.ts": 'import { own } from "./a/x";\nexport const u = [own, "./a/x"];\n',
        "src/use.ts": 'import { x } from "./a/x";\nexport const u = x;\n',
      });
      const out = await p.sh("mv", "src/a/x.ts", "src/b/x.ts");
      expect(out.stdout).toBe(
        "Moved src/a/x.ts → src/b/x.ts: 1 edit in 1 file (applied)\nsrc/use.ts: 1:20\n",
      );
      const tsx = await p.sh("mv", "src/b/x.ts", "src/b/x.tsx");
      expect(listed(tsx.stdout)).toEqual([]);
    });

    test("a common name: only what can be a path to the file", async () => {
      const p = shell(engine, {
        "src/state/inbox.ts": "export const inbox = 1;\n",
        "src/use.ts":
          'import { inbox } from "./state/inbox";\n// see state/inbox.ts\n// all of inbox.ts\nexport const u = { inbox, kind: "inbox", route: "/inbox", api: "/api/inbox" };\nexport const o = u.inbox;\n// state.inbox, state/inbox-old, state/inbox.test.ts\nexport const alias = "@/inbox";\n',
        "src/view/inbox.ts": "export const view = 1;\n",
        "src/view/own.ts": 'export { view } from "./inbox";\nexport const s = "./inbox";\n',
      });
      const out = await p.sh("mv", "src/state/inbox.ts", "src/state/mail.ts");
      expect(out.code).toBe(0);
      expect(listed(out.stdout)).toEqual([
        "src/use.ts:2: // see state/inbox.ts",
        "src/use.ts:3: // all of inbox.ts",
        'src/use.ts:7: export const alias = "@/inbox";',
      ]);
    });

    test("an alias with $, a path from the root, a name of a package", async () => {
      const p = shell(engine, {
        "main.ts": "export const m = 1;\n",
        "index.html":
          '<script type="module" src="/main.ts"></script>\n<a href="/api/main.ts">x</a>\n',
        "src/lib/math.ts": "export const add = 1;\n",
        "src/page.svelte": '<script>import { add } from "$lib/math";</script>\n',
        "core/package.json": '{"name":"@app/core","exports":{"./*":"./src/*.ts"}}',
        "core/src/inbox.ts": "export const inbox = 1;\n",
        "src/App.vue": '<script>import { inbox } from "@app/core/inbox";</script>\n',
      });
      const last = async (...argv: string[]) =>
        (await p.sh("mv", ...argv)).stdout.trimEnd().split("\n").at(-1);
      const note = (file: string) => `(also 1 text mention in ${file}, not checked, not updated)`;
      expect(await last("src/lib/math.ts", "src/lib/sum.ts")).toBe(note("src/page.svelte"));
      expect(await last("main.ts", "src/main.ts")).toBe(note("index.html"));
      expect(await last("core/src/inbox.ts", "core/src/mail.ts")).toBe(note("src/App.vue"));
    });

    test("a file that another command is about to put there", async () => {
      const p = shell(engine, { "src/a.ts": "export const a = 1;\n" });
      // The wait for the lock, in which the other command moves the file.
      const writeLock = async () => {
        renameSync(p.path("src/a.ts"), p.path("src/b.ts"));
        return {} as LockResult;
      };
      const out = await runShell({ ...p.deps, writeLock }, ["mv", "src/b.ts", "src/lib/b.ts"]);
      expect(out).toMatchObject({ code: 0, stderr: "" });
    });

    test("a folder as the target", async () => {
      const files = {
        "src/x.ts": "export const x = 1;\n",
        "src/use.ts": 'import { x } from "./x";\nexport const u = x;\n',
        "src/sim/keep.ts": "export const k = 1;\n",
      };
      for (const to of ["src/sim", "src/sim/", "./src/sim/."]) {
        const p = shell(engine, files);
        const out = await p.sh("mv", "src/x.ts", to);
        expect(out).toMatchObject({ code: 0, stderr: "" });
        expect(out.stdout).toStartWith("Moved src/x.ts → src/sim/x.ts: 1 edit in 1 file (applied)");
      }
      const p = shell(engine, files);
      expect((await p.sh("mv", "src/x.ts", "src/new/")).stdout).toStartWith(
        "Moved src/x.ts → src/new/x.ts:",
      );
      expect(existsSync(p.path("src/new/x.ts"))).toBe(true);
      expect((await p.sh("mv", "src/sim/keep.ts", "src/new")).code).toBe(0);
      expect((await p.sh("mv", "src/use.ts", "src")).stderr).toBe(
        "the target is the file itself (src/use.ts); nothing to do",
      );
    });
  });
