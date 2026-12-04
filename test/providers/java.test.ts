import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanTree } from "../../src/core/dependents";
import { ProviderRegistry } from "../../src/core/registry";
import { createLogger } from "../../src/logger";
import { createJavaProvider } from "../../src/providers/java";
import {
  dataDir,
  fnv1a64,
  JAVA_SCAN,
  jdtLabel,
  jdtlsMoveCheck,
  relativeHoverLinks,
} from "../../src/providers/java/engine";
import { createPyProvider } from "../../src/providers/py";
import { createTsProvider } from "../../src/providers/ts";
import type { EngineContext, EngineSetup } from "../../src/providers/types";
import { detectRuntime, type Runtime } from "../../src/runtime";

const base = realpathSync(mkdtempSync(join(tmpdir(), "groot-java-")));
afterAll(() => rmSync(base, { recursive: true, force: true }));

function put(path: string, content = ""): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, { mode: 0o755 });
}

const quiet = createLogger({ ...detectRuntime(), writeStderr: () => {} }, "error");

function ctxFor(over: Partial<Runtime> = {}): EngineContext {
  const runtime: Runtime = {
    ...detectRuntime(),
    writeStderr: () => {},
    which: async () => undefined,
    getEnv: (n) => (n === "XDG_CACHE_HOME" ? "/cache" : undefined),
    ...over,
  };
  return { root: "/w/repo", runtime, logger: createLogger(runtime, "error") };
}

async function prepare(
  opts: { serverPath?: string; javaHome?: string },
  over: Partial<Runtime> = {},
): Promise<EngineSetup> {
  const ctx = ctxFor(over);
  const [engine] = await createJavaProvider({ logger: quiet, ...opts }).engines(ctx);
  if (!engine) throw new Error("no engine");
  return engine.prepare(ctx);
}

const p = createJavaProvider({ logger: quiet });

describe("Java provider: files and names", () => {
  test("the tree scan skips target and build only beside a build file", async () => {
    const root = join(base, "scan");
    for (const rel of [
      "pom.xml",
      "target/generated-sources/G.java",
      "build/B.java",
      "src/main/java/a/build/Foo.java",
      "src/main/java/a/target/Bar.java",
    ])
      put(join(root, rel));
    const scan = await scanTree(detectRuntime(), p, root);
    expect([...scan.candidates].sort()).toEqual([
      "src/main/java/a/build/Foo.java",
      "src/main/java/a/target/Bar.java",
    ]);
  });

  test("the tree scan skips build beside a src folder (Gradle subproject, no build file)", async () => {
    const root = join(base, "scan-sub");
    for (const rel of [
      "settings.gradle",
      "core/src/main/java/a/A.java",
      "core/build/generated/G.java",
      "core/src/main/java/a/build/Foo.java",
    ])
      put(join(root, rel));
    const scan = await scanTree(detectRuntime(), p, root);
    expect([...scan.candidates].sort()).toEqual([
      "core/src/main/java/a/A.java",
      "core/src/main/java/a/build/Foo.java",
    ]);
  });

  test("claims .java, one project per root, markers and ignored dirs", () => {
    expect(p.extensions).toEqual([".java"]);
    expect(p.languageIdFor("/w/A.java")).toBe("java");
    expect(p.languageIdFor("/w/A.kt")).toBeUndefined();
    expect(p.projectKey("core/src/main/java/a/A.java", () => true)).toBe("");
    expect(p.rootMarkers).toContain("pom.xml");
    expect(p.rootMarkers).toContain("settings.gradle.kts");
    expect(p.ignoredDirs).toEqual([".git", ".gradle", "node_modules"]);
    expect(p.ignoredBesideBuildFile?.dirs).toEqual(["target", "build", "bin", "out"]);
    expect(p.readiness).toEqual({ quietMs: 500, capMs: 30_000, importCeilingMs: 300_000 });
  });

  test("module-info and package-info are auxiliary", () => {
    expect(p.auxiliaryFile?.("src/module-info.java")).toBe(true);
    expect(p.auxiliaryFile?.("a/b/package-info.java")).toBe(true);
    expect(p.auxiliaryFile?.("a/b/Info.java")).toBe(false);
  });

  test("new names: Java identifiers, not reserved words", () => {
    for (const ok of ["Root", "_x", "$y", "ünï", "var", "record", "a1"]) {
      expect(p.validateNewName?.(ok, "Base")).toBeUndefined();
    }
    expect(p.validateNewName?.("class", "Base")).toBe('"class" is a reserved word');
    expect(p.validateNewName?.("null", "Base")).toBe('"null" is a reserved word');
    expect(p.validateNewName?.("_", "Base")).toBe('"_" is a reserved word');
    expect(p.validateNewName?.("2x", "Base")).toBe('"2x" is not a valid Java identifier');
    expect(p.validateNewName?.("a-b", "Base")).toBe('"a-b" is not a valid Java identifier');
  });

  test("import and package lines", () => {
    const lines = [
      "package a.b;",
      "",
      "import java.util.List;",
      "import static x.Y.z;",
      "class A {}",
    ];
    expect(lines.map((_, i) => p.importLine?.(lines, i))).toEqual([true, false, true, true, false]);
  });

  test("routing with the other providers", () => {
    const registry = new ProviderRegistry({
      runtime: detectRuntime(),
      logger: quiet,
      providers: [createTsProvider({ logger: quiet }), createPyProvider({ logger: quiet }), p],
    });
    expect(registry.providerFor("/w/A.java").id).toBe("java");
    expect(() => registry.providerFor("/w/a.md")).toThrow(
      "no provider for .md (supported: .ts .mts .cts .tsx .js .mjs .cjs .jsx .py .pyi .java)",
    );
  });

  test("the disk scan watches sources and build files", () => {
    for (const f of ["A.java", "pom.xml", "build.gradle", "settings.gradle.kts"]) {
      expect(JAVA_SCAN.watched(f)).toBe(true);
    }
    for (const f of ["A.kt", "pom.xml.bak", "gradle.properties"]) {
      expect(JAVA_SCAN.watched(f)).toBe(false);
    }
    expect(JAVA_SCAN.skipped.has(".gradle")).toBe(true);
    expect(JAVA_SCAN.skippedBeside.dirs).toContain("target");
  });
});

describe("Java engine: discovery and setup", () => {
  test("PATH: the launcher with the metadata flag and the data folder; settings; hooks", async () => {
    const setup = await prepare(
      {},
      { which: async (b) => (b === "jdtls" ? "/bin/jdtls" : undefined) },
    );
    expect(setup.command).toBe("/bin/jdtls");
    expect(setup.args).toEqual([
      "--jvm-arg=-Djava.import.generatesMetadataFilesAtProjectRoot=false",
      "-data",
      `/cache/groot-mcp/jdtls/repo-${fnv1a64("/w/repo")}`,
    ]);
    expect(setup.env).toBeUndefined();
    expect(setup.statusDetail).toBe("PATH");
    expect(setup.requestMs).toBe(25_000);
    expect(setup.fileRenames).toBe(true);
    expect(setup.configuration("java.configuration.updateBuildConfiguration")).toBe("automatic");
    expect(setup.configuration("java.import.gradle.arguments")).toEqual([
      "-Dorg.gradle.daemon.idletimeout=60000",
    ]);
    expect(setup.initializationOptions).toEqual({
      settings: {
        java: {
          configuration: { updateBuildConfiguration: "automatic" },
          import: { gradle: { arguments: ["-Dorg.gradle.daemon.idletimeout=60000"] } },
        },
      },
      extendedClientCapabilities: { classFileContentsSupport: true },
    });
    const signal = setup.readySignal;
    expect(signal?.method).toBe("language/status");
    expect(signal?.test({ type: "Started", message: "Init..." })).toBe(false);
    expect(signal?.test({ type: "ServiceReady", message: "ServiceReady" })).toBe(true);
    expect(setup.beforeCall).toBeDefined();
  });

  test("before a call: the disk scan gives its file cap when the root is too large", async () => {
    const many = Array.from({ length: JAVA_SCAN.maxFiles + 1 }, (_, i) => ({
      name: `F${i}.java`,
      isFile: true,
      isDirectory: false,
    }));
    const input = { notify: () => {}, isOpen: () => false };
    const which = async (b: string) => (b === "jdtls" ? "/bin/jdtls" : undefined);
    const big = await prepare({}, { which, readdir: async () => many });
    expect(await big.beforeCall?.(input)).toBe(JAVA_SCAN.maxFiles);
    const small = await prepare({}, { which, readdir: async () => [] });
    expect(await small.beforeCall?.(input)).toBeUndefined();
  });

  test("override: used when it exists, named when it does not", async () => {
    const bin = join(base, "jdtls-custom");
    put(bin, "#!/bin/sh\n");
    const setup = await prepare({ serverPath: bin }, { which: async () => "/bin/jdtls" });
    expect(setup.command).toBe(bin);
    expect(setup.statusDetail).toBe("override");
    await expect(prepare({ serverPath: "/nope/jdtls" })).rejects.toThrow(
      "GROOT_JDTLS_PATH does not exist: /nope/jdtls",
    );
  });

  test("missing: a one-line install hint", async () => {
    const err = (await prepare({}).catch((e: Error) => e)) as Error;
    expect(err.message).toBe(
      "no Java language server found (checked GROOT_JDTLS_PATH, PATH). Install jdtls: brew install jdtls, or a release from download.eclipse.org/jdtls; it needs a JDK 25+ (21+ for older jdtls releases) and python3",
    );
  });

  test("GROOT_JAVA_HOME: passed as JAVA_HOME; a folder without bin/java is named", async () => {
    const jdk = join(base, "jdk");
    put(join(jdk, "bin/java"));
    const which = async () => "/bin/jdtls";
    expect((await prepare({ javaHome: jdk }, { which })).env).toEqual({ JAVA_HOME: jdk });
    const err = (await prepare({ javaHome: base }, { which }).catch((e: Error) => e)) as Error;
    expect(err.message).toBe(`GROOT_JAVA_HOME has no bin/java: ${base}`);
  });

  test("library sources: jdt URIs through java/classFileContents, other URIs not", async () => {
    const setup = await prepare({}, { which: async () => "/bin/jdtls" });
    const asked: unknown[] = [];
    const request = async (method: string, params: unknown) => {
      asked.push([method, params]);
      return "package java.util;\npublic interface List<E> {}";
    };
    const uri = "jdt://contents/java.base/java.util/List.class?=jdt.ls/%3Cjava.util(List.class";
    expect(await setup.externalSource?.(uri, request)).toEqual({
      label: "java.base/java.util/List.class",
      text: "package java.util;\npublic interface List<E> {}",
    });
    expect(asked).toEqual([["java/classFileContents", { uri }]]);
    expect(await setup.externalSource?.("zip:///a.jar!/x", request)).toBeUndefined();
    expect(await setup.externalSource?.(uri, async () => null)).toBeUndefined();
  });

  test("hover: the source link is root-relative, never absolute", async () => {
    const setup = await prepare({}, { which: async () => "/bin/jdtls" });
    const hover = "double demo.Main.total()\nSource: *[app](file:///w/repo/app/src/Main.java#8)*";
    expect(setup.cleanHover?.(hover)).toBe(
      "double demo.Main.total()\nSource: *[app](app/src/Main.java#8)*",
    );
  });
});

describe("Java hover links", () => {
  const fromUri = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ""));
  const root = "/w/my repo";

  test("inside the root: relative, fragment kept; encoded paths decoded", () => {
    expect(relativeHoverLinks("*[app](file:///w/my%20repo/app/A.java#3)*", root, fromUri)).toBe(
      "*[app](app/A.java#3)*",
    );
    expect(relativeHoverLinks("[a](file:///w/my%20repo/a/B.java)", root, fromUri)).toBe(
      "[a](a/B.java)",
    );
  });

  test("outside the root, the root itself, jdt and bad URIs: label only", () => {
    const bad = () => {
      throw new Error("bad");
    };
    expect(relativeHoverLinks("[x](file:///elsewhere/A.java#1)", root, fromUri)).toBe("x");
    expect(relativeHoverLinks("[x](file:///w/my%20repo-2/A.java)", root, fromUri)).toBe("x");
    expect(relativeHoverLinks("[x](file:///w/my%20repo)", root, fromUri)).toBe("x");
    expect(
      relativeHoverLinks(
        "[List](jdt://contents/rt.jar/java.util/List.class?=a/%2Fusr)",
        root,
        fromUri,
      ),
    ).toBe("List");
    expect(relativeHoverLinks("[x](file:///w/my%20repo/A.java)", root, bad)).toBe("x");
  });

  test("other links and text: unchanged", () => {
    const text = "See [docs](https://example.com/a) and `[a](b)`; Source: plain";
    expect(relativeHoverLinks(text, root, fromUri)).toBe(text);
  });
});

describe("Java helpers", () => {
  test("data folder per cache rule", () => {
    const h = fnv1a64("/u/me/src/app");
    const env = (vars: Record<string, string>, platform: string) => ({
      get: (n: string) => vars[n],
      platform,
    });
    expect(dataDir("/u/me/src/app", env({ HOME: "/u/me", XDG_CACHE_HOME: "/x" }, "darwin"))).toBe(
      `/x/groot-mcp/jdtls/app-${h}`,
    );
    expect(dataDir("/u/me/src/app", env({ HOME: "/u/me" }, "darwin"))).toBe(
      `/u/me/Library/Caches/groot-mcp/jdtls/app-${h}`,
    );
    expect(dataDir("/u/me/src/app", env({ HOME: "/u/me" }, "linux"))).toBe(
      `/u/me/.cache/groot-mcp/jdtls/app-${h}`,
    );
  });

  test("FNV-1a 64: known values, stable, 16 hex digits", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("/w/repo")).toMatch(/^[0-9a-f]{16}$/);
    expect(fnv1a64("/w/repo")).not.toBe(fnv1a64("/w/repo2"));
  });

  test("jdt label", () => {
    expect(jdtLabel("jdt://contents/rt.jar/java.lang/String.class?x")).toBe(
      "rt.jar/java.lang/String.class",
    );
    expect(jdtLabel("file:///a/B.java")).toBeUndefined();
  });
});

describe("jdtls file move check", () => {
  test("an existing target folder passes", async () => {
    const pathKind = async (p: string) => (p === "/r/app/lib" ? ("dir" as const) : undefined);
    expect(
      await jdtlsMoveCheck({ from: "/r/app/util/A.java", to: "/r/app/lib/A.java", pathKind }),
    ).toBeUndefined();
  });
  test("a missing target folder is refused", async () => {
    const why = await jdtlsMoveCheck({
      from: "/r/app/util/A.java",
      to: "/r/app/neu/A.java",
      pathKind: async () => undefined,
    });
    expect(why).toContain("Run without --dry-run");
  });
});
