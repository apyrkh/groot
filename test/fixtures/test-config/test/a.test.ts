import type { Doubler } from "#lib/lib";

export function suite(): void {
  check("double", (t) => {
    const twice: Doubler = (n) => n * 2;
    t.ok(twice(2) === 4);
  });
}
