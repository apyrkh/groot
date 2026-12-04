import { dirname, isInside, relative } from "../core/paths";

/** A path as the agent types it from its working directory. */
export function fromCwd(cwd: string, abs: string): string {
  if (isInside(abs, cwd)) return relative(cwd, abs) || ".";
  let up = cwd;
  let prefix = "";
  while (!isInside(abs, up) && dirname(up) !== up) {
    up = dirname(up);
    prefix += "../";
  }
  return isInside(abs, up) ? `${prefix}${relative(up, abs)}` : abs;
}
