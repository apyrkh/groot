import type { EngineFound, ProviderFound, StatusSnapshot } from "../../core/status";
import { joinLines } from "./shared";

function showRoot(root: string, home: string | undefined): string {
  if (!home) return root;
  if (root === home) return "~";
  return root.startsWith(`${home}/`) ? `~${root.slice(home.length)}` : root;
}

/**
 * Paths in a text: below the root they are relative to it, else the home directory is `~`.
 * Works inside a longer text (`GROOT_TS_SERVER_PATH=/a (does not exist)`).
 */
function showPath(text: string, root: string, home: string | undefined): string {
  // Only where a path starts (text start, `=`, space or `(`), never in the middle of one.
  const at = (dir: string, to: string, s: string) =>
    s.replace(
      new RegExp(`(^|[=\\s(])${dir.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}/`, "g"),
      `$1${to}`,
    );
  const rel = root !== "/" ? at(root, "", text) : text;
  return home && home !== "/" ? at(home, "~/", rel) : rel;
}

function foundLine(e: EngineFound, root: string, home: string | undefined): string {
  if (!e.found) {
    if (e.error !== undefined) return `  ${e.name}  not found · ${e.error}`;
    const head = `  ${e.name}  not found · checked ${e.checked.map((c) => showPath(c, root, home)).join(", ")}`;
    return e.install ? `${head} · get it: ${e.install}` : head;
  }
  const parts = [e.role ?? "found", ...(e.detail ? [e.detail] : []), e.source];
  return `  ${e.name}  ${parts.join(" · ")} · ${showPath(e.path, root, home)}`;
}

/** The command that sends a request to an extra server. */
const COMMAND: Record<string, string> = { definition: "def", hover: "hover" };

function foundLines(p: ProviderFound, root: string, home: string | undefined): string[] {
  const head = p.extra
    ? p.extra.off
      ? `${p.label} (extra server, off: GROOT_EXTRA_SERVERS=off)`
      : `${p.label} (extra server: ${p.extra.requests.map((r) => COMMAND[r] ?? r).join(" and ")} at a place)`
    : p.structureOnly
      ? `${p.label} (structure only: outline, at, grep)`
      : p.settings.length > 0
        ? `${p.label} (set: ${p.settings.join(" ")})`
        : p.label;
  return [head, ...p.engines.map((e) => foundLine(e, root, home))];
}

export function formatStatus(snap: StatusSnapshot): string {
  const { root, home, found } = snap;
  return joinLines([
    `groot ${snap.version} · ${snap.runtime} ${snap.runtimeVersion}`,
    found.length === 0
      ? "no language server is known for this project"
      : `language servers for ${showRoot(root, home)} (found, not started):`,
    ...found.flatMap((p) => foundLines(p, root, home)),
  ]);
}
