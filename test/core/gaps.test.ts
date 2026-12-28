import { expect, test } from "bun:test";
import { partlyLeft } from "../../src/core/gaps";

test("partlyLeft: files with more mentions than places, and files too large to count", () => {
  const file = (path: string, mentions: number) => ({
    path,
    mentions,
    config: "tsconfig.test.json",
  });
  const files = [file("all.ts", 2), file("some.ts", 2), file("large.ts", 0)];
  const left = partlyLeft(files, ["all.ts", "all.ts", "some.ts"]);
  expect(left.map((f) => f.path)).toEqual(["some.ts", "large.ts"]);
});
