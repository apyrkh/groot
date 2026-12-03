import type { ServerStatus, StatusSnapshot, StoppedStatus, StopReason } from "../../core/status";
import { joinLines } from "./shared";

const MB = 1024 * 1024;
const GB = 1024 * MB;

function showRoot(root: string, home: string | undefined): string {
  if (!home) return root;
  if (root === home) return "~";
  return root.startsWith(`${home}/`) ? `~${root.slice(home.length)}` : root;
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
  if (s.state !== "importing") return s.state;
  const ms = s.importingMs ?? 0;
  return s.importStuck
    ? `importing ${Math.floor(ms / 60_000)}m (stuck?)`
    : `importing ${Math.round(ms / 1000)}s`;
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

export function formatStatus(snap: StatusSnapshot): string {
  const lines = [
    `groot-mcp ${snap.version} · pid ${snap.pid} · ${snap.runtime} ${snap.runtimeVersion}`,
  ];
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
  return joinLines(lines);
}
