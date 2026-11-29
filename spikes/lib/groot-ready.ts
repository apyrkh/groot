// Wires the shipped groot readiness rule (src/lsp/readiness.ts, read-only import) to a spike client.
import { Readiness, systemClock } from "../../src/lsp/readiness.ts";
import { parseCapabilities } from "../../src/lsp/caps.ts";
import { fileURLToPath } from "node:url";
import type { LspClient } from "./lsp.ts";

export { parseCapabilities };
export const QUIET_MS = 500; // as in the TS provider
export const CAP_MS = 15_000;

export interface Signals {
  create: number[]; // ms of window/workDoneProgress/create requests
  progress: { t: number; token: string; kind: string }[];
  diagnostics: { t: number; uri: string }[]; // for opened URIs only
  logMessages: Record<string, number>; // by LSP message type
  showMessages: Record<string, number>;
  configDiagnostics: string[]; // tsconfig*.json diagnostics (uri tails)
  notable: string[]; // error and warning log or show messages, first 200 chars
}

// Compare by decoded path, as groot does: servers escape "@" and friends their own way.
const pathOf = (uri: string) => {
  try {
    return fileURLToPath(uri);
  } catch {
    return uri;
  }
};

export function wire(c: LspClient) {
  const opened = new Set<string>();
  const readiness = new Readiness(QUIET_MS, systemClock);
  const sig: Signals = { create: [], progress: [], diagnostics: [], logMessages: {}, showMessages: {}, configDiagnostics: [], notable: [] };
  c.onNotification((m, t) => {
    const ms = Math.round(t);
    if (m.method === "window/workDoneProgress/create") sig.create.push(ms);
    else if (m.method === "$/progress") {
      const kind = m.params?.value?.kind;
      sig.progress.push({ t: ms, token: String(m.params.token), kind });
      readiness.onProgress(m.params.token, kind);
    } else if (m.method === "textDocument/publishDiagnostics") {
      const uri: string = m.params.uri;
      if (opened.has(pathOf(uri))) {
        sig.diagnostics.push({ t: ms, uri: uri.split("/").slice(-2).join("/") });
        readiness.onDiagnostics();
      }
      if (/tsconfig[^/]*\.json$/.test(uri)) {
        sig.configDiagnostics.push(uri.split("/").pop()!);
        for (const d of (m.params.diagnostics ?? []).slice(0, 2)) if (sig.notable.length < 8) sig.notable.push(`diag ${uri.split("/").pop()}: ${String(d.message).slice(0, 200)}`);
      }
    } else if (m.method === "window/logMessage") {
      const k = String(m.params?.type);
      sig.logMessages[k] = (sig.logMessages[k] ?? 0) + 1;
      if ((m.params?.type === 1 || m.params?.type === 2) && sig.notable.length < 8) sig.notable.push(`log${k}: ${String(m.params.message).slice(0, 200)}`);
    } else if (m.method === "window/showMessage") {
      const k = String(m.params?.type);
      sig.showMessages[k] = (sig.showMessages[k] ?? 0) + 1;
      if (sig.notable.length < 8) sig.notable.push(`show${k}: ${String(m.params?.message).slice(0, 200)}`);
    }
  });
  return {
    readiness,
    sig,
    open(uri: string, text: string) {
      if (opened.has(pathOf(uri))) return;
      opened.add(pathOf(uri));
      c.didOpen(uri, text);
      readiness.noteOpen();
    },
  };
}
