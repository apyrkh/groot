import { expect, test } from "bun:test";
import { changesBetween } from "../../src/core/closest";

test("letters added, left out, changed and exchanged", () => {
  for (const [a, b, n] of [
    ["scene", "scene", 0],
    ["scne", "scene", 1],
    ["sceene", "scene", 1],
    ["scane", "scene", 1],
    ["secne", "scene", 1],
    ["escnee", "scene", 2],
    ["other", "scene", 3],
    ["scenes12", "scene", 3],
  ] as const)
    expect([a, changesBetween(a, b, 2)]).toEqual([a, n]);
});
