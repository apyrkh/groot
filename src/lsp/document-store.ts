import type { Runtime } from "../runtime";

/** What the server currently believes about one document. */
export interface SyncedDoc {
  languageId: string;
  /** LSP version: 1 at open, +1 for every text change. */
  version: number;
  /** Text without a BOM. */
  text: string;
  /** True when the file on disk starts with a BOM. */
  bom: boolean;
}

/** Sends the LSP notifications. Called with the store state already updated. */
export interface DocumentSink {
  /** `borrowed`: opened for a look only (see `DocumentStore.borrow`). */
  open(path: string, doc: SyncedDoc, borrowed: boolean): void;
  change(path: string, doc: SyncedDoc): void;
  close(path: string): void;
}

export interface DocumentStoreOptions {
  /** Most open documents; the least recently used is closed beyond it. */
  max?: number;
  /** A file modified this recently before our read is re-read even if stat looks equal. */
  coarseMs?: number;
  /** Wall-clock ms, to compare with `mtimeMs`. */
  now?: () => number;
  /**
   * Awaited after each disk read and before state changes and notifications, so a
   * server that is restarting is never sent a notification before `initialize`.
   */
  gate?: () => Promise<void>;
}

/** The sync target is missing or is not a regular file. `path` is the synced path. */
export class MissingFileError extends Error {
  constructor(
    readonly path: string,
    readonly reason: "file not found" | "not a file",
  ) {
    super(`${reason}: ${path}`);
    this.name = "MissingFileError";
  }
}

export const MAX_OPEN_DOCS = 50;
export const COARSE_MTIME_MS = 2000;

interface Entry extends SyncedDoc {
  mtimeMs: number;
  size: number;
  readAt: number;
}

interface Stat {
  mtimeMs: number;
  size: number;
}

/**
 * Open documents of one server. The disk is the source of truth: `sync` runs stat
 * checks and sends `didOpen`, full-text `didChange` or `didClose` as needed.
 * Sync steps run one at a time.
 */
export class DocumentStore {
  /** Insertion order is use order: the first key is the least recently used. */
  private readonly docs = new Map<string, Entry>();
  /**
   * Documents opened by `borrow` and not yet released or synced for good, with their open
   * loans. A loan returns only to the record it was taken from, so a release after the file
   * was dropped and borrowed again does not close the new loan.
   */
  private readonly borrowed = new Map<string, { loans: number }>();
  private tail: Promise<unknown> = Promise.resolve();
  private readonly max: number;
  private readonly coarseMs: number;
  private readonly now: () => number;
  private readonly gate: () => Promise<void>;

  constructor(
    private readonly runtime: Runtime,
    private readonly sink: DocumentSink,
    opts: DocumentStoreOptions = {},
  ) {
    this.max = Math.max(1, opts.max ?? MAX_OPEN_DOCS);
    this.coarseMs = opts.coarseMs ?? COARSE_MTIME_MS;
    this.now = opts.now ?? Date.now;
    this.gate = opts.gate ?? (async () => {});
  }

  has(path: string): boolean {
    return this.docs.has(path);
  }

  /** Current LSP version of an open document. */
  version(path: string): number | undefined {
    return this.docs.get(path)?.version;
  }

  /** What the server believes about an open document, with the stat it was read at. No refresh. */
  peek(path: string): (SyncedDoc & { mtimeMs: number; size: number }) | undefined {
    const e = this.docs.get(path);
    return (
      e && {
        languageId: e.languageId,
        version: e.version,
        text: e.text,
        bom: e.bom,
        mtimeMs: e.mtimeMs,
        size: e.size,
      }
    );
  }

  paths(): string[] {
    return [...this.docs.keys()];
  }

  get size(): number {
    return this.docs.size;
  }

  /** Current state of every open document, for re-opening after a restart. */
  entries(): [string, SyncedDoc][] {
    return [...this.docs.entries()];
  }

  /**
   * Brings the target and all open documents in line with the disk. Returns a snapshot of
   * the target: later syncs never change it.
   */
  sync(path: string, languageId: string): Promise<SyncedDoc> {
    const run = this.tail.then(() => {
      // A sync keeps the document open: a pending `release` no longer closes it.
      this.borrowed.delete(path);
      return this.doSync(path, languageId, false);
    });
    this.tail = run.catch(() => {});
    return run;
  }

  /**
   * `sync` for a look at a file (its symbols, say). A file that was not open is opened past the
   * open-file limit, so no open document is closed for it, and `release` closes it again; the
   * sink is told it is borrowed. An open file is synced as usual and `release` does nothing.
   * Concurrent borrows of the same file share it: the last `release` closes it.
   * Borrow one file at a time: each one is a document over the limit until it is released.
   */
  borrow(path: string, languageId: string): Promise<{ doc: SyncedDoc; release(): Promise<void> }> {
    const run = this.tail.then(async () => {
      const known = this.borrowed.get(path);
      const lend = known !== undefined || !this.docs.has(path);
      const doc = await this.doSync(path, languageId, lend);
      if (!lend) return { doc, release: async () => {} };
      // doSync may have dropped and re-opened the file: take the loan from the current record.
      let rec = this.borrowed.get(path);
      if (!rec) {
        rec = { loans: 0 };
        this.borrowed.set(path, rec);
      }
      rec.loans++;
      const loan = rec;
      let returned = false;
      const release = () => {
        if (returned) return Promise.resolve();
        returned = true;
        return this.giveBack(path, loan);
      };
      return { doc, release };
    });
    this.tail = run.catch(() => {});
    return run;
  }

  /**
   * Runs `body` with all of `docs` open at the given text, whatever is on disk, also past the
   * open-file limit; `body` may then give the server other texts for them. Afterwards every
   * document is as it was: closed again, or back at its text (with a newer version). No sync
   * runs meanwhile, so `body` must not ask for one.
   */
  withTexts<T>(
    docs: ReadonlyMap<string, { languageId: string; text: string }>,
    body: (show: (texts: ReadonlyMap<string, string>) => void) => Promise<T>,
  ): Promise<T> {
    const run = this.tail.then(async () => {
      await this.gate();
      const before = new Map<string, string>();
      const lent: string[] = [];
      const set = (path: string, text: string) => {
        const e = this.docs.get(path);
        if (!e || e.text === text) return;
        e.text = text;
        e.version++;
        this.sink.change(path, e);
      };
      try {
        for (const [path, { languageId, text }] of docs) {
          const open = this.docs.get(path);
          if (open) {
            before.set(path, open.text);
            set(path, text);
            continue;
          }
          const e = { languageId, version: 1, text, bom: false, mtimeMs: 0, size: 0, readAt: 0 };
          this.docs.set(path, e);
          lent.push(path);
          this.sink.open(path, e, true);
        }
        return await body((texts) => {
          for (const [path, text] of texts) set(path, text);
        });
      } finally {
        for (const [path, text] of before) set(path, text);
        for (const path of lent) this.drop(path);
      }
    });
    this.tail = run.catch(() => {});
    return run;
  }

  private giveBack(path: string, loan: { loans: number }): Promise<void> {
    const run = this.tail.then(async () => {
      if (this.borrowed.get(path) !== loan) return;
      if (loan.loans > 1) {
        loan.loans--;
        return;
      }
      // The loan stays when the gate fails (a dead server): a later sync or eviction ends it.
      await this.gate();
      this.borrowed.delete(path);
      this.drop(path);
    });
    this.tail = run.catch(() => {});
    return run;
  }

  private async doSync(path: string, languageId: string, lend: boolean): Promise<SyncedDoc> {
    const target = await this.runtime.stat(path);
    if (!target?.isFile) {
      await this.gate();
      this.drop(path);
      throw new MissingFileError(path, target ? "not a file" : "file not found");
    }

    const others = [...this.docs.keys()].filter((p) => p !== path);
    const stats = await Promise.all(others.map((p) => this.runtime.stat(p).catch(() => null)));
    for (let i = 0; i < others.length; i++) {
      const p = others[i] as string;
      const st = stats[i];
      if (!st?.isFile) {
        await this.gate();
        this.drop(p);
      } else {
        await this.refreshIfChanged(p, st);
      }
    }

    const known = this.docs.get(path);
    if (known) {
      // The target is always re-read ("when in doubt, re-read"): one read per call also
      // catches a same-size edit that kept its old mtime (`cp -p`, `rsync -t`, `touch -r`).
      await this.refreshIfChanged(path, target, true);
    } else {
      await this.openNew(path, languageId, target, lend);
    }
    const entry = this.docs.get(path);
    // Deleted between stat and read: already closed by the refresh.
    if (!entry) throw new MissingFileError(path, "file not found");
    // Touch: the target becomes the most recently used.
    this.docs.delete(path);
    this.docs.set(path, entry);
    const { languageId: id, version, text, bom } = entry;
    return { languageId: id, version, text, bom };
  }

  private changed(e: Entry, st: Stat): boolean {
    return st.mtimeMs !== e.mtimeMs || st.size !== e.size || e.mtimeMs >= e.readAt - this.coarseMs;
  }

  private async refreshIfChanged(path: string, st: Stat, force = false): Promise<void> {
    const e = this.docs.get(path);
    if (!e || !(force || this.changed(e, st))) return;
    const readAt = this.now();
    let raw: string;
    try {
      raw = await this.runtime.readFile(path);
    } catch {
      // Deleted between stat and read.
      await this.gate();
      this.drop(path);
      return;
    }
    await this.gate();
    const { text, bom } = stripBom(raw);
    e.mtimeMs = st.mtimeMs;
    e.size = st.size;
    e.readAt = readAt;
    if (text === e.text && bom === e.bom) return;
    e.text = text;
    e.bom = bom;
    e.version++;
    this.sink.change(path, e);
  }

  private async openNew(path: string, languageId: string, st: Stat, lend: boolean): Promise<void> {
    const readAt = this.now();
    let raw: string;
    try {
      raw = await this.runtime.readFile(path);
    } catch {
      throw new MissingFileError(path, "file not found");
    }
    await this.gate();
    // A concurrent restart or earlier step cannot have added it: sync steps are serial.
    while (!lend && this.docs.size >= this.max) {
      const oldest = this.docs.keys().next().value as string;
      this.drop(oldest);
    }
    const { text, bom } = stripBom(raw);
    const e: Entry = {
      languageId,
      version: 1,
      text,
      bom,
      mtimeMs: st.mtimeMs,
      size: st.size,
      readAt,
    };
    this.docs.set(path, e);
    this.sink.open(path, e, lend);
  }

  private drop(path: string): void {
    this.borrowed.delete(path);
    if (!this.docs.delete(path)) return;
    this.sink.close(path);
  }
}

function stripBom(raw: string): { text: string; bom: boolean } {
  return raw.charCodeAt(0) === 0xfeff
    ? { text: raw.slice(1), bom: true }
    : { text: raw, bom: false };
}
