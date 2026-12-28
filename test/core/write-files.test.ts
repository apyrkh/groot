import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FileWrite, writeAll } from "../../src/core/write-files";
import { detectRuntime, type Runtime } from "../../src/runtime";

const rt = detectRuntime();
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tmp() {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "groot-wf-")));
  dirs.push(d);
  return d;
}

/** Creates a file and the FileWrite for replacing "old" with "new". */
function entry(dir: string, name: string, content = "old\n", bom = false): FileWrite {
  const path = join(dir, name);
  writeFileSync(path, (bom ? "﻿" : "") + content);
  const st = statSync(path);
  return {
    path,
    oldText: content,
    newText: content.replace("old", "new"),
    bom,
    mtimeMs: st.mtimeMs,
    size: st.size,
  };
}

const files = (dir: string) => readdirSync(dir).sort();

describe("writeAll", () => {
  test("replaces every file, keeps mode and BOM, leaves no temp file", async () => {
    const d = tmp();
    const a = entry(d, "a.ts", "old a\r\n", true);
    const b = entry(d, "b.ts");
    chmodSync(b.path, 0o750);
    const res = await writeAll(rt, [a, b]);
    expect(res).toEqual({ ok: true });
    expect(readFileSync(a.path, "utf8")).toBe("﻿new a\r\n");
    expect(readFileSync(b.path, "utf8")).toBe("new\n");
    expect(statSync(b.path).mode & 0o777).toBe(0o750);
    expect(files(d)).toEqual(["a.ts", "b.ts"]);
  });

  test("a changed file (content, mtime only, deleted) writes nothing", async () => {
    for (const how of ["content", "touch", "delete"]) {
      const d = tmp();
      const a = entry(d, "a.ts");
      const b = entry(d, "b.ts");
      if (how === "content") writeFileSync(b.path, "old!\n");
      if (how === "touch")
        utimesSync(b.path, new Date(Date.now() + 9000), new Date(Date.now() + 9000));
      if (how === "delete") rmSync(b.path);
      const res = await writeAll(rt, [a, b]);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.error).toContain("nothing written");
      expect(readFileSync(a.path, "utf8")).toBe("old\n");
      expect(files(d).filter((f) => f.includes(".groot-rename"))).toEqual([]);
    }
  });

  test("same size and same mtime but other content is caught by the content check", async () => {
    const d = tmp();
    const a = entry(d, "a.ts", "old1\n");
    writeFileSync(a.path, "old2\n");
    utimesSync(a.path, a.mtimeMs / 1000, a.mtimeMs / 1000);
    const res = await writeAll(rt, [a]);
    expect(res.ok).toBe(false);
    expect(readFileSync(a.path, "utf8")).toBe("old2\n");
  });

  test("an edit after the check that keeps the size and the mtime stops the write", async () => {
    const d = tmp();
    const a = entry(d, "a.ts", "old1\n");
    const b = entry(d, "b.ts", "old1\n");
    const res = await writeAll(rt, [a, b], async () => {
      writeFileSync(b.path, "old2\n");
      utimesSync(b.path, a.mtimeMs / 1000, a.mtimeMs / 1000);
      b.mtimeMs = (await rt.stat(b.path))?.mtimeMs ?? 0;
      return true;
    });
    expect(!res.ok && res.error).toContain("b.ts changed on disk; restored");
    expect(readFileSync(a.path, "utf8")).toBe("old1\n");
    expect(readFileSync(b.path, "utf8")).toBe("old2\n");
  });

  test("a failed temp write removes the temps and writes nothing", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const b = entry(d, "b.ts");
    let n = 0;
    const bad: Runtime = {
      ...rt,
      writeFile: async (p, t, m) => {
        if (++n === 2) throw new Error("no space");
        return rt.writeFile(p, t, m);
      },
    };
    const res = await writeAll(bad, [a, b]);
    expect(!res.ok && res.error).toContain("no space");
    expect(files(d)).toEqual(["a.ts", "b.ts"]);
    expect(readFileSync(a.path, "utf8")).toBe("old\n");
  });

  test("an OS error names the file, not its temp file", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const failing = (over: Partial<Runtime>): Runtime => ({ ...rt, ...over });
    const onWrite = await writeAll(
      failing({
        writeFile: async (p) => {
          throw new Error(`ENOSPC: no space left on device, open '${p}'`);
        },
      }),
      [a],
    );
    expect(!onWrite.ok && onWrite.error).toContain(`open '${a.path}'`);
    expect(!onWrite.ok && onWrite.error).not.toContain(".groot-rename-");
    const onRename = await writeAll(
      failing({
        rename: async (f, t) => {
          throw new Error(`EIO: rename '${f}' -> '${t}'`);
        },
      }),
      [a],
    );
    expect(!onRename.ok && onRename.error).toContain(`rename '${a.path}' -> '${a.path}'`);
    expect(files(d)).toEqual(["a.ts"]);
  });

  test("a failed rename restores the files already replaced", async () => {
    const d = tmp();
    const list = [entry(d, "a.ts"), entry(d, "b.ts"), entry(d, "c.ts")];
    let n = 0;
    const bad: Runtime = {
      ...rt,
      rename: async (f, t) => {
        if (++n === 3) throw new Error("io error");
        return rt.rename(f, t);
      },
    };
    const res = await writeAll(bad, list);
    expect(!res.ok && res.error).toContain("restored");
    for (const f of list) expect(readFileSync(f.path, "utf8")).toBe("old\n");
    expect(files(d)).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  test("a change between the guard and the replace of a later file rolls back", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const b = entry(d, "b.ts");
    let renames = 0;
    const racing: Runtime = {
      ...rt,
      rename: async (f, t) => {
        await rt.rename(f, t);
        if (++renames === 1) writeFileSync(b.path, "old but edited\n");
      },
    };
    const res = await writeAll(racing, [a, b]);
    expect(!res.ok && res.error).toContain("b.ts changed on disk");
    expect(readFileSync(a.path, "utf8")).toBe("old\n");
    expect(readFileSync(b.path, "utf8")).toBe("old but edited\n");
    expect(files(d)).toEqual(["a.ts", "b.ts"]);
  });

  test("an edit after our write blocks the restore and is named", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const b = entry(d, "b.ts");
    let renames = 0;
    const bad: Runtime = {
      ...rt,
      rename: async (f, t) => {
        if (++renames === 2) {
          writeFileSync(a.path, "someone else\n");
          throw new Error("io error");
        }
        return rt.rename(f, t);
      },
    };
    const res = await writeAll(bad, [a, b]);
    expect(!res.ok && res.error).toContain(`could not restore: ${a.path}`);
    expect(readFileSync(a.path, "utf8")).toBe("someone else\n");
  });

  test("a file that is not valid UTF-8 is refused before any write", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const path = join(d, "latin1.ts");
    writeFileSync(path, Buffer.from([0x6f, 0x6c, 0x64, 0x20, 0xe9, 0x0a])); // "old \xe9\n"
    const st = statSync(path);
    const text = readFileSync(path, "utf8");
    const b: FileWrite = {
      path,
      oldText: text,
      newText: text.replace("old", "new"),
      bom: false,
      mtimeMs: st.mtimeMs,
      size: st.size,
    };
    const res = await writeAll(rt, [a, b]);
    expect(!res.ok && res.error).toContain("latin1.ts is not valid UTF-8");
    expect(readFileSync(a.path, "utf8")).toBe("old\n");
    expect([...readFileSync(path)]).toEqual([0x6f, 0x6c, 0x64, 0x20, 0xe9, 0x0a]);
    expect(files(d)).toEqual(["a.ts", "latin1.ts"]);
  });

  test("read-only and hard-linked files are refused before any write", async () => {
    const d = tmp();
    const a = entry(d, "a.ts");
    const ro = entry(d, "ro.ts");
    chmodSync(ro.path, 0o444);
    const res = await writeAll(rt, [a, ro]);
    expect(!res.ok && res.error).toContain("ro.ts is read-only");
    expect(readFileSync(a.path, "utf8")).toBe("old\n");
    chmodSync(ro.path, 0o644);
    const hl = entry(d, "hl.ts");
    linkSync(hl.path, join(d, "hl2.ts"));
    const res2 = await writeAll(rt, [a, hl]);
    expect(!res2.ok && res2.error).toContain("hl.ts has hard links");
    expect(readFileSync(a.path, "utf8")).toBe("old\n");
    expect(files(d)).toEqual(["a.ts", "hl.ts", "hl2.ts", "ro.ts"]);
  });

  describe("file moves", () => {
    test("a move writes the new path in the target folder and removes the old path last", async () => {
      const d = tmp();
      mkdirSync(join(d, "sub"));
      const a = {
        ...entry(d, "Base.ts", "old Base\r\n", true),
        moveTo: join(d, "sub/Root.ts"),
      };
      const b = entry(d, "Use.ts", "old Base use\n");
      const order: string[] = [];
      const spy: Runtime = {
        ...rt,
        writeFile: (p, ...r) => {
          order.push(`write ${p.slice(d.length + 1).replace(/\.groot-rename-.*/, "tmp")}`);
          return rt.writeFile(p, ...r);
        },
        remove: (p) => {
          order.push(`remove ${p.slice(d.length + 1)}`);
          return rt.remove(p);
        },
      };
      expect(await writeAll(spy, [a, b])).toEqual({ ok: true });
      expect(readFileSync(join(d, "sub/Root.ts"), "utf8")).toBe("\uFEFFnew Base\r\n");
      expect(readFileSync(b.path, "utf8")).toBe("new Base use\n");
      expect(files(d)).toEqual(["Use.ts", "sub"]);
      expect(files(join(d, "sub"))).toEqual(["Root.ts"]);
      expect(order).toEqual(["write sub/tmp", "write tmp", "remove Base.ts"]);
    });

    test("an existing target refuses before any write", async () => {
      const d = tmp();
      const a = { ...entry(d, "Base.ts"), moveTo: join(d, "Root.ts") };
      writeFileSync(join(d, "Root.ts"), "mine\n");
      const res = await writeAll(rt, [a]);
      expect(!res.ok && res.error).toBe(
        `rename refused, nothing written: ${join(d, "Root.ts")} exists (a file would be moved there)`,
      );
      expect(readFileSync(join(d, "Root.ts"), "utf8")).toBe("mine\n");
      expect(files(d)).toEqual(["Base.ts", "Root.ts"]);
    });

    test("a later failure: old content back, no target, no temp", async () => {
      const d = tmp();
      const a = { ...entry(d, "Base.ts"), moveTo: join(d, "Root.ts") };
      const b = entry(d, "Use.ts");
      let n = 0;
      const bad: Runtime = {
        ...rt,
        rename: async (f, t) => {
          if (++n === 2) throw new Error("io error");
          return rt.rename(f, t);
        },
      };
      const res = await writeAll(bad, [a, b]);
      expect(!res.ok && res.error).toContain("restored");
      expect(readFileSync(a.path, "utf8")).toBe("old\n");
      expect(files(d)).toEqual(["Base.ts", "Use.ts"]);
    });

    test("a failure while removing old paths brings the removed ones back", async () => {
      const d = tmp();
      const a = { ...entry(d, "A.ts"), moveTo: join(d, "A2.ts") };
      const b = { ...entry(d, "B.ts"), moveTo: join(d, "B2.ts") };
      let n = 0;
      const bad: Runtime = {
        ...rt,
        remove: async (p) => {
          if (p.endsWith("B.ts") && ++n === 1) throw new Error("busy");
          return rt.remove(p);
        },
      };
      const res = await writeAll(bad, [a, b]);
      expect(!res.ok && res.error).toContain("restored");
      expect(readFileSync(a.path, "utf8")).toBe("old\n");
      expect(readFileSync(b.path, "utf8")).toBe("old\n");
      expect(files(d)).toEqual(["A.ts", "B.ts"]);
    });
  });
});
