// Two spawn backends behind one interface: Bun.spawn and node:child_process.
import { spawn as nodeSpawn } from "node:child_process";

export interface Child {
  pid: number;
  write(data: Uint8Array): Promise<void>;
  kill(sig?: string): void;
  exited: Promise<number | null>;
  stderrBytes(): number;
}
export type Backend = "bun-spawn" | "node-cp";

export function spawnChild(
  backend: Backend,
  cmd: string[],
  cwd: string,
  env: Record<string, string>,
  onStdout: (c: Uint8Array) => void,
): Child {
  let errBytes = 0;
  if (backend === "bun-spawn") {
    const B = (globalThis as any).Bun;
    const p = B.spawn(cmd, { cwd, env: { ...process.env, ...env }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    (async () => { for await (const c of p.stdout as AsyncIterable<Uint8Array>) onStdout(c); })();
    (async () => { for await (const c of p.stderr as AsyncIterable<Uint8Array>) errBytes += c.length; })();
    return {
      pid: p.pid,
      write: async (d) => { p.stdin.write(d); await p.stdin.flush(); },
      kill: (s) => p.kill(s ?? "SIGTERM"),
      exited: p.exited.then((c: number) => c),
      stderrBytes: () => errBytes,
    };
  }
  const p = nodeSpawn(cmd[0]!, cmd.slice(1), { cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  p.stdout!.on("data", (c: Buffer) => onStdout(c));
  p.stderr!.on("data", (c: Buffer) => { errBytes += c.length; });
  p.stdin!.on("error", () => {});
  return {
    pid: p.pid!,
    write: (d) => new Promise((res) => { if (p.stdin!.write(d)) res(); else p.stdin!.once("drain", () => res()); }),
    kill: (s) => { p.kill((s ?? "SIGTERM") as NodeJS.Signals); },
    exited: new Promise((res) => p.on("exit", (code) => res(code))),
    stderrBytes: () => errBytes,
  };
}

/** Content-Length framing reader. Chunk-list based, so a 10 MB message is not copied per chunk. */
export class FrameReader {
  private chunks: Uint8Array[] = [];
  private size = 0;
  frames: Buffer[] = [];
  push(c: Uint8Array) {
    this.chunks.push(c);
    this.size += c.length;
    for (;;) {
      const head = Buffer.concat(this.chunks.length > 1 ? this.merge(Math.min(this.size, 64)) : this.chunks);
      const sep = head.indexOf("\r\n\r\n");
      if (sep < 0) return;
      const m = /Content-Length: (\d+)/i.exec(head.subarray(0, sep).toString("ascii"));
      if (!m) throw new Error("bad header");
      const total = sep + 4 + Number(m[1]);
      if (this.size < total) return;
      const all = Buffer.concat(this.chunks);
      this.frames.push(all.subarray(sep + 4, total));
      const rest = all.subarray(total);
      this.chunks = rest.length ? [rest] : [];
      this.size = rest.length;
      if (!this.size) return;
    }
  }
  private merge(n: number): Uint8Array[] {
    const out: Uint8Array[] = [];
    let got = 0;
    for (const c of this.chunks) {
      if (got >= n) break;
      out.push(c);
      got += c.length;
    }
    return out;
  }
}

export const frame = (body: Uint8Array) =>
  Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
