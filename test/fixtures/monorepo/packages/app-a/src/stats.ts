import { sumAll } from "../../core/src/stats";

export function reportA(values: number[]): string {
  return `A:${sumAll(values)}`;
}

export const emptyA = sumAll([]);
