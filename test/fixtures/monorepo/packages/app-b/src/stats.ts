import { sumAll } from "../../core/src/stats";

export function reportB(values: number[]): string {
  return `B:${sumAll(values)}`;
}

export function totalB2(values: number[]): number {
  return sumAll(values) + sumAll([1]);
}
