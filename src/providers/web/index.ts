import type { ExtraServer, StructureProvider } from "../types";
import { cssProvider } from "./css";
import { cssModulesServer } from "./css-modules";
import { htmlProvider } from "./html";
import { jsonProvider } from "./json";

/** The languages groot reads only the structure of: the files around TS/TSX code. */
export const webStructures: readonly StructureProvider[] = [
  cssProvider,
  htmlProvider,
  jsonProvider,
];

/** The known servers asked next to the language server, for `def` and `hover` at a place. */
export const extraServers: readonly ExtraServer[] = [cssModulesServer];
