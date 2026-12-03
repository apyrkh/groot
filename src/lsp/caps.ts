export type SyncKind = 0 | 1 | 2; // none, full, incremental
export type PositionEncoding = "utf-16" | "utf-8" | "utf-32";

/** Server capabilities as plain values. Never assert one exact shape. */
export interface ServerCaps {
  syncKind: SyncKind;
  openClose: boolean;
  positionEncoding: PositionEncoding;
  definition: boolean;
  typeDefinition: boolean;
  implementation: boolean;
  callHierarchy: boolean;
  references: boolean;
  hover: boolean;
  documentSymbol: boolean;
  workspaceSymbol: boolean;
  rename: boolean;
  prepareRename: boolean;
  pullDiagnostics: boolean;
  /** `workspace/willRenameFiles`: import edits for a file move. */
  willRenameFiles: boolean;
  /** The server wants `workspace/didRenameFiles` after a move. */
  didRenameFiles: boolean;
  /** `textDocument/codeAction`. */
  codeAction: boolean;
  /** Code action kinds the server listed (empty when it listed none). */
  codeActionKinds: readonly string[];
  /** `codeAction/resolve`: an action without an edit can get one. */
  codeActionResolve: boolean;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null;
/** LSP allows `boolean | Options` for most providers. */
const flag = (v: unknown): boolean => v === true || isObj(v);

function syncKind(v: unknown): SyncKind {
  const n = typeof v === "number" ? v : isObj(v) && typeof v.change === "number" ? v.change : 0;
  return n === 1 || n === 2 ? n : 0;
}

export function parseCapabilities(initializeResult: unknown): ServerCaps {
  const caps: Obj =
    isObj(initializeResult) && isObj(initializeResult.capabilities)
      ? initializeResult.capabilities
      : {};
  const sync = caps.textDocumentSync;
  const enc = caps.positionEncoding;
  const rename = caps.renameProvider;
  const fileOps =
    isObj(caps.workspace) && isObj(caps.workspace.fileOperations)
      ? caps.workspace.fileOperations
      : {};
  return {
    syncKind: syncKind(sync),
    // A bare number means open/close is supported (the pre-3.0 meaning).
    openClose: typeof sync === "number" ? true : isObj(sync) && sync.openClose === true,
    positionEncoding: enc === "utf-8" || enc === "utf-32" ? enc : "utf-16",
    definition: flag(caps.definitionProvider),
    typeDefinition: flag(caps.typeDefinitionProvider),
    implementation: flag(caps.implementationProvider),
    callHierarchy: flag(caps.callHierarchyProvider),
    references: flag(caps.referencesProvider),
    hover: flag(caps.hoverProvider),
    documentSymbol: flag(caps.documentSymbolProvider),
    workspaceSymbol: flag(caps.workspaceSymbolProvider),
    rename: flag(rename),
    prepareRename: isObj(rename) && rename.prepareProvider === true,
    pullDiagnostics: flag(caps.diagnosticProvider),
    // Registration options with file filters; groot does not match them (the provider claims the file).
    willRenameFiles: isObj(fileOps.willRename),
    didRenameFiles: isObj(fileOps.didRename),
    codeAction: flag(caps.codeActionProvider),
    codeActionKinds:
      isObj(caps.codeActionProvider) && Array.isArray(caps.codeActionProvider.codeActionKinds)
        ? caps.codeActionProvider.codeActionKinds.filter((k): k is string => typeof k === "string")
        : [],
    codeActionResolve:
      isObj(caps.codeActionProvider) && caps.codeActionProvider.resolveProvider === true,
  };
}
