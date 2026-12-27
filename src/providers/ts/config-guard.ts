import type { EngineContext, StartCheckInput } from "../types";
import { languageIdOf } from "./language";

/** A project config of TypeScript (`tsconfig.json`, `tsconfig.build.json`, `jsconfig.json`). */
const CONFIG_URI = /(?:^|\/)[jt]sconfig[^/]*\.json$/i;
/**
 * Config errors of TypeScript 7 for options it removed: `TS5102` (an option), `TS5108` (an
 * option value), `TS5090` (non-relative `paths` without `baseUrl`). TypeScript 6 accepts these
 * with `ignoreDeprecations: "6.0"`, and tsgo may then answer wrong.
 */
const REMOVED = new Set([5102, 5108, 5090]);
/** Wait for the config push after the first pull answer (measured: it came within 50 ms). */
export const CONFIG_WAIT_MS = 500;

interface Publish {
  uri?: string;
  diagnostics?: { code?: unknown; message?: unknown }[];
}

/**
 * Watches tsgo's diagnostics for project configs. A removed option means tsgo cannot serve
 * this root: `notice` returns the reason (the running server then switches to ts-ls), and
 * `checkStart` refuses the start (the fallback starts ts-ls).
 */
export function configGuard(ctx: EngineContext) {
  let reason: string | undefined;
  let pushes = 0;
  let wake: (() => void) | undefined;

  function notice(method: string, params: unknown): string | undefined {
    if (method !== "textDocument/publishDiagnostics") return undefined;
    const p = (params ?? {}) as Publish;
    if (typeof p.uri !== "string" || !CONFIG_URI.test(p.uri)) return undefined;
    pushes++;
    const bad = (p.diagnostics ?? []).find((d) => REMOVED.has(Number(d.code)));
    if (bad) {
      const name = p.uri.slice(p.uri.lastIndexOf("/") + 1);
      const message = String(bad.message ?? "").split("\n")[0];
      reason ??= `${name}: TS${Number(bad.code)} ${message}`;
    }
    wake?.();
    return bad ? reason : undefined;
  }

  /** Loads the project of the start file, then waits briefly for its config push. */
  async function checkStart(io: StartCheckInput): Promise<string | undefined> {
    const file = io.startFile;
    const languageId = file ? languageIdOf(file) : undefined;
    if (!file || !languageId) return reason;
    const text = await ctx.runtime.readFile(file).catch(() => undefined);
    if (text === undefined) return reason;
    const uri = ctx.runtime.toFileUri(file);
    if (io.signal.aborted) return reason;
    io.notify("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text } });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      io.notify("textDocument/didClose", { textDocument: { uri } });
    };
    // The start went on without this check: close now, a later close would hit groot's open.
    io.signal.addEventListener("abort", close, { once: true });
    try {
      await io.request("textDocument/diagnostic", { textDocument: { uri } }).catch(() => {});
      if (pushes === 0 && reason === undefined) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, CONFIG_WAIT_MS);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    } finally {
      wake = undefined;
      io.signal.removeEventListener("abort", close);
      close();
    }
    return reason;
  }

  return { notice, checkStart };
}
