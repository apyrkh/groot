import type { LanguageProvider } from "../providers/types";
import type { Runtime } from "../runtime";
import { dirname, isInside } from "./paths";

/** Realpath of a file, or of its nearest existing parent plus the rest. */
export async function realFilePath(runtime: Runtime, path: string): Promise<string> {
  try {
    return await runtime.realpath(path);
  } catch {
    const parent = dirname(path);
    if (parent === path) return path;
    return `${(await realFilePath(runtime, parent)).replace(/\/$/, "")}/${path.slice(parent.length + 1)}`;
  }
}

async function findUp(
  runtime: Runtime,
  start: string,
  names: readonly string[],
): Promise<string | undefined> {
  let dir = start;
  for (;;) {
    for (const n of names) {
      if (await runtime.exists(`${dir === "/" ? "" : dir}/${n}`)) return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * The root directory that keys (and roots) the server for a file: the realpath of the given
 * root when the file lives inside it, else the file's git top-level, else the nearest
 * directory with one of the provider's root markers.
 */
export async function resolveKeyRoot(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
  file: string,
): Promise<string> {
  return (await resolveKey(runtime, provider, root, file)).keyRoot;
}

/** `resolveKeyRoot` plus the realpath of the file, so callers do not resolve it twice. */
export async function resolveKey(
  runtime: Runtime,
  provider: LanguageProvider,
  root: string,
  file: string,
): Promise<{ keyRoot: string; realFile: string }> {
  const realRoot = await runtime.realpath(root);
  const realFile = await realFilePath(runtime, file);
  if (isInside(realFile, realRoot)) return { keyRoot: realRoot, realFile };
  const start = dirname(realFile);
  const git = await findUp(runtime, start, [".git"]);
  if (git) return { keyRoot: git, realFile };
  const marker = await findUp(runtime, start, provider.rootMarkers);
  return { keyRoot: marker ?? start, realFile };
}
