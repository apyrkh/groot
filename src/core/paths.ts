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
