// Fake LSP server for tests. Always started with `bun`. Behaviour comes from the
// FAKE_LSP env var (JSON, see `Scenario`). Speaks real Content-Length framing on stdio.
import { encodeMessage, FrameDecoder } from "../../src/lsp/framing";

export interface Scenario {
  /** Shape of textDocumentSync in the initialize result. Default "number". */
  sync?: "number" | "object";
  /** Progress tokens, times in ms after `initialized`. endMs null = never ends. */
  progress?: { beginMs: number; endMs: number | null }[];
  /** Publish diagnostics this many ms after the first didOpen. */
  diagnosticsMs?: number;
  /**
   * Diagnostics for every line that holds "ERR" (one error per line, message "bad ERR"),
   * sent after each didOpen/didChange. `pull` answers textDocument/diagnostic instead.
   */
  diag?: {
    mode: "push" | "pull";
    delayMs?: number;
    /** Leave `version` out of publishes. */
    noVersion?: boolean;
    /** Also send this many ms later a publish with an older version and old items. */
    staleLateMs?: number;
    /** Add this to the version of every publish (a late publish from before a reopen). */
    versionOffset?: number;
  };
  /** Ask the client for workspace/configuration after `initialized`. */
  configRequest?: { section: string }[];
  /** Exit(1) this many ms after `initialized`. */
  crashAfterInitMs?: number;
  /** Exit(1) when the Nth request (not initialize/shutdown) arrives. */
  crashOnRequest?: number;
  /** Never answer `shutdown`. */
  ignoreShutdown?: boolean;
  /** Ignore `exit` as well (needs SIGKILL). */
  ignoreExit?: boolean;
  stderrLines?: string[];
  /** Written to stderr as is, without a newline. */
  stderrRaw?: string;
  /** Write this many bytes of 100-byte lines to stderr at start. */
  stderrFloodBytes?: number;
  /** Write replies in chunks of this many bytes. */
  chunkBytes?: number;
  /** Delay before initialize result. */
  initDelayMs?: number;
  /** Answer `textDocument/diagnostic` after this many ms. */
  pullDelayMs?: number;
  /** Answer the first this many `textDocument/diagnostic` with ServerCancelled (-32802). */
  pullBusyFirst?: number;
  /** Answer `textDocument/documentSymbol` with this result; the capability is only set with it. */
  documentSymbol?: unknown;
  /** Per file (by the last path segment of the URI): overrides `documentSymbol`. */
  documentSymbolByFile?: Record<string, unknown>;
  /** Answer `textDocument/documentSymbol` with an error (the capability is still set). */
  documentSymbolError?: boolean;
  /** Never answer `textDocument/documentSymbol` (the capability is still set). */
  documentSymbolHang?: boolean;
  /**
   * Answer `textDocument/references` with these places: `file` relative to the root, 0-based
   * `line` and `character` (default 0).
   */
  referencesIn?: { file: string; line: number; character?: number }[];
  /**
   * Answer `workspace/symbol` with these symbols (`{name, kind, uri?, line?, containerName?}`;
   * a missing `uri` means the first open document, a missing `line` means no range); the
   * capability is only set with it.
   */
  workspaceSymbol?: {
    name: string;
    kind: number;
    uri?: string;
    line?: number;
    containerName?: string;
  }[];
  /** Announce typeDefinition and implementation; both answer 7 locations on lines 0-6. */
  kinds?: boolean;
  /**
   * Announce call hierarchy: prepare answers one item at line 0 (named `target`); incoming
   * calls answer one caller per entry: `{name, line, kind?}` in the same document (kind 12).
   */
  callers?: { name: string; line: number; kind?: number }[];
  /** Answer `textDocument/definition` with an error. */
  definitionError?: boolean;
  /** Like tsgo: `shutdown` and `exit` with a `params` member are rejected and logged. */
  strictParams?: boolean;
  /** Notifications sent this many ms after `initialized` (for example a ready signal). */
  notifications?: { method: string; params: unknown; ms: number }[];
  /**
   * Answer `textDocument/rename` with this WorkspaceEdit; `{root}` in strings becomes the root
   * URI. `prepareRename` then answers the range of the word at the position.
   */
  renameEdit?: unknown;
  /**
   * Declare `workspace.fileOperations.willRename` (and `didRename` when `didRename` is true) and
   * answer `workspace/willRenameFiles` with this edit; `{root}` becomes the root URI. `null`
   * answers null.
   */
  willRenameEdit?: unknown;
  didRename?: boolean;
  /**
   * Answer `textDocument/definition` with a location in this URI (line 3, col 5); `{root}`
   * becomes the root URI.
   */
  definitionUri?: string;
  /**
   * Import code actions on a tiny language: `import a, b from m` lines at the top, `@name` uses
   * below. A use with no import is an error on the name. Quick fixes per module that exports it
   * (`Add import from "m"` / `Update import from "m"`), plus decoys; `source.removeUnusedImports.fake`
   * rewrites the import lines. Diagnostics follow `diag`.
   */
  imports?: {
    /** Module → the names it exports, in the order the quick fixes list them. */
    exports: Record<string, string[]>;
    /** Import fixes carry only a command. */
    commandOnly?: boolean;
    /** Import fixes carry no edit, only `data`; `codeAction/resolve` gives the edit. */
    resolve?: boolean;
    /** The import edit also changes `src/other.fake`. */
    otherFile?: boolean;
    /** No remove-unused action and kind. */
    noRemove?: boolean;
    /** Answer `textDocument/codeAction` with an error after this many requests. */
    failAfter?: number;
    /** Wait this long before each `textDocument/codeAction` answer. */
    delayMs?: number;
  };
}

interface Params {
  textDocument: { uri: string; languageId: string; version?: number; text?: string };
  position?: { line: number; character: number };
  rootUri?: string;
  capabilities?: unknown;
  contentChanges?: { text: string }[];
  ms?: number;
  item: { uri: string };
  context?: {
    diagnostics: {
      range: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      };
    }[];
    only?: string[];
  };
  data?: { uri: string; name: string; module: string };
  id: number | string;
}
interface Msg {
  id?: number | string;
  method?: string;
  params?: Params;
  result?: unknown;
}

const scenario: Scenario = JSON.parse(process.env.FAKE_LSP ?? "{}");
const received: string[] = [];
const openDocs = new Map<string, string>();
/** uri -> latest version and text the client sent. */
const docState = new Map<string, { version: number; text: string }>();
let requestCount = 0;
let codeActionCount = 0;
/** URIs of the documentSymbol requests, in order. */
const symbolUris: string[] = [];
let configReply: unknown;
let rootUri = "";
let clientCaps: unknown;
let firstOpen = true;
const cancelled = new Set<number | string>();
const decoder = new FrameDecoder();
/** Request ids whose message had a `params` member. */
const hadParams = new Set<number | string>();
let exitHadParams = false;
let busyLeft = scenario.pullBusyFirst ?? 0;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function send(msg: object): Promise<void> {
  const bytes = encodeMessage({ jsonrpc: "2.0", ...msg });
  const n = scenario.chunkBytes;
  if (!n) {
    process.stdout.write(bytes);
    return;
  }
  for (let i = 0; i < bytes.length; i += n) {
    process.stdout.write(bytes.subarray(i, i + n));
    await sleep(0);
  }
}

if (scenario.stderrFloodBytes) {
  const line = `${"x".repeat(99)}\n`;
  for (let i = 0; i < scenario.stderrFloodBytes; i += 100) process.stderr.write(line);
}
for (const l of scenario.stderrLines ?? []) process.stderr.write(`${l}\n`);
if (scenario.stderrRaw) process.stderr.write(scenario.stderrRaw);

const IMPORT_LINE = /^import (.+) from (\S+)$/;

/** The import lines of a fake document: line, names, module. */
function importsOf(text: string) {
  return text.split("\n").flatMap((l, line) => {
    const m = IMPORT_LINE.exec(l);
    return m ? [{ line, names: (m[1] as string).split(", "), module: m[2] as string }] : [];
  });
}

/** `@name` uses outside import lines whose name no import holds. */
function missingOf(text: string) {
  const have = new Set(importsOf(text).flatMap((i) => i.names));
  return text.split("\n").flatMap((l, line) =>
    IMPORT_LINE.test(l)
      ? []
      : [...l.matchAll(/@(\w+)/g)]
          .filter((m) => !have.has(m[1] as string))
          .map((m) => ({
            range: {
              start: { line, character: (m.index as number) + 1 },
              end: { line, character: (m.index as number) + 1 + (m[1] as string).length },
            },
            severity: 1,
            source: "fake",
            message: `cannot find ${m[1]}`,
          })),
  );
}

function insert(line: number, character: number, newText: string) {
  return { range: { start: { line, character }, end: { line, character } }, newText };
}

/** The edit that imports `name` from `module` into `text`. */
function importEdit(uri: string, text: string, name: string, module: string) {
  const imports = importsOf(text);
  const has = imports.find((i) => i.module === module);
  const lines = text.split("\n");
  const edit = has
    ? insert(has.line, (lines[has.line] as string).indexOf(" from "), `, ${name}`)
    : insert(
        imports.length > 0 ? (imports.at(-1)?.line as number) + 1 : 0,
        0,
        `import ${name} from ${module}\n`,
      );
  const changes: Record<string, unknown[]> = { [uri]: [edit] };
  if (scenario.imports?.otherFile) changes[`${rootUri}/src/other.fake`] = [insert(0, 0, "x")];
  return { changes };
}

function codeActions(uri: string, params: Params): unknown[] {
  const imp = scenario.imports;
  const text = docState.get(uri)?.text ?? "";
  const ctx = params.context ?? { diagnostics: [], only: [] };
  const out: unknown[] = [];
  const wants = (k: string) => (ctx.only ?? []).some((o) => k === o || k.startsWith(`${o}.`));
  if (wants("quickfix")) {
    for (const d of ctx.diagnostics) {
      const line = text.split("\n")[d.range.start.line] ?? "";
      const name = line.slice(d.range.start.character, d.range.end.character);
      for (const [module, names] of Object.entries(imp?.exports ?? {})) {
        if (!names.includes(name)) continue;
        const has = importsOf(text).some((i) => i.module === module);
        const title = `${has ? "Update" : "Add"} import from "${module}"`;
        const edit = importEdit(uri, text, name, module);
        if (imp?.commandOnly)
          out.push({ title, kind: "quickfix", command: { title, command: "fake.apply" } });
        else if (imp?.resolve) out.push({ title, kind: "quickfix", data: { uri, name, module } });
        else out.push({ title, kind: "quickfix", edit });
      }
      out.push({
        title: "Add all missing imports",
        kind: "quickfix",
        edit: { changes: { [uri]: [insert(0, 0, "import all\n")] } },
      });
      out.push({
        title: `Add missing function declaration '${name}'`,
        kind: "quickfix",
        edit: { changes: { [uri]: [insert(0, 0, `function ${name}\n`)] } },
      });
    }
  }
  if (wants("source.removeUnusedImports") && !imp?.noRemove) {
    const used = new Set(
      text
        .split("\n")
        .filter((l) => !IMPORT_LINE.test(l))
        .flatMap((l) => [...l.matchAll(/@(\w+)/g)].map((m) => m[1] as string)),
    );
    const edits = importsOf(text).flatMap((i) => {
      const keep = i.names.filter((n) => used.has(n));
      if (keep.length === i.names.length) return [];
      return [
        {
          range: { start: { line: i.line, character: 0 }, end: { line: i.line + 1, character: 0 } },
          newText: keep.length > 0 ? `import ${keep.join(", ")} from ${i.module}\n` : "",
        },
      ];
    });
    // Like ts-ls: a quick fix comes back too, whatever `only` says.
    out.push({
      title: "Delete everything",
      kind: "quickfix",
      edit: { changes: { [uri]: [insert(0, 0, "junk\n")] } },
    });
    out.push({
      title: "Remove Unused Imports",
      kind: "source.removeUnusedImports.fake",
      edit: { changes: { [uri]: edits } },
    });
  }
  return out;
}

function diagFor(text: string) {
  const missing = scenario.imports ? missingOf(text) : [];
  return [...missing, ...diagForErr(text)];
}

function diagForErr(text: string) {
  return text.split("\n").flatMap((l, line) =>
    l.includes("ERR")
      ? [
          {
            range: { start: { line, character: 0 }, end: { line, character: 3 } },
            severity: 1,
            code: 1000 + line,
            source: "fake",
            message: "bad ERR",
          },
        ]
      : [],
  );
}

function publishFor(uri: string): void {
  const d = scenario.diag;
  const st = docState.get(uri);
  if (d?.mode !== "push" || !st) return;
  const { version, text } = st;
  setTimeout(() => {
    void send({
      method: "textDocument/publishDiagnostics",
      params: {
        uri,
        ...(d.noVersion ? {} : { version: version + (d.versionOffset ?? 0) }),
        diagnostics: docState.get(uri)?.version === version ? diagFor(text) : [],
      },
    });
  }, d.delayMs ?? 0);
  if (d.staleLateMs !== undefined && version > 1) {
    setTimeout(() => {
      void send({
        method: "textDocument/publishDiagnostics",
        params: { uri, version: version - 1, diagnostics: diagFor("ERR\n") },
      });
    }, d.staleLateMs);
  }
}

function location(uri: string, line: number) {
  return { uri, range: { start: { line, character: 0 }, end: { line, character: 3 } } };
}

function callItem(uri: string, name: string, line: number, kind = 12) {
  const range = location(uri, line).range;
  return { name, kind, uri, range, selectionRange: range };
}

async function onRequest(id: number | string, method: string, params: Params): Promise<void> {
  received.push(method);
  if (method === "initialize") {
    rootUri = params.rootUri ?? "";
    clientCaps = params.capabilities;
    if (scenario.initDelayMs) await sleep(scenario.initDelayMs);
    const sync = scenario.sync === "object" ? { openClose: true, change: 2 } : 1;
    await send({
      id,
      result: {
        capabilities: {
          textDocumentSync: sync,
          definitionProvider: true,
          referencesProvider: true,
          hoverProvider: true,
          ...(scenario.callers ? { callHierarchyProvider: true } : {}),
          ...(scenario.kinds ? { typeDefinitionProvider: true, implementationProvider: true } : {}),
          ...(scenario.documentSymbol !== undefined ||
          scenario.documentSymbolByFile ||
          scenario.documentSymbolError ||
          scenario.documentSymbolHang
            ? { documentSymbolProvider: true }
            : {}),
          ...(scenario.workspaceSymbol ? { workspaceSymbolProvider: true } : {}),
          renameProvider: { prepareProvider: true },
          ...(scenario.willRenameEdit !== undefined
            ? {
                workspace: {
                  fileOperations: {
                    willRename: { filters: [{ pattern: { glob: "**/*.fake" } }] },
                    ...(scenario.didRename
                      ? { didRename: { filters: [{ pattern: { glob: "**/*.fake" } }] } }
                      : {}),
                  },
                },
              }
            : {}),
          ...(scenario.diag?.mode === "pull" ? { diagnosticProvider: {} } : {}),
          ...(scenario.imports
            ? {
                codeActionProvider: {
                  codeActionKinds: [
                    "quickfix",
                    ...(scenario.imports.noRemove ? [] : ["source.removeUnusedImports.fake"]),
                  ],
                  resolveProvider: scenario.imports.resolve === true,
                },
              }
            : {}),
        },
      },
    });
    return;
  }
  if (method === "shutdown") {
    if (scenario.strictParams && hadParams.has(id)) {
      process.stderr.write("shutdown had params\n");
      await send({ id, error: { code: -32602, message: "expected no params" } });
      return;
    }
    if (!scenario.ignoreShutdown) await send({ id, result: null });
    return;
  }
  requestCount++;
  if (scenario.crashOnRequest && requestCount === scenario.crashOnRequest) process.exit(1);
  switch (method) {
    case "textDocument/definition":
      if (scenario.definitionError) {
        await send({ id, error: { code: -32603, message: "definition failed" } });
        break;
      }
      if (scenario.definitionUri) {
        const range = { start: { line: 3, character: 4 }, end: { line: 3, character: 8 } };
        const uri = scenario.definitionUri.replaceAll("{root}", rootUri);
        await send({ id, result: [{ uri, range }] });
        break;
      }
      await send({ id, result: [location(params.textDocument.uri, 0)] });
      break;
    case "textDocument/prepareRename": {
      const pos = params.position ?? { line: 0, character: 0 };
      const line = (docState.get(params.textDocument.uri)?.text ?? "").split("\n")[pos.line] ?? "";
      let a = pos.character;
      let b = pos.character;
      while (a > 0 && /\w/.test(line[a - 1] ?? "")) a--;
      while (/\w/.test(line[b] ?? "")) b++;
      await send({
        id,
        result: { start: { line: pos.line, character: a }, end: { line: pos.line, character: b } },
      });
      break;
    }
    case "textDocument/rename":
      await send({
        id,
        result: JSON.parse(
          JSON.stringify(scenario.renameEdit ?? null).replaceAll("{root}", rootUri),
        ),
      });
      break;
    case "textDocument/typeDefinition":
    case "textDocument/implementation":
      await send({
        id,
        result: [6, 2, 0, 5, 1, 4, 3, 2].map((l) => location(params.textDocument.uri, l)),
      });
      break;
    case "textDocument/prepareCallHierarchy":
      await send({ id, result: [callItem(params.textDocument.uri, "target", 0)] });
      break;
    case "callHierarchy/incomingCalls":
      await send({
        id,
        result: (scenario.callers ?? []).map((c) => ({
          from: callItem(params.item.uri, c.name, c.line, c.kind),
          fromRanges: [location(params.item.uri, c.line).range],
        })),
      });
      break;
    case "textDocument/documentSymbol": {
      const uri = params.textDocument.uri;
      symbolUris.push(uri);
      if (scenario.documentSymbolHang) break;
      if (scenario.documentSymbolError) {
        await send({ id, error: { code: -32603, message: "symbols failed" } });
        break;
      }
      const own = scenario.documentSymbolByFile?.[uri.slice(uri.lastIndexOf("/") + 1)];
      await send({ id, result: own ?? scenario.documentSymbol ?? null });
      break;
    }
    case "workspace/symbol":
      await send({
        id,
        result: (scenario.workspaceSymbol ?? []).map((s) => ({
          name: s.name,
          kind: s.kind,
          ...(s.containerName ? { containerName: s.containerName } : {}),
          location: {
            uri: s.uri ?? [...openDocs.keys()][0],
            ...(s.line !== undefined ? { range: location("", s.line).range } : {}),
          },
        })),
      });
      break;
    case "textDocument/references":
      if (scenario.referencesIn) {
        await send({
          id,
          result: scenario.referencesIn.map((r) => {
            const start = { line: r.line, character: r.character ?? 0 };
            const end = { line: r.line, character: (r.character ?? 0) + 3 };
            return { uri: `${rootUri}/${r.file}`, range: { start, end } };
          }),
        });
        break;
      }
      await send({
        id,
        result: [location(params.textDocument.uri, 0), location(params.textDocument.uri, 1)],
      });
      break;
    case "textDocument/diagnostic":
      if (scenario.pullDelayMs) await sleep(scenario.pullDelayMs);
      if (busyLeft > 0) {
        busyLeft--;
        await send({
          id,
          error: { code: -32802, message: "busy", data: { retriggerRequest: true } },
        });
        break;
      }
      await send({
        id,
        result: {
          kind: "full",
          items: diagFor(docState.get(params.textDocument.uri)?.text ?? ""),
        },
      });
      break;
    case "fake/slow": {
      const until = Date.now() + (params.ms ?? 5000);
      while (Date.now() < until && !cancelled.has(id)) await sleep(10);
      if (cancelled.has(id)) await send({ id, error: { code: -32800, message: "cancelled" } });
      else await send({ id, result: "done" });
      break;
    }
    case "workspace/willRenameFiles":
      await send({
        id,
        result: JSON.parse(
          JSON.stringify(scenario.willRenameEdit ?? null).replaceAll("{root}", rootUri),
        ),
      });
      break;
    case "textDocument/codeAction":
      codeActionCount++;
      if (scenario.imports?.delayMs) await sleep(scenario.imports.delayMs);
      if (codeActionCount > (scenario.imports?.failAfter ?? Number.POSITIVE_INFINITY)) {
        await send({ id, error: { code: -32603, message: "fake code action failure" } });
        break;
      }
      await send({ id, result: codeActions(params.textDocument.uri, params) });
      break;
    case "codeAction/resolve": {
      const a = params as unknown as {
        title: string;
        kind: string;
        data: { uri: string; name: string; module: string };
      };
      const text = docState.get(a.data.uri)?.text ?? "";
      await send({
        id,
        result: { ...a, edit: importEdit(a.data.uri, text, a.data.name, a.data.module) },
      });
      break;
    }
    case "fake/crash":
      process.exit(1);
      break;
    case "fake/state":
      await send({
        id,
        result: {
          received,
          openDocs: [...openDocs.keys()],
          docs: Object.fromEntries(docState),
          configReply,
          clientCaps,
          symbolUris,
          pid: process.pid,
        },
      });
      break;
    default:
      await send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

function onNotification(method: string, params: Params): void {
  received.push(method);
  if (method === "initialized") afterInitialized();
  else if (method === "exit") {
    if (scenario.strictParams && exitHadParams) process.stderr.write("exit had params\n");
    if (!scenario.ignoreExit) process.exit(0);
  } else if (method === "$/cancelRequest") cancelled.add(params.id);
  else if (method === "textDocument/didChange") {
    const uri = params.textDocument.uri as string;
    docState.set(uri, {
      version: params.textDocument.version ?? 0,
      text: params.contentChanges?.[0]?.text ?? "",
    });
    publishFor(uri);
  } else if (method === "textDocument/didClose") {
    openDocs.delete(params.textDocument.uri as string);
    docState.delete(params.textDocument.uri as string);
  } else if (method === "textDocument/didOpen") {
    const uri = params.textDocument.uri as string;
    openDocs.set(uri, params.textDocument.languageId);
    docState.set(uri, {
      version: params.textDocument.version ?? 0,
      text: params.textDocument.text ?? "",
    });
    publishFor(uri);
    if (firstOpen && scenario.diagnosticsMs !== undefined) {
      firstOpen = false;
      setTimeout(
        () =>
          void send({
            method: "textDocument/publishDiagnostics",
            params: { uri, diagnostics: [] },
          }),
        scenario.diagnosticsMs,
      );
    }
  }
}

function afterInitialized(): void {
  for (const n of scenario.notifications ?? []) {
    setTimeout(() => void send({ method: n.method, params: n.params }), n.ms);
  }
  (scenario.progress ?? []).forEach((p, i) => {
    const token = `tok${i}`;
    setTimeout(() => {
      void send({ id: `create${i}`, method: "window/workDoneProgress/create", params: { token } });
      void send({
        method: "$/progress",
        params: { token, value: { kind: "begin", title: `t${i}` } },
      });
    }, p.beginMs);
    if (p.endMs !== null) {
      setTimeout(
        () => void send({ method: "$/progress", params: { token, value: { kind: "end" } } }),
        p.endMs,
      );
    }
  });
  if (scenario.configRequest) {
    void send({
      id: "cfg",
      method: "workspace/configuration",
      params: { items: scenario.configRequest },
    });
  }
  if (scenario.crashAfterInitMs !== undefined) {
    setTimeout(() => process.exit(1), scenario.crashAfterInitMs);
  }
}

process.stdin.on("data", (chunk: Uint8Array) => {
  for (const msg of decoder.push(chunk) as Msg[]) {
    if (msg.method !== undefined && "params" in msg) {
      if (msg.id !== undefined) hadParams.add(msg.id);
      else if (msg.method === "exit") exitHadParams = true;
    }
    if (msg.method !== undefined) {
      if (msg.id !== undefined) void onRequest(msg.id, msg.method, msg.params as Params);
      else onNotification(msg.method, msg.params as Params);
    } else if (msg.id === "cfg") {
      configReply = msg.result;
    }
  }
});
process.stdin.on("end", () => process.exit(0));
