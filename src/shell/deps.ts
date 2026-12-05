import pkg from "../../package.json" with { type: "json" };
import type { ToolCore } from "../core/tool-core";
import type { LanguageProvider, StructureProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { grepFiles } from "./grep";
import type { ShellDeps } from "./shell";

/** The provider whose files get symbols in `groot grep`. */
const STRUCTURE_PROVIDER = "ts";

/**
 * What `runShell` needs from the host, for one working directory (a real path). The same for
 * the `groot` bin and for the MCP server, so both run the same command the same way.
 */
export function shellDeps(
  runtime: Runtime,
  core: Pick<ToolCore, "run">,
  providers: readonly LanguageProvider[],
  cwd: string,
  structures?: readonly StructureProvider[],
): ShellDeps {
  // Symbols for search hits come from TypeScript and JavaScript only (D9).
  const structure = providers.find((p) => p.id === STRUCTURE_PROVIDER);
  const parsed = structures ?? [];
  return {
    core,
    cwd,
    version: pkg.version,
    exists: (p) => runtime.exists(p),
    readText: (p) => runtime.readFile(p).catch(() => undefined),
    identifierChars: (p) => providers.find((v) => v.languageIdFor(p))?.identifierChars,
    isFile: async (p) => (await runtime.stat(p))?.isFile === true,
    realpath: (p) => runtime.realpath(p).catch(() => p),
    ...(structure ? { grep: grepFiles(runtime, structure, parsed) } : {}),
  };
}
