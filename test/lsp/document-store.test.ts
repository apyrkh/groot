import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOAD } from "../../src/core/budget";
import {
  DocumentStore,
  type DocumentStoreOptions,
  type SyncedDoc,
} from "../../src/lsp/document-store";
import { detectRuntime } from "../../src/runtime";

const runtime = detectRuntime();
const root = realpathSync(mkdtempSync(join(tmpdir(), "groot-store-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));

let n = 0;
function file(content: string, name = `f${n++}.txt`): string {
  const p = join(root, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(p, content);
  return p;
}

/** Sets an mtime `ageSec` seconds in the past. */
function age(p: string, ageSec: number): void {
  const t = Date.now() / 1000 - ageSec;
  utimesSync(p, t, t);
}

function edit(p: string, content: string, ageSec = 100): void {
  writeFileSync(p, content);
  age(p, ageSec);
}

function setup(opts: Partial<DocumentStoreOptions> = {}, rt = runtime) {
  const calls: string[] = [];
  const store = new DocumentStore(
    rt,
    {
      open: (p, d: SyncedDoc) => calls.push(`open ${short(p)} v${d.version}`),
      change: (p, d: SyncedDoc) => calls.push(`change ${short(p)} v${d.version}`),
      close: (p) => calls.push(`close ${short(p)}`),
    },
    { max: LOAD.maxDocs, ...opts },
  );
  return { store, calls };
}
const short = (p: string) => p.slice(root.length + 1);

describe("open", () => {
  test("first sync opens once with version 1; a second sync sends nothing", async () => {
    const f = file("hello");
    age(f, 100);
    const { store, calls } = setup();
    const d = await store.sync(f, "text");
    expect(d).toMatchObject({ text: "hello", version: 1, languageId: "text", bom: false });
    await store.sync(f, "text");
    expect(calls).toEqual([`open ${short(f)} v1`]);
  });

  test("a BOM is removed from the text and remembered", async () => {
    const f = file("﻿abc");
    const { store } = setup();
    const d = await store.sync(f, "text");
    expect(d.text).toBe("abc");
    expect(d.bom).toBe(true);
  });
});

describe("outside edits", () => {
  test("changed mtime and size: full-text change with version+1", async () => {
    const f = file("one");
    age(f, 100);
    const { store, calls } = setup();
    await store.sync(f, "text");
    edit(f, "two words", 50);
    const d = await store.sync(f, "text");
    expect(d).toMatchObject({ text: "two words", version: 2 });
    expect(calls).toEqual([`open ${short(f)} v1`, `change ${short(f)} v2`]);
    edit(f, "three words!", 20);
    expect((await store.sync(f, "text")).version).toBe(3);
  });

  test("same mtime, new size is found", async () => {
    const f = file("aaa");
    age(f, 100);
    const { store } = setup();
    await store.sync(f, "text");
    const before = await runtime.stat(f);
    writeFileSync(f, "aaaa");
    utimesSync(f, (before?.mtimeMs ?? 0) / 1000, (before?.mtimeMs ?? 0) / 1000);
    expect((await store.sync(f, "text")).text).toBe("aaaa");
  });

  test("same size and mtime, both just now: the change is found", async () => {
    const f = file("abc");
    const { store, calls } = setup();
    await store.sync(f, "text");
    const st = await runtime.stat(f);
    writeFileSync(f, "xyz"); // same size
    utimesSync(f, (st?.mtimeMs ?? 0) / 1000, (st?.mtimeMs ?? 0) / 1000); // same mtime, too
    const d = await store.sync(f, "text");
    expect(d).toMatchObject({ text: "xyz", version: 2 });
    expect(calls).toHaveLength(2);
  });

  test("target: a same-size edit that kept an old mtime is still found", async () => {
    const f = file("abc");
    age(f, 100);
    const { store } = setup();
    await store.sync(f, "text");
    const st = await runtime.stat(f);
    writeFileSync(f, "xyz");
    utimesSync(f, (st?.mtimeMs ?? 0) / 1000, (st?.mtimeMs ?? 0) / 1000);
    expect(await store.sync(f, "text")).toMatchObject({ text: "xyz", version: 2 });
  });

  test("the returned doc is a snapshot: later syncs do not change it", async () => {
    const f = file("one");
    age(f, 100);
    const { store } = setup();
    const first = await store.sync(f, "text");
    edit(f, "two words", 50);
    await store.sync(f, "text");
    expect(first).toEqual({ languageId: "text", version: 1, text: "one", bom: false });
  });

  test("an unchanged file is not sent again", async () => {
    const f = file("same");
    const { store, calls } = setup();
    await store.sync(f, "text");
    await store.sync(f, "text");
    await store.sync(f, "text");
    expect(calls).toEqual([`open ${short(f)} v1`]);
  });

  test("a touch (new mtime, same text) sends no didChange", async () => {
    const f = file("same");
    age(f, 100);
    const { store, calls } = setup();
    await store.sync(f, "text");
    age(f, 10);
    expect((await store.sync(f, "text")).version).toBe(1);
    expect(calls).toHaveLength(1);
  });

  test("opening a file, or asking for an open one, checks no other file on disk", async () => {
    const stats: string[] = [];
    const reads: string[] = [];
    const rt: typeof runtime = {
      ...runtime,
      stat: (p) => {
        stats.push(p);
        return runtime.stat(p);
      },
      readFile: (p) => {
        reads.push(p);
        return runtime.readFile(p);
      },
    };
    const { store, calls } = setup({}, rt);
    const fs = Array.from({ length: LOAD.maxDocs }, (_, i) => file(`${i}`));
    for (const f of fs) await store.sync(f, "text");
    expect(stats).toEqual(fs);
    expect(reads).toEqual(fs);
    const [a, b] = fs as [string, string];
    writeFileSync(a, "a changed");
    await store.sync(b, "text");
    expect(stats.slice(LOAD.maxDocs)).toEqual([b]);
    expect(calls.some((c) => c.startsWith("change"))).toBe(false);
    // The text and the stat it was read with stay: the check before a write compares them.
    expect(store.peek(a)).toMatchObject({ text: "0", size: 1 });
  });

  test("a BOM added by an outside edit counts as a change", async () => {
    const f = file("x");
    age(f, 100);
    const { store } = setup();
    await store.sync(f, "text");
    edit(f, "﻿x", 30);
    const d = await store.sync(f, "text");
    expect(d).toMatchObject({ text: "x", bom: true, version: 2 });
  });
});

describe("deleted files", () => {
  test("target deleted: close and a clear error", async () => {
    const f = file("x");
    const { store, calls } = setup();
    await store.sync(f, "text");
    rmSync(f);
    await expect(store.sync(f, "text")).rejects.toThrow(`file not found: ${f}`);
    expect(calls).toEqual([`open ${short(f)} v1`, `close ${short(f)}`]);
    expect(store.has(f)).toBe(false);
  });

  test("target deleted between stat and read: closed, forgotten, clear error", async () => {
    const f = file("x");
    let failRead = false;
    const rt = Object.create(runtime) as typeof runtime;
    rt.readFile = (p: string) =>
      failRead ? Promise.reject(new Error("ENOENT")) : runtime.readFile(p);
    const calls: string[] = [];
    const store = new DocumentStore(
      rt,
      {
        open: (p) => calls.push(`open ${short(p)}`),
        change: (p) => calls.push(`change ${short(p)}`),
        close: (p) => calls.push(`close ${short(p)}`),
      },
      { max: LOAD.maxDocs },
    );
    await store.sync(f, "text");
    failRead = true;
    await expect(store.sync(f, "text")).rejects.toThrow(`file not found: ${f}`);
    expect(store.has(f)).toBe(false);
    expect(calls).toEqual([`open ${short(f)}`, `close ${short(f)}`]);
    // A new file that cannot be read is a clear error too, and nothing is sent.
    await expect(store.sync(file("y"), "text")).rejects.toThrow("file not found");
    expect(store.size).toBe(0);
    expect(calls).toHaveLength(2);
  });

  test("a directory is not a file", async () => {
    const { store } = setup();
    await expect(store.sync(root, "text")).rejects.toThrow("not a file");
  });

  test("a missing file that was never open sends nothing", async () => {
    const { store, calls } = setup();
    await expect(store.sync(join(root, "nope.txt"), "text")).rejects.toThrow("file not found");
    expect(calls).toEqual([]);
  });
});

describe("LRU", () => {
  test("the least recently used document is closed beyond the cap", async () => {
    const { store, calls } = setup({ max: 3 });
    const fs = [file("0"), file("1"), file("2"), file("3")] as string[];
    for (const f of fs.slice(0, 3)) await store.sync(f, "text");
    await store.sync(fs[0] as string, "text"); // touch 0: order is now 1, 2, 0
    await store.sync(fs[3] as string, "text");
    expect(calls).toContain(`close ${short(fs[1] as string)}`);
    expect(store.size).toBe(3);
    expect(store.has(fs[1] as string)).toBe(false);
    expect(store.has(fs[0] as string)).toBe(true);
  });

  test("the 201st file closes one file, and never the target", async () => {
    const { store, calls } = setup();
    const fs = Array.from({ length: 201 }, (_, i) => file(String(i), `many${i}.txt`));
    for (const f of fs) await store.sync(f, "text");
    expect(store.size).toBe(200);
    expect(calls.filter((c) => c.startsWith("close"))).toEqual([`close ${short(fs[0] as string)}`]);
    expect(store.has(fs[200] as string)).toBe(true);
  });
});

describe("atomic sync step", () => {
  test("concurrent syncs of a changed file send one change", async () => {
    const f = file("v1");
    age(f, 100);
    const { store, calls } = setup();
    await store.sync(f, "text");
    edit(f, "v2 longer", 30);
    const docs = await Promise.all([
      store.sync(f, "text"),
      store.sync(f, "text"),
      store.sync(f, "text"),
    ]);
    expect(docs.map((d) => d.version)).toEqual([2, 2, 2]);
    expect(calls.filter((c) => c.startsWith("change"))).toHaveLength(1);
  });

  test("concurrent first syncs send one open", async () => {
    const f = file("v1");
    const { store, calls } = setup();
    await Promise.all([store.sync(f, "text"), store.sync(f, "text")]);
    expect(calls).toEqual([`open ${short(f)} v1`]);
  });

  test("a failed step does not block later steps", async () => {
    const f = file("x");
    const { store } = setup();
    await expect(store.sync(join(root, "gone.txt"), "text")).rejects.toThrow();
    expect((await store.sync(f, "text")).version).toBe(1);
  });

  test("notifications wait for the gate", async () => {
    const f = file("x");
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { store, calls } = setup({ gate: () => gate });
    const p = store.sync(f, "text");
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toEqual([]);
    release();
    await p;
    expect(calls).toHaveLength(1);
  });
});

describe("peek", () => {
  test("shows the synced state without reading the disk again", async () => {
    const f = file("hello");
    age(f, 100);
    const { store, calls } = setup();
    expect(store.peek(f)).toBeUndefined();
    await store.sync(f, "text");
    const snap = store.peek(f);
    expect(snap).toMatchObject({ text: "hello", version: 1, size: 5, bom: false });
    edit(f, "changed!");
    expect(store.peek(f)?.text).toBe("hello");
    expect(calls).toEqual([`open ${short(f)} v1`]);
  });
});

describe("borrow", () => {
  test("a new file opens past the limit, closes on release, and closes no other", async () => {
    const [a, b, c] = [file("a"), file("b"), file("c")];
    const opened: boolean[] = [];
    const calls: string[] = [];
    const store = new DocumentStore(
      runtime,
      {
        open: (p, _d, borrowed) => {
          opened.push(borrowed);
          calls.push(`open ${short(p)}`);
        },
        change: () => {},
        close: (p) => calls.push(`close ${short(p)}`),
      },
      { max: 2 },
    );
    await store.sync(a, "text");
    await store.sync(b, "text");
    const { doc, release } = await store.borrow(c, "text");
    expect(doc.text).toBe("c");
    expect(store.size).toBe(3);
    await release();
    expect(store.paths()).toEqual([a, b]);
    expect(calls).toEqual([
      `open ${short(a)}`,
      `open ${short(b)}`,
      `open ${short(c)}`,
      `close ${short(c)}`,
    ]);
    expect(opened).toEqual([false, false, true]);
  });

  test("an open file stays open; a sync before release keeps a borrowed file", async () => {
    const [a, b] = [file("a"), file("b")];
    const { store } = setup();
    await store.sync(a, "text");
    await (await store.borrow(a, "text")).release();
    expect(store.has(a)).toBe(true);
    const lent = await store.borrow(b, "text");
    await store.sync(b, "text");
    await lent.release();
    expect(store.has(b)).toBe(true);
  });

  test("two borrows of one file share it: the last release closes it", async () => {
    const a = file("a");
    const { store } = setup();
    const [one, two] = await Promise.all([store.borrow(a, "text"), store.borrow(a, "text")]);
    await one.release();
    await one.release();
    expect(store.has(a)).toBe(true);
    await two.release();
    expect(store.has(a)).toBe(false);
  });

  test("a late release after the file was dropped does not close a new loan", async () => {
    const a = file("a");
    const { store } = setup();
    const old = await store.borrow(a, "text");
    rmSync(a);
    await expect(store.borrow(a, "text")).rejects.toThrow("file not found");
    expect(store.has(a)).toBe(false);
    writeFileSync(a, "a2");
    const fresh = await store.borrow(a, "text");
    await old.release();
    expect(store.has(a)).toBe(true);
    await fresh.release();
    expect(store.has(a)).toBe(false);
  });
});

describe("withTexts", () => {
  test("60 files past the limit: open with the given texts, then as before, with new versions", async () => {
    const { store, calls } = setup({ max: 50 });
    const all = Array.from({ length: 60 }, (_, i) => file(`old ${i}`));
    for (const f of all) age(f, 100);
    const known = all.slice(0, 20);
    for (const f of known) await store.sync(f, "text");
    calls.length = 0;
    const texts = (word: string) => all.map((f, i) => [f, `${word} ${i}`] as const);
    const docs = new Map(texts("old").map(([f, text]) => [f, { languageId: "text", text }]));
    const seen = await store.withTexts(docs, async (show) => {
      show(new Map(texts("new")));
      return all.map((f) => store.peek(f)?.text);
    });
    expect(seen).toEqual(texts("new").map(([, t]) => t));
    for (const [i, f] of all.entries()) {
      const own = calls.filter((c) => c.split(" ")[1] === short(f));
      expect(own).toEqual(
        i < 20
          ? [`change ${short(f)} v2`, `change ${short(f)} v3`]
          : [`open ${short(f)} v1`, `change ${short(f)} v2`, `close ${short(f)}`],
      );
    }
    expect(store.paths()).toEqual(known);
    // The next sync sees the text of the disk: nothing to send.
    calls.length = 0;
    expect((await store.sync(known[0] as string, "text")).version).toBe(3);
    expect(calls).toEqual([]);
  });

  test("a failed body leaves the documents as they were", async () => {
    const { store, calls } = setup();
    const f = file("old");
    const run = store.withTexts(new Map([[f, { languageId: "text", text: "old" }]]), async () => {
      throw new Error("no answer");
    });
    await expect(run).rejects.toThrow("no answer");
    expect(calls).toEqual([`open ${short(f)} v1`, `close ${short(f)}`]);
    expect((await store.sync(f, "text")).version).toBe(1);
  });
});
