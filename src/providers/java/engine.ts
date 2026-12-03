import type { BesideRule } from "../../core/ignored";
import { basename, dirname, isInside, relative } from "../../core/paths";
import { getSection } from "../config-files";
import { diskChangeNotifier } from "../disk-changes";
import type { Engine, EngineContext, EngineSetup, FileMoveInput } from "../types";

/** The provider's ignored dirs; the disk scan skips them too. */
export const JAVA_IGNORED_DIRS = [".git", ".gradle", "node_modules"];

/**
 * Build output: a `build` folder is a Java package unless a build file or a `src` folder sits
 * beside it (a Gradle subproject set up from the root has `src` and no build file).
 */
export const JAVA_OUTPUT_DIRS: BesideRule = {
  dirs: ["target", "build", "bin", "out"],
  files: ["pom.xml", "build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"],
  besideDirs: ["src"],
};

/** Files jdtls must hear about: sources and build files (a change re-imports the build). */
export const JAVA_SCAN = {
  watched: (name: string) =>
    name.endsWith(".java") ||
    name === "pom.xml" ||
    name.endsWith(".gradle") ||
    name.endsWith(".gradle.kts"),
  skipped: new Set(JAVA_IGNORED_DIRS),
  skippedBeside: JAVA_OUTPUT_DIRS,
  // The dependents walk limit. Measured (p50): mockito 4 ms, log4j 13 ms, a synthetic tree of
  // 36 000 .java and 12 000 other files 98 ms; so a call right after another reuses the scan.
  maxFiles: 50_000,
  minIntervalMs: 2000,
};

/** jdtls keeps `.project`, `.classpath` and `.settings/` in `-data`, not in the repo. */
const NO_METADATA = "--jvm-arg=-Djava.import.generatesMetadataFilesAtProjectRoot=false";

const SETTINGS = {
  java: {
    // A build file change re-imports with no prompt.
    configuration: { updateBuildConfiguration: "automatic" },
    // The Gradle daemon jdtls starts outlives groot: a short idle timeout (default 3 h) ends it.
    import: { gradle: { arguments: ["-Dorg.gradle.daemon.idletimeout=60000"] } },
  },
};

const JDT_CONTENTS = "jdt://contents/";

/** 64-bit FNV-1a of a string, as 16 hex digits. */
export function fnv1a64(text: string): string {
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= BigInt(byte);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/**
 * The `-data` folder of a root: in the user cache, one per root, the same on every start (a
 * kept folder cuts a restart from about 13 s to 2-3 s).
 */
export function dataDir(
  root: string,
  env: { get(name: string): string | undefined; platform: string },
): string {
  const home = env.get("HOME") ?? "";
  const xdg = env.get("XDG_CACHE_HOME");
  const cache = xdg ? xdg : env.platform === "darwin" ? `${home}/Library/Caches` : `${home}/.cache`;
  return `${cache}/groot-mcp/jdtls/${basename(root)}-${fnv1a64(root)}`;
}

/** The short label of a `jdt://contents/<label>?...` URI, or undefined for another URI. */
export function jdtLabel(uri: string): string | undefined {
  if (!uri.startsWith(JDT_CONTENTS)) return undefined;
  const q = uri.indexOf("?");
  const label = uri.slice(JDT_CONTENTS.length, q < 0 ? undefined : q);
  try {
    return decodeURIComponent(label);
  } catch {
    return label;
  }
}

const HOVER_LINK = /\[([^\]]*)\]\(((?:file|jdt):[^)\s]*)\)/g;

/**
 * jdtls hovers link the source (`Source: *[app](file:///abs/...#8)*`). A `file:` target inside
 * the root becomes root-relative; any other target (outside the root, `jdt:` jar paths) is
 * dropped and only the label stays, so no absolute path reaches the answer.
 */
export function relativeHoverLinks(
  text: string,
  root: string,
  fromFileUri: (uri: string) => string,
): string {
  return text.replace(HOVER_LINK, (_all, label: string, target: string) => {
    if (!target.startsWith("file:")) return label;
    const hash = target.indexOf("#");
    const fragment = hash < 0 ? "" : target.slice(hash);
    let path: string;
    try {
      path = fromFileUri(hash < 0 ? target : target.slice(0, hash));
    } catch {
      return label;
    }
    if (path === root || !isInside(path, root)) return label;
    return `[${label}](${relative(root, path)}${fragment})`;
  });
}

export interface JdtlsOptions {
  /** GROOT_JDTLS_PATH: the jdtls launcher. */
  serverPath?: string | undefined;
  /** GROOT_JAVA_HOME: the JDK that runs jdtls. */
  javaHome?: string | undefined;
}

async function findLauncher(
  ctx: EngineContext,
  override: string | undefined,
): Promise<{ bin: string; source: "override" | "PATH" }> {
  if (override) {
    if (!(await ctx.runtime.exists(override))) {
      throw new Error(`GROOT_JDTLS_PATH does not exist: ${override}`);
    }
    return { bin: override, source: "override" };
  }
  const onPath = await ctx.runtime.which("jdtls");
  if (onPath) return { bin: onPath, source: "PATH" };
  throw new Error(
    "no Java language server found (checked GROOT_JDTLS_PATH, PATH). Install jdtls: brew install jdtls, or a release from download.eclipse.org/jdtls; it needs a JDK 25+ (21+ for older jdtls releases) and python3",
  );
}

/**
 * Eclipse JDT Language Server through its launcher (a Python script that checks Java 21+). It
 * imports the Maven or Gradle build before it answers anything, and says when it is done with
 * `language/status` `ServiceReady`. It has no file watcher of its own: groot sends the disk
 * changes before each call.
 */
/**
 * jdtls computes the `package` edit of a move only for a target folder it knows: for a missing
 * one it answers with no edit (spike S8). A real `lsp_move_file` creates the folder and
 * announces it before it asks, so only a dry run into a new folder gets here.
 */
export async function jdtlsMoveCheck(input: FileMoveInput): Promise<string | undefined> {
  if ((await input.pathKind(dirname(input.to))) === "dir") return undefined;
  return "jdtls computes the package edit only for an existing target folder, and this folder does not exist yet. Run without dryRun: lsp_move_file creates the folder first";
}

export function jdtls(opts: JdtlsOptions): Engine {
  return {
    id: "jdtls",
    name: "jdtls",
    async prepare(ctx): Promise<EngineSetup> {
      const { runtime } = ctx;
      const found = await findLauncher(ctx, opts.serverPath);
      const javaHome = opts.javaHome;
      if (javaHome && !(await runtime.exists(`${javaHome}/bin/java`))) {
        throw new Error(`GROOT_JAVA_HOME has no bin/java: ${javaHome}`);
      }
      const data = dataDir(ctx.root, { get: (n) => runtime.getEnv(n), platform: runtime.platform });
      ctx.logger.info(`jdtls ${found.bin} (${found.source}), data ${data}`);
      const scan = diskChangeNotifier(ctx, JAVA_SCAN);
      return {
        statusDetail: found.source,
        command: found.bin,
        args: [NO_METADATA, "-data", data],
        ...(javaHome ? { env: { JAVA_HOME: javaHome } } : {}),
        initializationOptions: {
          settings: SETTINGS,
          extendedClientCapabilities: { classFileContentsSupport: true },
        },
        configuration: (section) => getSection(SETTINGS, section),
        readySignal: {
          method: "language/status",
          test: (params) => (params as { type?: unknown } | null)?.type === "ServiceReady",
        },
        // The 30 s readiness cap plus this stay under the 60 s cut of many MCP clients.
        requestMs: 25_000,
        // True from the scan means it hit the cap: report the cap, for the answer's note.
        beforeCall: async (input) => ((await scan(input)) ? JAVA_SCAN.maxFiles : undefined),
        fileRenames: true,
        checkFileMove: jdtlsMoveCheck,
        cleanHover: (text) => relativeHoverLinks(text, ctx.root, (uri) => runtime.fromFileUri(uri)),
        async externalSource(uri, request) {
          const label = jdtLabel(uri);
          if (label === undefined) return undefined;
          const text = await request("java/classFileContents", { uri });
          return typeof text === "string" && text !== "" ? { label, text } : undefined;
        },
      };
    },
  };
}
