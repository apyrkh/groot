import { parseBody } from "./body";

/** The request of one call. */
export class HonoRequest {
  constructor(readonly raw: string) {}

  body(): Record<string, string> {
    return parseBody(this.raw);
  }
}
