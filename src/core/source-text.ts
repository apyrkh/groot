import type { Runtime } from "../runtime";

/** Files larger than this are not read by a text search or a scan for a name. */
export const MAX_TEXT_FILE_BYTES = 8 * 1024 * 1024;

/**
 * The text of a file, or why there is none: over `MAX_TEXT_FILE_BYTES`, gone (deleted meanwhile,
 * not a file), or there but not readable (no permission, a disk error).
 */
export type SourceText = { text: string } | { why: "large" | "gone" | "unread" };

const GONE = new Set(["ENOENT", "ENOTDIR", "EISDIR"]);

/** True when the error of a read says that the path is not there (any more). */
export const isGone = (e: unknown) => GONE.has((e as { code?: string } | null)?.code ?? "");

export async function readSource(runtime: Runtime, path: string): Promise<SourceText> {
  try {
    // No stat (a folder without search permission hides its files): the read tells why.
    const st = await runtime.stat(path);
    if (st && !st.isFile) return { why: "gone" };
    if (st && st.size > MAX_TEXT_FILE_BYTES) return { why: "large" };
    return { text: await runtime.readFile(path) };
  } catch (e) {
    return { why: isGone(e) ? "gone" : "unread" };
  }
}
