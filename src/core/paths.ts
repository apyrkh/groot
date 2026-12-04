// Pure POSIX path helpers. The core may not import node:path (runtime adapter rule).
// Windows paths are not supported in v0.1.

export function normalize(path: string): string {
  const abs = path.startsWith("/");
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return (abs ? "/" : "") + out.join("/");
}

export function join(...parts: string[]): string {
  return normalize(parts.join("/"));
}

/** Absolute path from `path`, relative to `base` when it is not absolute. */
export function resolve(base: string, path: string): string {
  return path.startsWith("/") ? normalize(path) : join(base, path);
}

export function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  if (i < 0) return ".";
  return i === 0 ? "/" : path.slice(0, i);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function isInside(child: string, parent: string): boolean {
  if (child === parent) return true;
  const p = parent.endsWith("/") ? parent : `${parent}/`;
  return child.startsWith(p);
}

/** Path of `to` relative to `from`, when `to` is inside `from`. */
export function relative(from: string, to: string): string {
  if (to === from) return "";
  const p = from.endsWith("/") ? from : `${from}/`;
  return to.startsWith(p) ? to.slice(p.length) : to;
}

export function extname(path: string): string {
  const base = basename(path);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot).toLowerCase();
}

/** A path as typed from the folder `cwd`: `../` steps up to the first common folder. */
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

/**
 * Where printed paths start. A path inside `root` is shown from `cwd` (the working directory
 * of the call, inside `root`); any other path stays absolute. A plain string is a root that is
 * also the working directory.
 */
export type PathBase = string | { cwd: string; root: string };

/** A path as the agent can type it back; `path` is absolute or relative to the base's root. */
export function shownPath(base: PathBase, path: string): string {
  const root = typeof base === "string" ? base : base.root;
  const cwd = typeof base === "string" ? base : base.cwd;
  // A URI that is not a file (a library class) is shown as it is.
  if (/^[A-Za-z][\w+.-]*:/.test(path)) return path;
  const abs = resolve(root, path);
  if (!isInside(abs, root)) return path.startsWith("/") ? abs : path;
  return isInside(cwd, root) ? fromCwd(cwd, abs) : abs;
}
