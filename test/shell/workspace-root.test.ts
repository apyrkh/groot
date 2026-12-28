// Which folder a command answers for, outside git.
import { describe, expect, test } from "bun:test";
import { findRoot, isMember } from "../../src/shell/workspace-root";

const root = (files: Record<string, string>, cwd: string) =>
  findRoot({
    cwd,
    home: "/home",
    exists: async (p) => p in files,
    readText: async (p) => files[p],
  });

describe("isMember", () => {
  for (const [folder, patterns, member] of [
    ["packages/a", ["packages/*"], true],
    ["packages/a", ["./packages/*/"], true],
    ["packages/a/fixture", ["packages/*"], true],
    ["packages", ["packages/*"], false],
    ["packages/a/b", ["packages/**"], true],
    ["x/y/pkg", ["**/pkg"], true],
    ["old/a", ["packages/*", "apps/web"], false],
    ["apps/web", ["packages/*", "apps/web"], true],
    ["apps/webx", ["apps/web"], false],
    ["any", ["!packages/no"], true],
    ["any", ["{a,b}/*"], true],
  ] as const)
    test(`${folder} in ${patterns.join(", ")}: ${member}`, () => {
      expect(isMember(folder, patterns)).toBe(member);
    });
});

test("pnpm-workspace.yaml: only the list `packages` counts", async () => {
  const yaml =
    'catalog:\n  - other/*\npackages:\n  # apps\n  - "apps/*"\n\n  - libs/** # all\nonlyBuilt:\n  - old/*\n';
  const files = {
    "/home/r/pnpm-workspace.yaml": yaml,
    "/home/r/apps/a/package.json": "{}",
    "/home/r/libs/x/y/package.json": "{}",
    "/home/r/old/a/package.json": "{}",
    "/home/r/other/a/package.json": "{}",
  };
  expect(await root(files, "/home/r/apps/a")).toEqual({ root: "/home/r" });
  expect(await root(files, "/home/r/libs/x/y/src")).toEqual({ root: "/home/r" });
  expect(await root(files, "/home/r/old/a")).toEqual({ root: "/home/r/old/a" });
  expect(await root(files, "/home/r/other/a")).toEqual({ root: "/home/r/other/a" });
});

test("a workspace without the package gives no note either", async () => {
  const files = {
    "/home/package.json": '{"workspaces":["*"]}',
    "/home/r/package.json": '{"workspaces":["packages/*"]}',
    "/home/r/old/package.json": "{}",
  };
  expect(await root(files, "/home/r/old")).toEqual({ root: "/home/r/old" });
  expect(await root(files, "/home/r/old/src")).toEqual({
    root: "/home/r/old/src",
    project: "/home/r/old",
  });
});
