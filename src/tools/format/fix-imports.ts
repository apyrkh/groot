import { plural } from "./rename";
import { joinLines } from "./shared";

export const MAX_MODULES = 4;
export const MAX_AMBIGUOUS = 20;

export interface FixImportsFile {
  /** Path as shown (relative to the root). */
  path: string;
  /** Names added, in source order, with the module each came from. */
  added: readonly { name: string; module: string }[];
  /** Names whose import was removed, in source order. */
  removed: readonly string[];
  /** Names with several candidate modules (in the server's order); line is 1-based. */
  ambiguous: readonly { name: string; line: number; modules: readonly string[] }[];
  /** Error diagnostics after the call; undefined when not read (dry run). */
  errorsLeft?: number;
  /** One-line notes for this file (not supported, no edit). */
  notes: readonly string[];
}

export interface FixImportsInput {
  files: readonly FixImportsFile[];
  applied: boolean;
  notes?: readonly string[];
}

export function formatFixImports(input: FixImportsInput): string {
  const { applied } = input;
  const changed = input.files.filter((f) => f.added.length > 0 || f.removed.length > 0).length;
  const out = [
    applied
      ? `Fixed imports in ${plural(changed, "file")} (applied)`
      : `Would fix imports in ${plural(changed, "file")} (dry run, nothing written)`,
  ];
  for (const f of input.files) {
    out.push(f.path);
    const before = out.length;
    if (f.added.length > 0) {
      const list = f.added.map((a) => `${a.name} (${a.module})`).join(", ");
      out.push(`  ${applied ? "added" : "would add"}: ${list}`);
    }
    if (f.removed.length > 0) {
      out.push(`  ${applied ? "removed unused" : "would remove unused"}: ${f.removed.join(", ")}`);
    }
    if (f.ambiguous.length > 0) {
      out.push("  several candidates, not added (write the import you want):");
      for (const a of f.ambiguous.slice(0, MAX_AMBIGUOUS)) {
        const shown = a.modules.slice(0, MAX_MODULES).join(", ");
        const left = a.modules.length - MAX_MODULES;
        out.push(`    ${a.name} (line ${a.line}): ${shown}${left > 0 ? `, +${left} more` : ""}`);
      }
      const rest = f.ambiguous.length - MAX_AMBIGUOUS;
      if (rest > 0) out.push(`    +${rest} more ${rest === 1 ? "name" : "names"}`);
    }
    if (f.errorsLeft !== undefined && f.errorsLeft > 0) {
      out.push(`  errors left: ${f.errorsLeft} (lsp_diagnostics lists them)`);
    }
    for (const n of f.notes) out.push(`  ${n}`);
    if (out.length === before) out.push("  no import changes");
  }
  out.push(...(input.notes ?? []));
  return joinLines(out);
}
