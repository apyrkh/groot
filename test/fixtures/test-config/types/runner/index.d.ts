// The globals of a test runner, as `@types/<runner>` declares them.
interface Check {
  ok(value: unknown): void;
}
declare function check(name: string, fn: (t: Check) => void): void;
