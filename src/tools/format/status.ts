import type {
  EngineFound,
  ProviderFound,
  ServerStatus,
  StatusSnapshot,
  StoppedStatus,
  StopReason,
} from "../../core/status";
import { joinLines } from "./shared";

const MB = 1024 * 1024;
const GB = 1024 * MB;

function showRoot(root: string, home: string | undefined): string {
  if (!home) return root;
  if (root === home) return "~";
  return root.startsWith(`${home}/`) ? `~${root.slice(home.length)}` : root;
}

/**
 * Paths in a text: below the root they are relative to it, else the home directory is `~`.
 * Works inside a longer text (`GROOT_TS_SERVER_PATH=/a (does not exist)`).
 */
function showPath(text: string, root: string | undefined, home: string | undefined): string {
  // Only where a path starts (text start, `=`, space or `(`), never in the middle of one.
  const at = (dir: string, to: string, s: string) =>
    s.replace(
      new RegExp(`(^|[=\\s(])${dir.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")}/`, "g"),
      `$1${to}`,
    );
  const rel = root && root !== "/" ? at(root, "", text) : text;
  return home && home !== "/" ? at(home, "~/", rel) : rel;
}

function showRss(bytes: number | undefined): string {
  if (bytes === undefined) return "RSS ?";
  return bytes < GB ? `${Math.round(bytes / MB)} MB` : `${(bytes / GB).toFixed(1)} GB`;
}

function showIdle(ms: number | undefined): string {
  if (ms === undefined) return "busy";
  const s = Math.floor(ms / 1000);
  return s < 60 ? `idle ${s}s` : `idle ${Math.floor(s / 60)}m`;
}

function showState(s: ServerStatus): string {
  if (s.state === "warming") return `warming ${Math.round((s.warmingMs ?? 0) / 1000)}s`;
  return s.state;
}

/** A server with a purpose (a second server of the root) names it after the engine. */
function withPurpose(head: string, purpose: string | undefined): string {
  return purpose ? `${head} · ${purpose}` : head;
}

function serverLine(s: ServerStatus, home: string | undefined): string {
  const root = `${s.language}  ${showRoot(s.root, home)}`;
  // The engine is unknown for a moment at the start of a server.
  const head = withPurpose(s.engine ? `${root}  ${s.engine}` : root, s.purpose);
  if (s.state === "starting") return `${head} · starting`;
  const parts = [s.detail ? `${head} · ${s.detail}` : head, showState(s), showRss(s.rssBytes)];
  parts.push(`${s.openDocs} open`, showIdle(s.idleMs));
  return parts.join(" · ");
}

function showAge(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h`;
}

function showReason(r: StopReason): string {
  if (r.kind === "idle") return "idle";
  if (r.kind === "cap") return `server cap ${r.limit}, GROOT_MAX_SERVERS`;
  return `memory budget ${showRss(r.budgetBytes)}, GROOT_MEMORY_MB`;
}

function stoppedLine(s: StoppedStatus, home: string | undefined): string {
  const root = `${s.language}  ${showRoot(s.root, home)}`;
  const head = withPurpose(s.engine ? `${root}  ${s.engine}` : root, s.purpose);
  return `${head} · stopped ${showAge(s.ageMs)} ago (${showReason(s.reason)})`;
}

const NONE = "no language servers running (one starts on the first call for a file)";

function foundLine(e: EngineFound, root: string | undefined, home: string | undefined): string {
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

function foundLines(
  p: ProviderFound,
  root: string | undefined,
  home: string | undefined,
): string[] {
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
  const lines = [
    snap.oneShot
      ? `groot ${snap.version} · ${snap.runtime} ${snap.runtimeVersion}`
      : `groot-mcp ${snap.version} · pid ${snap.pid} · ${snap.runtime} ${snap.runtimeVersion}`,
  ];
  // A one-shot process has no running servers to show: it starts none for this call.
  if (!snap.oneShot) {
    if (snap.servers.length === 0) lines.push(NONE);
    else {
      const sorted = [...snap.servers].sort(
        (a, b) =>
          (a.root < b.root ? -1 : a.root > b.root ? 1 : 0) || a.language.localeCompare(b.language),
      );
      for (const s of sorted) lines.push(serverLine(s, snap.home));
    }
    const stopped = [...(snap.stopped ?? [])].sort((a, b) => a.ageMs - b.ageMs);
    for (const s of stopped) lines.push(stoppedLine(s, snap.home));
  }
  if (snap.found) {
    lines.push(
      snap.found.length === 0
        ? "no language server is known for this project"
        : `language servers for ${showRoot(snap.root ?? "?", snap.home)} (found, not started):`,
    );
    for (const p of snap.found) lines.push(...foundLines(p, snap.root, snap.home));
  }
  return joinLines(lines);
}
