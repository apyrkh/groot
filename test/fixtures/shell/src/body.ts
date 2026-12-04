export function parseBody(raw: string): Record<string, string> {
  return Object.fromEntries(raw.split("&").map((p) => p.split("=") as [string, string]));
}
