import { describe, expect, test } from "bun:test";
import { mainCheckout, type WorktreeFiles } from "../../src/core/worktree";

const files = (map: Record<string, string>): WorktreeFiles => ({
  readText: async (p) => map[p],
  realpath: async (p) => p,
});

describe("mainCheckout", () => {
  test("a plain checkout has none (.git is a folder, not readable as text)", async () => {
    expect(await mainCheckout("/r", files({}))).toBeUndefined();
  });

  test("a linked worktree names its main checkout", async () => {
    const fs = files({
      "/m/wt/x/.git": "gitdir: /m/.git/worktrees/x\n",
      "/m/.git/worktrees/x/commondir": "../..\n",
    });
    expect(await mainCheckout("/m/wt/x", fs)).toBe("/m");
  });

  test("a relative gitdir is read from the root", async () => {
    const fs = files({
      "/m/wt/x/.git": "gitdir: ../../.git/worktrees/x",
      "/m/.git/worktrees/x/commondir": "../..",
    });
    expect(await mainCheckout("/m/wt/x", fs)).toBe("/m");
  });

  test("a broken .git file has none", async () => {
    expect(await mainCheckout("/r", files({ "/r/.git": "not git\n" }))).toBeUndefined();
    expect(
      await mainCheckout("/r", files({ "/r/.git": "gitdir: /m/.git/worktrees/x\n" })),
    ).toBeUndefined();
  });

  test("a common dir not named .git (a bare repo) has none", async () => {
    const fs = files({
      "/r/.git": "gitdir: /repo.git/worktrees/x\n",
      "/repo.git/worktrees/x/commondir": "../..\n",
    });
    expect(await mainCheckout("/r", fs)).toBeUndefined();
  });
});
