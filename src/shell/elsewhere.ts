// A path in another project: groot answers for one root, so the answer is the command to run there.

import { q } from "../core/notes";
import { basename, dirname, isInside, relative, resolve } from "../core/paths";
import { oneProject, runThere } from "./format";
import type { ShellDeps } from "./host";
import { PLACE } from "./resolve";
import { findRoot } from "./workspace-root";

/** The real path of a path that may not exist: of its deepest folder that is there. */
async function realOf(deps: ShellDeps, path: string): Promise<string> {
  if (dirname(path) === path || (await deps.exists(path))) return deps.realpath(path);
  return `${(await realOf(deps, dirname(path))).replace(/\/$/, "")}/${basename(path)}`;
}

/**
 * The error for the first of the paths of a command that lies outside `root`; undefined without
 * one. `command` gives the command with the paths as they are written in the other project;
 * `together`: all paths must be in one project.
 */
export async function pathElsewhere(
  deps: ShellDeps,
  root: string,
  paths: readonly string[],
  command: (paths: readonly string[]) => string,
  { together = false }: { together?: boolean } = {},
): Promise<string | undefined> {
  const real = await Promise.all(
    paths.map(async (typed) => {
      const [, file = typed, line, column] = PLACE.exec(typed) ?? [];
      const place = [line, column].flatMap((n) => (n === undefined ? [] : [`:${n}`])).join("");
      return { file, place, abs: await realOf(deps, resolve(deps.cwd, file)) };
    }),
  );
  const own = await deps.realpath(root);
  // A folder around the root holds the root: it is no other project.
  const first = real.find((p) => !isInside(p.abs, own) && !isInside(own, p.abs));
  if (!first) return undefined;
  // One path in this project and one outside it: a folder around both is no project of the file.
  if (together && real.some((p) => isInside(p.abs, own))) return oneProject(first.file, root);
  const isFolder =
    (await deps.exists(first.abs)) && !(await (deps.isFile ?? deps.exists)(first.abs));
  const found = await findRoot({
    ...deps,
    cwd: isFolder ? first.abs : dirname(first.abs),
  });
  const there = found.project ?? found.root;
  const inside = real.every((p) => isInside(p.abs, there));
  if (!inside && together) return oneProject(first.file, root);
  const args = inside ? real : [first];
  return runThere(
    first.file,
    root,
    q(there),
    command(args.map((p) => q((relative(there, p.abs) || ".") + p.place))),
  );
}
