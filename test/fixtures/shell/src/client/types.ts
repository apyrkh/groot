// The client side has its own request shape.
type HonoRequest = { url: string };

export function urlOf(req: HonoRequest): string {
  return req.url;
}
