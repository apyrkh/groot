#!/usr/bin/env node
// S19: a fake language server for the bad-server cases. Minimal LSP over stdio.
// Modes: exit (dies at start), no-init (never answers initialize), no-answer (never answers a
// definition or hover), delay:<ms> (answers them after <ms> with null), ok (answers null at once).
const mode = process.argv[2] ?? "ok";
if (mode === "exit") {
  process.stderr.write("fake-server: cannot start\n");
  process.exit(1);
}
const delay = mode.startsWith("delay:") ? Number(mode.slice(6)) : 0;
let buf = Buffer.alloc(0);
const send = (msg) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }));
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
};
function handle(msg) {
  if (msg.id === undefined) {
    if (msg.method === "exit") process.exit(0);
    return;
  }
  if (msg.method === "initialize") {
    if (mode === "no-init") return;
    send({
      id: msg.id,
      result: { capabilities: { textDocumentSync: 1, definitionProvider: true, hoverProvider: true } },
    });
  } else if (msg.method === "textDocument/definition" || msg.method === "textDocument/hover") {
    if (mode === "no-answer") return;
    setTimeout(() => send({ id: msg.id, result: null }), delay);
  } else if (msg.method === "shutdown") {
    // A server that hangs on requests hangs on shutdown too.
    if (mode !== "no-answer") send({ id: msg.id, result: null });
  } else send({ id: msg.id, error: { code: -32601, message: `Unhandled method ${msg.method}` } });
}
process.stdin.on("data", (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  for (;;) {
    const head = buf.indexOf("\r\n\r\n");
    if (head < 0) return;
    const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, head).toString())?.[1] ?? 0);
    if (buf.length < head + 4 + len) return;
    const body = buf.subarray(head + 4, head + 4 + len).toString();
    buf = buf.subarray(head + 4 + len);
    handle(JSON.parse(body));
  }
});
process.stdin.on("end", () => process.exit(0));
