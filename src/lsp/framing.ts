const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8");
const SEP = [13, 10, 13, 10];
const MAX_HEADER = 1024;

/** One buffer per message: header and body are written with a single `write`. */
export function encodeMessage(message: unknown): Uint8Array {
  const body = encoder.encode(JSON.stringify(message));
  const head = encoder.encode(`Content-Length: ${body.length}\r\n\r\n`);
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0);
  out.set(body, head.length);
  return out;
}

/**
 * Content-Length decoder. Keeps a chunk list and works on byte offsets, so a split
 * header, a split UTF-8 character and a 10 MB body cost one copy per message.
 */
export class FrameDecoder {
  /** Bad frames are skipped and reported here, so good messages are never lost. */
  constructor(private readonly onError: (error: Error) => void = () => {}) {}

  private chunks: Uint8Array[] = [];
  private size = 0;
  private bodyLength = -1;
  private headerLength = 0;

  /** Adds a chunk and returns every message that is now complete. */
  push(chunk: Uint8Array): unknown[] {
    if (chunk.length > 0) {
      this.chunks.push(chunk);
      this.size += chunk.length;
    }
    const messages: unknown[] = [];
    for (;;) {
      if (this.bodyLength < 0 && !this.readHeader()) break;
      const total = this.headerLength + this.bodyLength;
      if (this.size < total) break;
      const frame = this.take(total);
      const body = decoder.decode(frame.subarray(this.headerLength));
      this.bodyLength = -1;
      try {
        messages.push(JSON.parse(body));
      } catch {
        this.onError(new Error("LSP message body is not valid JSON"));
      }
    }
    return messages;
  }

  private readHeader(): boolean {
    const head = this.peek(Math.min(this.size, MAX_HEADER));
    const end = indexOfSeparator(head);
    if (end < 0) {
      if (head.length < MAX_HEADER) return false;
      // No header end in sight: drop what we have and look for the next header.
      this.take(this.size);
      this.onError(new Error("LSP header too long"));
      return this.size > 0 && this.readHeader();
    }
    const text = decoder.decode(head.subarray(0, end));
    const m = /^content-length:\s*(\d+)/im.exec(text);
    if (!m?.[1]) {
      this.take(end + 4);
      this.onError(new Error("LSP header without Content-Length"));
      return this.size > 0 && this.readHeader();
    }
    this.bodyLength = Number(m[1]);
    this.headerLength = end + 4;
    return true;
  }

  /** Copies the first `n` bytes without consuming them (small `n` only). */
  private peek(n: number): Uint8Array {
    const first = this.chunks[0];
    if (first && first.length >= n) return first.subarray(0, n);
    const out = new Uint8Array(n);
    let at = 0;
    for (const c of this.chunks) {
      if (at >= n) break;
      const part = c.subarray(0, n - at);
      out.set(part, at);
      at += part.length;
    }
    return out;
  }

  /** Removes and returns the first `n` bytes. */
  private take(n: number): Uint8Array {
    const first = this.chunks[0];
    if (first && first.length >= n) {
      const out = first.subarray(0, n);
      if (first.length === n) this.chunks.shift();
      else this.chunks[0] = first.subarray(n);
      this.size -= n;
      return out;
    }
    const out = new Uint8Array(n);
    let at = 0;
    while (at < n) {
      const c = this.chunks[0] as Uint8Array;
      const need = n - at;
      if (c.length <= need) {
        out.set(c, at);
        at += c.length;
        this.chunks.shift();
      } else {
        out.set(c.subarray(0, need), at);
        this.chunks[0] = c.subarray(need);
        at += need;
      }
    }
    this.size -= n;
    return out;
  }
}

function indexOfSeparator(bytes: Uint8Array): number {
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (
      bytes[i] === SEP[0] &&
      bytes[i + 1] === SEP[1] &&
      bytes[i + 2] === SEP[2] &&
      bytes[i + 3] === SEP[3]
    )
      return i;
  }
  return -1;
}
