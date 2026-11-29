/** A TS file with every declaration kind `outline` labels. Written into a fixture copy. */
export const SHAPES = `import { add } from "./math";

export interface ParseOptions {
  strict?: boolean;
}
export type Config = { a: number } | string;
export enum Color {
  Red,
  Green,
}
export const LIMIT = 10;
let counter = 0;
export function parseConfig(raw: string): Config {
  const inner = () => raw;
  function helper() {}
  return inner();
}
export const arrow = (x: number) => x + add(1, 2);
export class ConfigError extends Error {
  static count = 0;
  constructor(public msg: string) {
    super(msg);
  }
  format(): string {
    return this.msg;
  }
}
export namespace NS {
  export const z = 1;
}
export const doubled = [1, 2].map((x) => plus(x, x));
import {
  add as plus,
} from "./math";
export class Handlers {
  onClick = (e: number) => {
    const target = e;
    return target;
  };
  get size(): number {
    return 1;
  }
}
`;
