// A fake extra server for tests (from spike S19). Started with `bun`, mode in argv[2]:
// ok (definition: `styles.css` line 2, hover: "extra hover"), empty (answers null),
// no-hover (no hoverProvider), exit (dies at start), no-init (never answers initialize),
// no-answer (never answers a definition or hover), delay:<ms> (answers after <ms>).
// FAKE_EXTRA_LOG: a file that gets `pid <pid>` at start and one line per message method.
import { appendFileSync } from "node:fs";
import { encodeMessage, FrameDecoder } from "../../src/lsp/framing";

const mode = process.argv[2] ?? "ok";
if (mode === "exit") {
  process.stderr.write("fake-extra: cannot start\n");
  process.exit(1);
}
const delay = mode.startsWith("delay:") ? Number(mode.slice(6)) : 0;
const log = process.env.FAKE_EXTRA_LOG;
if (log) appendFileSync(log, `pid ${process.pid}\n`);
let rootUri = "";
const send = (msg: Record<string, unknown>) =>
  process.stdout.write(encodeMessage({ jsonrpc: "2.0", ...msg }));
const decoder = new FrameDecoder();

interface Msg {
  id?: number | string;
  method?: string;
  params?: { rootUri?: string };
}

function handle(msg: Msg): void {
  if (log && msg.method) appendFileSync(log, `${msg.method}\n`);
  if (msg.id === undefined) {
    if (msg.method === "exit") process.exit(0);
    return;
  }
  const { id } = msg;
  if (msg.method === "initialize") {
    if (mode === "no-init") return;
    rootUri = msg.params?.rootUri ?? "";
    send({
      id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          definitionProvider: true,
          ...(mode === "no-hover" ? {} : { hoverProvider: true }),
        },
      },
    });
  } else if (msg.method === "textDocument/definition" || msg.method === "textDocument/hover") {
    if (mode === "no-answer") return;
    const range = { start: { line: 1, character: 1 }, end: { line: 1, character: 5 } };
    const result =
      mode === "empty"
        ? null
        : msg.method === "textDocument/hover"
          ? { contents: { kind: "markdown", value: "```css\n.card {}\n```\nextra hover" } }
          : [{ uri: `${rootUri}/styles.css`, range }];
    setTimeout(() => send({ id, result }), delay);
  } else if (msg.method === "shutdown") {
    // A server that hangs on requests hangs on shutdown too.
    if (mode !== "no-answer") send({ id, result: null });
  } else send({ id, error: { code: -32601, message: `Unhandled method ${msg.method}` } });
}

process.stdin.on("data", (chunk: Buffer) => {
  for (const m of decoder.push(chunk)) handle(m as Msg);
});
process.stdin.on("end", () => process.exit(0));
