import type { StructureProvider } from "../types";
import { cssProvider } from "./css";
import { htmlProvider } from "./html";
import { jsonProvider } from "./json";

/** The languages groot reads only the structure of: the files around TS/TSX code. */
export const webStructures: readonly StructureProvider[] = [
  cssProvider,
  htmlProvider,
  jsonProvider,
];
