import type { ExtraServer } from "../types";

/** A string that names a style file: the server's own rule for a file it can answer. */
const STYLE_IMPORT = /\.(?:css|scss|sass|less|styl)["']/;

/**
 * CSS Modules (`cssmodules-language-server`, stdio, no arguments): `styles.card` in a TS/JS file
 * to its rule, and the rule with its comment as hover. Tested with 1.5.2 (spike S19).
 */
export const cssModulesServer: ExtraServer = {
  name: "cssmodules",
  label: "CSS Modules",
  extensions: [".ts", ".tsx", ".js", ".jsx"],
  command: "cssmodules-language-server",
  args: [],
  install: "npm i -D cssmodules-language-server",
  requests: ["definition", "hover"],
  wants: (text) => STYLE_IMPORT.test(text),
};
