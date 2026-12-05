import type { Logger } from "../../logger";
import type { LanguageProvider } from "../types";
import { JAVA_IGNORED_DIRS, JAVA_OUTPUT_DIRS, jdtls } from "./engine";

const IDENTIFIER = /^[\p{L}\p{Nl}_$][\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}_$]*$/u;
/** Reserved keywords and literals; contextual ones (`var`, `record`, `yield`) are legal names. */
const RESERVED = new Set(
  "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null _".split(
    " ",
  ),
);

const MARKERS = [
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "settings.gradle",
  "settings.gradle.kts",
];

const IMPORT = /^\s*(?:import|package)\s/;

export interface JavaProviderOptions {
  /** GROOT_JDTLS_PATH: the jdtls launcher. */
  serverPath?: string | undefined;
  /** GROOT_JAVA_HOME: the JDK that runs jdtls. */
  javaHome?: string | undefined;
  logger: Logger;
}

export function createJavaProvider(opts: JavaProviderOptions): LanguageProvider {
  return {
    id: "java",
    label: "Java",
    engineLinks: [{ name: "jdtls", url: "https://github.com/eclipse-jdtls/eclipse.jdt.ls" }],
    extensions: [".java"],
    frozen: true,
    rootMarkers: MARKERS,
    projectMarkers: MARKERS,
    ignoredDirs: JAVA_IGNORED_DIRS,
    ignoredBesideBuildFile: JAVA_OUTPUT_DIRS,
    // The quiet time is unused: readiness is jdtls's ready signal. A call waits up to the cap
    // during the import, and stops getting the importing answer after the ceiling.
    readiness: { quietMs: 500, capMs: 30_000, importCeilingMs: 300_000 },
    languageIdFor: (path) => (path.toLowerCase().endsWith(".java") ? "java" : undefined),
    // One jdtls imports every module of the root: there is no dependents step.
    projectKey: () => "",
    auxiliaryFile: (relPath) => /(?:^|\/)(?:module|package)-info\.java$/.test(relPath),
    importLine: (lines, index) => IMPORT.test(lines[index] ?? ""),
    validateNewName(name) {
      if (!IDENTIFIER.test(name)) return `"${name}" is not a valid Java identifier`;
      if (RESERVED.has(name)) return `"${name}" is a reserved word`;
      return undefined;
    },
    engines: async () => [jdtls({ serverPath: opts.serverPath, javaHome: opts.javaHome })],
  };
}
