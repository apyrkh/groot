// S9 (tsgo-default): run the repo's TS tests with tsgo where they ask for the default engine.
// Usage: S9_TSC=<path to a TS 7 bin/tsc> bun test --preload ./spikes/s9/preload-tsgo.ts test/tools
// Tests that pick an engine keep it. tsgo comes from GROOT_TS_SERVER_PATH semantics (override).
import { mock } from "bun:test";
import * as ts from "../../src/providers/ts/index.ts";

const tsc = process.env.S9_TSC;
if (!tsc) throw new Error("S9_TSC is not set");
const original = ts.createTsProvider;
type Opts = Parameters<typeof original>[0];
mock.module("../../src/providers/ts/index.ts", () => ({
  ...ts,
  createTsProvider: (o: Opts) =>
    o.engine ? original(o) : original({ ...o, engine: "tsgo", serverPath: o.serverPath ?? tsc }),
}));
