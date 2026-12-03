import { describe, expect, test } from "bun:test";
import { parseCapabilities } from "../../src/lsp/caps";

describe("parseCapabilities", () => {
  test("number form of textDocumentSync", () => {
    const c = parseCapabilities({ capabilities: { textDocumentSync: 2 } });
    expect(c.syncKind).toBe(2);
    expect(c.openClose).toBe(true);
  });

  test("object form of textDocumentSync", () => {
    const c = parseCapabilities({
      capabilities: { textDocumentSync: { openClose: true, change: 1 } },
    });
    expect(c.syncKind).toBe(1);
    expect(c.openClose).toBe(true);
    expect(parseCapabilities({ capabilities: { textDocumentSync: { change: 2 } } }).openClose).toBe(
      false,
    );
  });

  test("providers as boolean or options object", () => {
    const c = parseCapabilities({
      capabilities: {
        definitionProvider: true,
        typeDefinitionProvider: true,
        implementationProvider: {},
        referencesProvider: {},
        callHierarchyProvider: true,
        workspaceSymbolProvider: { resolveProvider: false },
        hoverProvider: { workDoneProgress: true },
        renameProvider: { prepareProvider: true },
        diagnosticProvider: { interFileDependencies: true },
      },
    });
    expect(c).toMatchObject({
      definition: true,
      typeDefinition: true,
      implementation: true,
      callHierarchy: true,
      workspaceSymbol: true,
      references: true,
      hover: true,
      rename: true,
      prepareRename: true,
      pullDiagnostics: true,
    });
    expect(parseCapabilities({ capabilities: { renameProvider: true } }).prepareRename).toBe(false);
  });

  test("position encoding defaults to utf-16", () => {
    expect(parseCapabilities({ capabilities: {} }).positionEncoding).toBe("utf-16");
    expect(
      parseCapabilities({ capabilities: { positionEncoding: "utf-8" } }).positionEncoding,
    ).toBe("utf-8");
  });

  test("garbage gives safe defaults", () => {
    const c = parseCapabilities(null);
    expect(c.syncKind).toBe(0);
    expect(c.definition).toBe(false);
    expect(c.typeDefinition).toBe(false);
    expect(c.implementation).toBe(false);
    expect(c.callHierarchy).toBe(false);
    expect(c.workspaceSymbol).toBe(false);
  });
});

describe("parseCapabilities: file operations", () => {
  const filters = { filters: [{ scheme: "file", pattern: { glob: "**/*.ts" } }] };

  test("willRename with filters, no didRename", () => {
    const c = parseCapabilities({
      capabilities: { workspace: { fileOperations: { willRename: filters } } },
    });
    expect(c.willRenameFiles).toBe(true);
    expect(c.didRenameFiles).toBe(false);
  });

  test("both declared", () => {
    const c = parseCapabilities({
      capabilities: { workspace: { fileOperations: { willRename: filters, didRename: filters } } },
    });
    expect(c.didRenameFiles).toBe(true);
  });

  test("missing", () => {
    expect(parseCapabilities({ capabilities: {} }).willRenameFiles).toBe(false);
    expect(parseCapabilities({ capabilities: { workspace: {} } }).willRenameFiles).toBe(false);
  });
});

describe("code action capabilities", () => {
  test("true: supported, no kinds, no resolve", () => {
    const c = parseCapabilities({ capabilities: { codeActionProvider: true } });
    expect(c.codeAction).toBe(true);
    expect(c.codeActionKinds).toEqual([]);
    expect(c.codeActionResolve).toBe(false);
  });

  test("object with kinds and resolve", () => {
    const c = parseCapabilities({
      capabilities: {
        codeActionProvider: {
          codeActionKinds: ["quickfix", "source.removeUnusedImports.ts", 3],
          resolveProvider: true,
        },
      },
    });
    expect(c.codeAction).toBe(true);
    expect(c.codeActionKinds).toEqual(["quickfix", "source.removeUnusedImports.ts"]);
    expect(c.codeActionResolve).toBe(true);
  });

  test("missing", () => {
    const c = parseCapabilities({ capabilities: {} });
    expect(c.codeAction).toBe(false);
    expect(c.codeActionKinds).toEqual([]);
  });
});
