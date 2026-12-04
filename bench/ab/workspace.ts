// Run workspaces: a copy-on-write copy of a pinned clone in a fresh temp folder, the task's setup
// committed there, and cleanup (leftover processes, the folder) after the run.
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { repoRoot } from "../client";

export type Repo = "hono" | "tse" | "click" | "mockito" | "vue";

/** The pinned commits (spikes/README.md table; the same as bench/tokens.ts). */
export const SHAS: Record<Repo, string> = {
  hono: "717dc17cb80bff270ddc557614fe3c3e1b916a1f",
  tse: "904973196321a8b480ae4da7414c7dfbd2dbc9ac",
  click: "08b803cf32ceb2ae6a772c62d5da42757a897d44",
  mockito: "32938e6e79f1a650fff2ffe099a10b2c5cd7aee8",
  vue: "ce70d74e973e9a0e48af3d828955d592a0dfb979",
};

export const cacheDir = join(repoRoot, "spikes/.cache");
export const cloneDir = (repo: Repo) => join(cacheDir, repo);
export const clickPython = join(cacheDir, "click-venv/bin/python");
export const TEMP_PREFIX = "ab-run-";

// A neutral identity for setup commits: the user's git name stays out of the copy's history.
const GIT_ID = ["-c", "user.name=bench", "-c", "user.email=bench@example.invalid"];

export function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...GIT_ID, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Throws when the clone is missing, not at its pinned commit, or has changes. */
export function checkClone(repo: Repo): void {
  const dir = cloneDir(repo);
  if (!existsSync(join(dir, ".git"))) {
    throw new Error(`${repo} clone missing in spikes/.cache (see spikes/README.md)`);
  }
  const head = git(dir, ["rev-parse", "HEAD"]).trim();
  if (head !== SHAS[repo]) throw new Error(`${repo} clone is at ${head}, expected ${SHAS[repo]}`);
  const dirty = git(dir, ["status", "--porcelain"]).trim();
  if (dirty) throw new Error(`${repo} clone has changes:\n${dirty}`);
}

/** Instruction files an agent would load from a parent folder. */
export function parentInstructionFiles(dir: string): string[] {
  const found: string[] = [];
  for (let d = dirname(dir); ; d = dirname(d)) {
    for (const f of ["CLAUDE.md", "AGENTS.md", "CLAUDE.local.md"]) {
      if (existsSync(join(d, f))) found.push(join(d, f));
    }
    if (dirname(d) === d) break;
  }
  return found;
}

export interface Workspace {
  /** The temp folder that holds the copy. */
  base: string;
  /** The repo copy: the agent's cwd. */
  dir: string;
}

/** A fresh copy of the pinned clone, `node_modules` included, with a clean tree. */
export function makeCopy(repo: Repo): Workspace {
  const base = realpathSync(mkdtempSync(join(tmpdir(), `${TEMP_PREFIX}${repo}-`)));
  const dir = join(base, repo);
  // The real folder: a linked clone (a worktree sharing the main cache) would copy the link.
  execFileSync("cp", ["-c", "-R", realpathSync(cloneDir(repo)), dir]);
  const parents = parentInstructionFiles(dir);
  if (parents.length > 0) {
    rmSync(base, { recursive: true, force: true });
    throw new Error(`instruction files above the copy: ${parents.join(", ")}`);
  }
  const head = git(dir, ["rev-parse", "HEAD"]).trim();
  const dirty = git(dir, ["status", "--porcelain"]).trim();
  if (head !== SHAS[repo] || dirty) {
    rmSync(base, { recursive: true, force: true });
    throw new Error(`${repo} copy is not clean at ${SHAS[repo]}`);
  }
  return { base, dir };
}

/** As `applyAndCommit`, and commits new files too. */
export function applyAndCommitAll(dir: string, patch: string, message: string): void {
  git(dir, ["apply", "--whitespace=nowarn", patch]);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", message]);
}

/** Applies a patch and commits it, so `git diff` after the run shows only the agent's work. */
export function applyAndCommit(dir: string, patch: string, message: string): void {
  git(dir, ["apply", "--whitespace=nowarn", patch]);
  git(dir, ["commit", "-q", "-a", "-m", message]);
}

/** The file groot ships for a user's `CLAUDE.md`. */
export const instructionsPath = join(repoRoot, "skills/groot/agent-instructions.md");

/** The line a shipped `code_map` would add to the instructions block (S13 map arm only). */
export const MAP_INSTRUCTION =
  "- `code_map`: what a folder or the repo holds (files, symbols, signatures), before listing or reading files.\n";

/** Writes the instructions block as `CLAUDE.md` in the copy (not committed). */
export function writeInstructions(dir: string, extra = ""): void {
  copyFileSync(instructionsPath, join(dir, "CLAUDE.md"));
  if (extra) appendFileSync(join(dir, "CLAUDE.md"), extra);
}

/** As `writeInstructions`, and commits it, so `workDiff` shows only the agent's work. */
export function addInstructions(dir: string, extra = ""): void {
  writeInstructions(dir, extra);
  git(dir, ["add", "CLAUDE.md"]);
  git(dir, ["commit", "-q", "-m", "add agent instructions"]);
}

export function applyPatch(dir: string, patch: string, reverse = false): void {
  git(dir, ["apply", "--whitespace=nowarn", ...(reverse ? ["-R"] : []), patch]);
}

/** The agent's work: tracked changes and new files against HEAD. */
export function workDiff(dir: string): string {
  git(dir, ["add", "-A"]);
  return git(dir, ["diff", "--cached", "HEAD"]);
}

/** Processes whose cwd or command line is inside `base`. */
export function processesIn(base: string): number[] {
  const pids = new Set<number>();
  const ps = spawnSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8" }).stdout ?? "";
  for (const line of ps.split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m?.[2]?.includes(base)) pids.add(Number(m[1]));
  }
  const lsof = spawnSync("lsof", ["-a", "-d", "cwd", "-Fpn"], { encoding: "utf8" }).stdout ?? "";
  let pid = 0;
  for (const line of lsof.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && line.slice(1).startsWith(base)) pids.add(pid);
  }
  pids.delete(process.pid);
  return [...pids];
}

/** Stops leftover processes started from the copy, then deletes the copy. */
export async function cleanup(ws: Workspace): Promise<number> {
  const pids = processesIn(ws.base);
  for (const p of pids) {
    try {
      process.kill(p, "SIGTERM");
    } catch {}
  }
  if (pids.length > 0) await Bun.sleep(2000);
  for (const p of processesIn(ws.base)) {
    try {
      process.kill(p, "SIGKILL");
    } catch {}
  }
  rmSync(ws.base, { recursive: true, force: true });
  return pids.length;
}
