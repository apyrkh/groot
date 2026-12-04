import type { Runtime } from "../../runtime";

/** LSP SymbolKind for a tsserver `ScriptElementKind`; the outline labels refine it. */
const KINDS: Record<string, number> = {
  module: 2,
  class: 5,
  "local class": 5,
  method: 6,
  getter: 7,
  setter: 7,
  property: 7,
  accessor: 7,
  constructor: 9,
  enum: 10,
  interface: 11,
  function: 12,
  "local function": 12,
  var: 13,
  let: 13,
  "local var": 13,
  const: 14,
  "enum member": 22,
  "type parameter": 26,
};

interface NavtoItem {
  name: string;
  kind: string;
  file: string;
  start: { line: number };
  containerName?: string;
}

/** Most matches one navto call returns. */
export const NAVTO_MAX_RESULTS = 256;

/**
 * `navto` of tsserver for all loaded projects, as `SymbolInformation[]`. The standard
 * `workspace/symbol` of ts-ls passes the most recently used file, so it searches only that
 * file's projects.
 */
export async function tsserverWorkspaceSymbols(
  runtime: Runtime,
  query: string,
  request: (method: string, params: unknown) => Promise<unknown>,
): Promise<unknown[]> {
  const res = (await request("workspace/executeCommand", {
    command: "typescript.tsserverRequest",
    arguments: ["navto", { searchValue: query, maxResultCount: NAVTO_MAX_RESULTS }],
  })) as { body?: NavtoItem[] } | NavtoItem[] | null;
  const items = Array.isArray(res) ? res : res?.body;
  if (!Array.isArray(items)) throw new Error("navto: unexpected answer");
  return items.map((i) => ({
    name: i.name,
    kind: KINDS[i.kind] ?? 13,
    ...(i.containerName ? { containerName: i.containerName } : {}),
    location: {
      uri: runtime.toFileUri(i.file),
      range: {
        start: { line: i.start.line - 1, character: 0 },
        end: { line: i.start.line - 1, character: 0 },
      },
    },
  }));
}

/**
 * `workspace/symbol` of vtsls, which (like VS Code) adds `()` to the names of functions and
 * methods. The suffix is dropped so the name matches the source and the outline labels.
 */
export async function vtslsWorkspaceSymbols(
  query: string,
  request: (method: string, params: unknown) => Promise<unknown>,
): Promise<unknown[]> {
  const res = await request("workspace/symbol", { query });
  if (!Array.isArray(res)) return [];
  return res.map((s: { name?: unknown }) =>
    typeof s.name === "string" && s.name.endsWith("()") ? { ...s, name: s.name.slice(0, -2) } : s,
  );
}
