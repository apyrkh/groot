import { mergePath } from "./utils/url";
import { greet } from "./lib/greet";
import { run } from "./run";
import { Context } from "./context";

export function start(): string {
  const c = new Context("a=1");
  return [greet("app"), mergePath("/a", "b"), run(), c.req.body().a].join(" ");
}
