import type { ServerStatus, StatusSnapshot } from "../../core/status";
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

function serverLine(s: ServerStatus, home: string | undefined): string {
  const root = `${s.language}  ${showRoot(s.root, home)}`;
  // The engine is unknown for a moment at the start of a server.
  const head = s.engine ? `${root}  ${s.engine}` : root;
  if (s.state === "starting") return `${head} · starting`;
  const parts = [s.detail ? `${head} · ${s.detail}` : head, showState(s), showRss(s.rssBytes)];
  parts.push(`${s.openDocs} open`, showIdle(s.idleMs));
  return parts.join(" · ");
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
  return joinLines(lines);
}
