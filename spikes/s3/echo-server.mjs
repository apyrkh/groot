// Echo server for S3: reads LSP-framed messages from stdin and replays each body unchanged.
// Env: ECHO_SPLIT=1 writes replies in tiny chunks; ECHO_STDERR=<bytes> writes that much to stderr per message.
let buf = Buffer.alloc(0);
const split = process.env.ECHO_SPLIT === "1";
const errBytes = Number(process.env.ECHO_STDERR ?? 0);
const noise = errBytes ? Buffer.alloc(errBytes, "e") : null;

const queue = [];
let busy = false;
function pump() {
  if (busy) return;
  const frame = queue.shift();
  if (!frame) return;
  busy = true;
  let i = 0;
  const step = () => {
    if (i >= frame.length) { busy = false; return pump(); }
    const n = 1 + (i % 13);
    process.stdout.write(frame.subarray(i, i + n));
    i += n;
    setImmediate(step);
  };
  step();
}
function writeFrame(body) {
  const frame = Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
  if (!split) return process.stdout.write(frame);
  queue.push(frame);
  pump();
}

process.stdin.on("data", (c) => {
  buf = Buffer.concat([buf, c]);
  for (;;) {
    const sep = buf.indexOf("\r\n\r\n");
    if (sep < 0) return;
    const m = /Content-Length: (\d+)/i.exec(buf.subarray(0, sep).toString("ascii"));
    const len = Number(m[1]);
    if (buf.length < sep + 4 + len) return;
    const body = buf.subarray(sep + 4, sep + 4 + len);
    buf = buf.subarray(sep + 4 + len);
    if (noise) process.stderr.write(noise);
    const j = JSON.parse(body.toString("utf8"));
    if (j.method === "exit") process.exit(0);
    if (j.method === "shutdown") {
      writeFrame(Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: j.id, result: null })));
      continue;
    }
    writeFrame(Buffer.from(body));
  }
});
process.stdin.on("end", () => process.exit(0));
