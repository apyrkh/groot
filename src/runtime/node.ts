import { Console } from "node:console";
import type { Runtime, StderrConsole } from "./types";

export function createNodeRuntime(): Runtime {
  // A closed stderr pipe (EPIPE) must not crash the server.
  process.stderr.on("error", () => {});
  return {
    name: "node",
    writeStderr: (text) => {
      process.stderr.write(text);
    },
    getEnv: (name) => process.env[name],
    // bun-types augments module "console" with its own Console, which breaks the
    // constructor return type. The runtime object is a full console.
    createStderrConsole: () =>
      new Console({
        stdout: process.stderr,
        stderr: process.stderr,
      }) as unknown as StderrConsole,
    onStdinClose: (cb) => {
      process.stdin.once("end", cb);
      process.stdin.once("close", cb);
    },
    onSignal: (cb) => {
      process.once("SIGINT", cb);
      process.once("SIGTERM", cb);
    },
    exit: (code) => process.exit(code),
  };
}
