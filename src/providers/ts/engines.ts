import type { Engine, EngineContext, EngineSetup } from "../types";
import { pickTypeScript } from "./typescript";

export type TsEngineId = "ts-ls" | "vtsls";

interface Binary {
  command: string;
  /** Arguments before `--stdio` (the script, when started through the runtime). */
  prefix: string[];
}

interface EngineDef {
  id: TsEngineId;
  bin: string;
  install: string;
  /** Bundled package that provides the binary; vtsls has none. */
  bundledPackage?: string;
}

/** Binary order: override, project `.bin`, PATH, bundled. */
async function findBinary(
  def: EngineDef,
  ctx: EngineContext,
  override: string | undefined,
): Promise<Binary> {
  const { runtime, root } = ctx;
  const checked: string[] = [];
  if (override) {
    if (await runtime.exists(override)) return { command: override, prefix: [] };
    throw new Error(`GROOT_TS_SERVER_PATH does not exist: ${override}`);
  }
  checked.push("GROOT_TS_SERVER_PATH (unset)");
  const local = `${root}/node_modules/.bin/${def.bin}`;
  checked.push(`${root}/node_modules/.bin`);
  if (await runtime.exists(local)) return { command: local, prefix: [] };
  checked.push("PATH");
  const onPath = await runtime.which(def.bin);
  if (onPath) return { command: onPath, prefix: [] };
  if (def.bundledPackage) {
    checked.push("bundled");
    const dir = runtime.resolvePackageDir(def.bundledPackage);
    if (dir) {
      const script = await bundledScript(ctx, dir, def.bin);
      if (script) return { command: runtime.execPath, prefix: [script] };
    }
  }
  throw new Error(
    `${def.bin} not found (checked ${checked.join(", ")}). Install it: ${def.install}`,
  );
}

async function bundledScript(
  ctx: EngineContext,
  dir: string,
  bin: string,
): Promise<string | undefined> {
  try {
    const pkg = JSON.parse(await ctx.runtime.readFile(`${dir}/package.json`)) as {
      bin?: string | Record<string, string>;
    };
    const rel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[bin];
    return rel ? `${dir}/${rel.replace(/^\.\//, "")}` : undefined;
  } catch {
    return undefined;
  }
}

/** Reads `a.b.c` from a nested settings object. */
function getSection(settings: Record<string, unknown>, section: string | undefined): unknown {
  if (section === undefined) return settings;
  let cur: unknown = settings;
  for (const part of section.split(".")) {
    if (typeof cur !== "object" || cur === null || !(part in cur)) return null;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function tsLs(override: string | undefined): Engine {
  const def: EngineDef = {
    id: "ts-ls",
    bin: "typescript-language-server",
    install: "npm i -D typescript-language-server",
    bundledPackage: "typescript-language-server",
  };
  return {
    id: def.id,
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findBinary(def, ctx, override);
      const ts = await pickTypeScript(ctx);
      return {
        command: bin.command,
        args: [...bin.prefix, "--stdio"],
        initializationOptions: { hostInfo: "groot-mcp", tsserver: { path: ts.tsserverPath } },
        configuration: () => null,
        onNotification(method, params) {
          if (method !== "$/typescriptVersion") return;
          const p = (params ?? {}) as { version?: string; source?: string };
          ctx.logger.info(`ts-ls reports typescript ${p.version ?? "?"} (${p.source ?? "?"})`);
        },
      };
    },
  };
}

function vtsls(override: string | undefined): Engine {
  const def: EngineDef = {
    id: "vtsls",
    bin: "vtsls",
    install: "npm i -D @vtsls/language-server",
  };
  return {
    id: def.id,
    async prepare(ctx): Promise<EngineSetup> {
      const bin = await findBinary(def, ctx, override);
      const ts = await pickTypeScript(ctx);
      const tsdk = ts.tsserverPath.replace(/\/tsserver\.js$/, "");
      const settings = {
        vtsls: { autoUseWorkspaceTsdk: false, typescript: { globalTsdk: tsdk } },
        typescript: { tsdk },
        javascript: {},
      };
      return {
        command: bin.command,
        args: [...bin.prefix, "--stdio"],
        configuration: (section) => getSection(settings, section),
      };
    },
  };
}

export function createEngine(id: TsEngineId, serverPath: string | undefined): Engine {
  return id === "vtsls" ? vtsls(serverPath) : tsLs(serverPath);
}
