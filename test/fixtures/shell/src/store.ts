import { mergePath } from "./router/path";

/** Paths every store starts with. */
export const ROOTS = ["/a", "/b"];

export class Store {
  private base = "/";

  add(path: string): string {
    const full = mergePath(this.base, path);
    const clean = (p: string) => p.replace(/\/+/g, "/");
    return clean(full);
  }
}

export function collect(paths: string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    out.push(p);
  }
  return out;
}

collect(ROOTS);
