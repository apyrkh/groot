// Git worktrees: the main checkout of a linked worktree, from git's own files.

import { basename, dirname, join, resolve } from "./paths";

export interface WorktreeFiles {
  readText(path: string): Promise<string | undefined>;
  realpath(path: string): Promise<string>;
}

/**
 * The main checkout of `root` (a real path) when `root` is a linked git worktree: its `.git`
 * is a file `gitdir: <dir>`, and `<dir>/commondir` names the common dir `<main>/.git`.
 * Undefined for a plain checkout, a bare common dir, or a missing or broken file.
 */
export async function mainCheckout(root: string, fs: WorktreeFiles): Promise<string | undefined> {
  const dotGit = await fs.readText(join(root, ".git"));
  const gitdir = /^gitdir:\s*(.+?)\s*$/m.exec(dotGit ?? "")?.[1];
  if (gitdir === undefined) return undefined;
  const dir = resolve(root, gitdir);
  const common = (await fs.readText(join(dir, "commondir")))?.trim();
  if (!common) return undefined;
  const commonDir = await fs.realpath(resolve(dir, common));
  if (basename(commonDir) !== ".git") return undefined;
  const main = dirname(commonDir);
  return main === root ? undefined : main;
}
