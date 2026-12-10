// Every export form that groot outline marks.
export const a = 1;
const b = 2;
function c(): number {
  return b;
}
export default function d(): void {}
class E {}
export async function load(): Promise<void> {}
export interface Shape {
  size: number;
}
export type Id = string;
function parse(text: string): string {
  return text;
}
function format(text: string): string {
  return text;
}

export { b, c as cc };
export {
  parse,
  format as fmt,
};
export const helper = (): E => new E();
