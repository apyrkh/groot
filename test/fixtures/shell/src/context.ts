import { HonoRequest } from "./request";

export class Context {
  readonly req: HonoRequest;
  constructor(raw: string) {
    this.req = new HonoRequest(raw);
  }
}
