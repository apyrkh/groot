export interface PsRow {
  pid: number;
  ppid: number;
  rssKiB: number;
  command?: string;
}

/** Parses `ps -A -o pid=,ppid=,rss=[,command=]` output. Lines that do not match are skipped. */
export function parsePs(text: string): PsRow[] {
  const rows: PsRow[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)(?:\s+(\S.*?))?\s*$/.exec(line);
    if (!m) continue;
    const row: PsRow = { pid: Number(m[1]), ppid: Number(m[2]), rssKiB: Number(m[3]) };
    if (m[4] !== undefined) row.command = m[4];
    rows.push(row);
  }
  return rows;
}

/** Bytes of RSS of a pid and all its descendants, or undefined when the pid is not in the rows. */
export function treeRss(rows: readonly PsRow[], pid: number): number | undefined {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  if (!byPid.has(pid)) return undefined;
  const children = new Map<number, PsRow[]>();
  for (const r of rows) {
    const list = children.get(r.ppid);
    if (list) list.push(r);
    else children.set(r.ppid, [r]);
  }
  let kib = 0;
  const seen = new Set<number>();
  const stack = [pid];
  while (stack.length > 0) {
    const p = stack.pop() as number;
    if (seen.has(p)) continue;
    seen.add(p);
    kib += byPid.get(p)?.rssKiB ?? 0;
    for (const c of children.get(p) ?? []) stack.push(c.pid);
  }
  return kib * 1024;
}
