import { HonoRequest } from "../src/request";

function parseBody(raw: string): string {
  return raw.trim();
}

export const parsed = parseBody(new HonoRequest(" a=1 ").raw);
