import { describe, expect, test } from "bun:test";
import { encodeMessage, FrameDecoder } from "../../src/lsp/framing";

const msg = (n: number) => ({
  jsonrpc: "2.0",
  id: n,
  method: "x",
  params: { s: "é€😀".repeat(n) },
});

function feedSplit(bytes: Uint8Array, sizes: number[]): unknown[] {
  const d = new FrameDecoder();
  const out: unknown[] = [];
  let at = 0;
  for (let i = 0; at < bytes.length; i++) {
    const n = sizes[i % sizes.length] as number;
    out.push(...d.push(bytes.subarray(at, at + n)));
    at += n;
  }
  return out;
}

describe("framing", () => {
  test("encode writes one buffer with a byte-length header", () => {
    const bytes = encodeMessage({ a: "é" });
    const text = new TextDecoder().decode(bytes);
    expect(text).toBe('Content-Length: 10\r\n\r\n{"a":"é"}');
  });

  test("one message in one chunk", () => {
    expect(new FrameDecoder().push(encodeMessage(msg(1)))).toEqual([msg(1)]);
  });

  test("split header, one byte at a time", () => {
    expect(feedSplit(encodeMessage(msg(2)), [1])).toEqual([msg(2)]);
  });

  test("split inside UTF-8 characters", () => {
    const all = encodeMessage(msg(50));
    for (const size of [2, 3, 5, 7]) expect(feedSplit(all, [size])).toEqual([msg(50)]);
  });

  test("many messages in one chunk", () => {
    const parts = [1, 2, 3, 4, 5].map((n) => encodeMessage(msg(n)));
    const joined = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let at = 0;
    for (const p of parts) {
      joined.set(p, at);
      at += p.length;
    }
    expect(new FrameDecoder().push(joined)).toEqual([1, 2, 3, 4, 5].map(msg));
    expect(feedSplit(joined, [13, 1, 200])).toEqual([1, 2, 3, 4, 5].map(msg));
  });

  test("a 10 MB body in 64 KB chunks", () => {
    const big = { jsonrpc: "2.0", id: 1, result: "x".repeat(10 * 1024 * 1024) };
    const t = performance.now();
    const out = feedSplit(encodeMessage(big), [64 * 1024]);
    expect(out).toHaveLength(1);
    expect((out[0] as typeof big).result.length).toBe(big.result.length);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  test("extra headers are ignored; a missing length is reported and skipped", () => {
    const body = '{"a":1}';
    const ok = `Content-Type: application/vscode-jsonrpc\r\nContent-Length: ${body.length}\r\n\r\n${body}`;
    expect(new FrameDecoder().push(new TextEncoder().encode(ok))).toEqual([{ a: 1 }]);
    const errors: string[] = [];
    const d = new FrameDecoder((e) => errors.push(e.message));
    expect(d.push(new TextEncoder().encode(`Foo: 1\r\n\r\n${ok}`))).toEqual([{ a: 1 }]);
    expect(errors).toEqual(["LSP header without Content-Length"]);
    // The decoder keeps working after the bad header.
    expect(d.push(new TextEncoder().encode(ok))).toEqual([{ a: 1 }]);
  });

  test("a body that is not JSON is skipped; messages around it are kept", () => {
    const errors: string[] = [];
    const d = new FrameDecoder((e) => errors.push(e.message));
    const bad = new TextEncoder().encode("Content-Length: 3\r\n\r\n{x}");
    const bytes = new Uint8Array([...encodeMessage({ a: 1 }), ...bad, ...encodeMessage({ b: 2 })]);
    expect(d.push(bytes)).toEqual([{ a: 1 }, { b: 2 }]);
    expect(errors).toEqual(["LSP message body is not valid JSON"]);
  });
});
