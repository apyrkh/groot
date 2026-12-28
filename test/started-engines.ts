import type { Runtime } from "../src/runtime";

/** Recognized by what groot starts: `tsc --lsp`, and the script of the other engine. */
function engineOf(command: string, args: readonly string[]): string {
  if (args.includes("--lsp")) return "tsgo";
  const all = [command, ...args].join(" ");
  return /typescript-language-server/.test(all) ? "ts-ls" : all;
}

/** A runtime that records which engines were started, in order: the proof of which one answered. */
export function recordEngines(runtime: Runtime): { runtime: Runtime; started: string[] } {
  const started: string[] = [];
  return {
    started,
    runtime: {
      ...runtime,
      spawn: (command, args, opts) => {
        started.push(engineOf(command, args));
        return runtime.spawn(command, args, opts);
      },
    },
  };
}
