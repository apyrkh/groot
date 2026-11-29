// Ground truth: all references of a symbol, via the TS compiler API on one whole-repo program.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { REPOS, repoDir } from "../repos.ts";

export interface Loc { file: string; line: number; col: number } // 0-based line/col
export interface SymbolTruth {
  name: string;
  decl: Loc;
  /** A usage in another file (another package when possible), used for the definition query. */
  usage: Loc;
  refs: string[]; // "file:line:col"
  refPackages: number;
}

const walk = (dir: string, out: string[]) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", "dist", ".git", "fixtures"].includes(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
};

function buildProgram(root: string, id: string) {
  const files: string[] = [];
  const paths: Record<string, string[]> = {};
  if (id === "tse") {
    for (const pkg of readdirSync(join(root, "packages"))) {
      const pj = join(root, "packages", pkg, "package.json");
      try {
        const name = JSON.parse(readFileSync(pj, "utf8")).name as string;
        paths[name] = [join(root, "packages", pkg, "src", "index.ts")];
        paths[`${name}/*`] = [join(root, "packages", pkg, "src", "*")];
        walk(join(root, "packages", pkg), files);
      } catch {}
    }
  } else {
    walk(join(root, "src"), files);
  }
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    allowJs: false,
    jsx: ts.JsxEmit.Preserve,
    baseUrl: root,
    paths,
    types: [],
  };
  return ts.createProgram(files, options);
}

const pkgOf = (rel: string) => (rel.startsWith("packages/") ? rel.split("/")[1]! : "(root)");

export function computeTruth(id: string): SymbolTruth[] {
  const root = repoDir(id);
  const program = buildProgram(root, id);
  const checker = program.getTypeChecker();
  const resolve = (s: ts.Symbol | undefined) =>
    s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
  const results: SymbolTruth[] = [];
  for (const spec of REPOS[id]!.symbols) {
    const sf = program.getSourceFile(join(root, spec.file))!;
    let declId: ts.Identifier | undefined;
    const find = (n: ts.Node) => {
      if (declId) return;
      if (
        (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isVariableDeclaration(n)) &&
        n.name && ts.isIdentifier(n.name) && n.name.text === spec.name
      ) declId = n.name;
      else ts.forEachChild(n, find);
    };
    find(sf);
    if (!declId) throw new Error(`decl not found: ${spec.name}`);
    const target = resolve(checker.getSymbolAtLocation(declId))!;
    const targetDecls = new Set(target.declarations);
    const refs: { loc: Loc; key: string }[] = [];
    for (const f of program.getSourceFiles()) {
      if (f.isDeclarationFile || f.fileName.includes("node_modules")) continue;
      if (!f.text.includes(spec.name)) continue;
      const visit = (n: ts.Node) => {
        if (ts.isIdentifier(n) && n.text === spec.name) {
          const s = resolve(checker.getSymbolAtLocation(n));
          if (s?.declarations?.some((d) => targetDecls.has(d))) {
            const p = f.getLineAndCharacterOfPosition(n.getStart(f));
            const rel = relative(root, f.fileName);
            refs.push({ loc: { file: rel, line: p.line, col: p.character }, key: `${rel}:${p.line}:${p.character}` });
          }
        }
        ts.forEachChild(n, visit);
      };
      visit(f);
    }
    const dp = sf.getLineAndCharacterOfPosition(declId.getStart(sf));
    const decl: Loc = { file: spec.file, line: dp.line, col: dp.character };
    // Prefer a usage in another package, else another file; use non-import references.
    const others = refs.filter((r) => r.loc.file !== spec.file);
    const cross = others.filter((r) => pkgOf(r.loc.file) !== pkgOf(spec.file));
    const usage = (cross[cross.length >> 1] ?? others[others.length >> 1] ?? refs[0]!).loc;
    results.push({
      name: spec.name, decl, usage,
      refs: refs.map((r) => r.key).sort(),
      refPackages: new Set(refs.map((r) => pkgOf(r.loc.file))).size,
    });
  }
  return results;
}

if (import.meta.main) {
  const id = process.argv[2]!;
  const t = computeTruth(id);
  const out = join(import.meta.dirname, "..", "results", `groundtruth-${id}.json`);
  writeFileSync(out, `${JSON.stringify({ repo: id, sha: REPOS[id]!.sha, typescript: ts.version, symbols: t }, null, 1)}\n`);
  for (const s of t) console.log(s.name, "refs", s.refs.length, "files", new Set(s.refs.map((r) => r.split(":")[0])).size, "pkgs", s.refPackages, "usage", s.usage.file);
  void dirname; void statSync;
}
