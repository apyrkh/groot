import { createNodeRuntime } from "./node";
import type { Runtime } from "./types";

/** Bun implements the Node process APIs; only stderr uses a Bun API. */
export function createBunRuntime(): Runtime {
  return {
    ...createNodeRuntime(),
    name: "bun",
    version: Bun.version,
    writeStderr: (text) => {
      // A closed stderr pipe must not crash the server.
      Bun.write(Bun.stderr, text).catch(() => {});
    },
  };
}
