import type { ToolCore } from "../src/core/tool-core";

const WRITES = new Set(["lsp_rename", "lsp_move_file"]);

/**
 * A core for a test with several commands on one project. In the `groot` bin each command has its
 * own core and servers. Reads may share one here, which is faster; after a write the next command
 * gets a new one, and `renew` does the same after an edit by the test.
 */
export function commandCore(make: () => ToolCore): ToolCore & { renew(): Promise<void> } {
  let core = make();
  const renew = async () => {
    await core.dispose();
    core = make();
  };
  return {
    tools: core.tools,
    renew,
    dispose: () => core.dispose(),
    async run(name, args, opts) {
      const result = await core.run(name, args, opts);
      if (WRITES.has(name) && !(args as { dryRun?: boolean }).dryRun) await renew();
      return result;
    },
  };
}
