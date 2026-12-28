// What a file exports by the TypeScript 6 parser, and what an outline shows, in one form that
// can be compared: `<line> <name>`, `<line> default <name>`, `<line> <name> as <alias>`,
// `<line> from` for a re-export and `<line> default` for a default without a name.
import * as ts from "typescript-6";
import { REEXPORT_LABEL } from "../../src/tools/format/outline";
import type { OutlineData } from "../../src/tools/outline";

const modifier = (s: ts.Statement, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(s) && ts.getModifiers(s)?.some((m) => m.kind === kind) === true;

/** The names that a top-level statement declares. */
function declared(s: ts.Statement): ts.Node[] {
  const names: ts.Node[] = [];
  const add = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) names.push(name);
    else for (const e of name.elements) if (ts.isBindingElement(e)) add(e.name);
  };
  if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) add(d.name);
  else if (
    ts.isFunctionDeclaration(s) ||
    ts.isClassDeclaration(s) ||
    ts.isInterfaceDeclaration(s) ||
    ts.isTypeAliasDeclaration(s) ||
    ts.isEnumDeclaration(s) ||
    ts.isModuleDeclaration(s) ||
    ts.isImportEqualsDeclaration(s)
  ) {
    if (s.name) names.push(s.name);
  }
  return names;
}

export function parsedExports(file: string, text: string): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const line = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const lines = new Map<string, number[]>();
  // A name that its declaration exports already gets no second mark, and an import none at all.
  for (const s of sf.statements)
    for (const n of modifier(s, ts.SyntaxKind.ExportKeyword) || ts.isImportEqualsDeclaration(s)
      ? []
      : declared(s))
      lines.set(n.getText(sf), [...(lines.get(n.getText(sf)) ?? []), line(n)]);
  const out = new Set<string>();
  const marked = new Set<string>();
  /** A name exported by a list: at its declaration, or at the list when it has none there. */
  const byName = (name: string, at: ts.Node, entry: string) => {
    for (const l of (marked.has(name) ? undefined : lines.get(name)) ?? [line(at)])
      out.add(`${l} ${entry}`);
    marked.add(name);
  };
  for (const s of sf.statements) {
    if (ts.isExportAssignment(s)) {
      if (s.isExportEquals) out.add(`${line(s)} =`);
      else if (ts.isIdentifier(s.expression))
        byName(s.expression.text, s, `default ${s.expression.text}`);
      else out.add(`${line(s)} default`);
    } else if (ts.isNamespaceExportDeclaration(s)) out.add(`${line(s)} as namespace`);
    else if (ts.isExportDeclaration(s)) {
      if (s.moduleSpecifier || !s.exportClause || !ts.isNamedExports(s.exportClause))
        out.add(`${line(s)} from`);
      else
        for (const e of s.exportClause.elements) {
          const name = (e.propertyName ?? e.name).getText(sf);
          const alias = e.name.getText(sf);
          if (alias === "default") byName(name, s, `default ${name}`);
          else byName(name, s, alias === name ? name : `${name} as ${alias}`);
        }
    } else if (modifier(s, ts.SyntaxKind.ExportKeyword)) {
      const isDefault = modifier(s, ts.SyntaxKind.DefaultKeyword);
      if (ts.isImportEqualsDeclaration(s)) out.add(`${line(s)} import`);
      const names = ts.isImportEqualsDeclaration(s) ? [] : declared(s);
      if (isDefault && names.length === 0) out.add(`${line(s)} default`);
      for (const n of names) out.add(`${line(n)} ${isDefault ? "default " : ""}${n.getText(sf)}`);
    }
  }
  return [...out].sort();
}

export function shownExports(data: OutlineData): string[] {
  const out = new Set<string>();
  for (const n of data.nodes) {
    const alias = n.alias ? ` as ${n.alias}` : "";
    if (n.exported)
      out.add(`${n.line} ${n.exported === "default" ? "default " : ""}${n.name}${alias}`);
    if (n.label !== REEXPORT_LABEL) continue;
    const named =
      /^(?:default )?[\p{L}_$][\p{L}\p{N}_$]*(?: as (?:[\p{L}_$][\p{L}\p{N}_$]*|(["']).*\1))?$/u;
    // Only a re-export is shown as a whole list.
    if (/^(?:type )?[*{]/.test(n.name)) out.add(`${n.line} from`);
    else if (n.name.startsWith("=")) out.add(`${n.line} =`);
    else if (n.name.startsWith("import ")) out.add(`${n.line} import`);
    else if (n.name.startsWith("as namespace ")) out.add(`${n.line} as namespace`);
    else out.add(`${n.line} ${named.test(n.name) ? n.name : "default"}`);
  }
  return [...out].sort();
}
