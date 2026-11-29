/** Sums the values of a list. Returns 0 for an empty list. */
export function sumAll(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
