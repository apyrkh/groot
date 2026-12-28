// Projects whose uses do not hold the symbol's own name, for the tests of the reading commands,
// `rename` and `mv`.
const options = (module: string) =>
  `"strict":true,"module":"${module}","moduleResolution":"${module === "nodenext" ? module : "bundler"}","target":"es2022","noEmit":true`;

const pkg = (name: string) => ({
  [`packages/${name}/package.json`]: `{"name":"@m/${name}","type":"module","main":"src/index.ts","types":"src/index.ts"}\n`,
  [`packages/${name}/tsconfig.json`]: `{"compilerOptions":{${options("nodenext")}},"include":["src"]}\n`,
});

/** Four packages: `a` exports under other names, `b` uses and exports them again, `c` uses `b`, `d` uses `ns.default` and `import()`. */
export const ALIAS_FILES: Record<string, string> = {
  "package.json": '{"name":"r","private":true,"workspaces":["packages/*"]}\n',
  ...pkg("a"),
  "packages/a/src/impl.ts":
    "export function innerName(): number { return 1; }\nexport function deep(): number { return 2; }\nexport interface Shape { area(): number }\n",
  "packages/a/src/helper.ts": "const helperImpl = () => 1;\nexport default helperImpl;\n",
  "packages/a/src/button.ts": "export default function buttonImpl() { return 1; }\n",
  "packages/a/src/index.ts": `export default function makeWidget(n: number): number { return n + 1; }
export { innerName as publicName } from "./impl.js";
export { default as Button } from "./button.js";
import helper from "./helper.js";
import { deep as local } from "./impl.js";
export {
  helper, // not the end }
  local,
};
export { type Shape as PublicShape } from "./impl.js";
`,
  ...pkg("b"),
  "packages/b/src/index.ts": `import build, { publicName, Button, helper, local, type PublicShape } from "@m/a";
export const b1 = build(1) + publicName() + Button() + helper() + local();
export interface Sub extends PublicShape { w(): void }
export { default as widget2 } from "@m/a";
export { publicName as third } from "@m/a";
`,
  ...pkg("c"),
  "packages/c/src/index.ts": `import { type Sub, widget2, third } from "@m/b";
export const c1 = widget2(1) + third();
export class Real implements Sub { area() { return 1; } w() {} }
`,
  ...pkg("d"),
  "packages/d/src/index.ts": `import * as ns from "@m/a";
export const d1 = ns.default(2) + ns.publicName();
export const lazy = async () => (await import("@m/a")).default(3);
`,
};
export const ALIAS_LINKS = Object.fromEntries(
  ["a", "b", "c", "d"].map((p) => [`@m/${p}`, `packages/${p}`]),
);

const extending = '{"extends":"../../tsconfig.base.json","include":["src"]}\n';
/** No package has a name: the projects import each other through `paths`, or by folder. */
export const PATHS_FILES: Record<string, string> = {
  "package.json": '{"name":"nx","private":true}\n',
  "tsconfig.base.json": `{"compilerOptions":{${options("esnext")},"paths":{"@org/kit":["./libs/ui/src/index.ts"],"@lib/*":["./libs/*/src/index.ts"]}}}\n`,
  "libs/ui/tsconfig.json": extending,
  "libs/ui/src/index.ts":
    "export default function kitMain() { return 1; }\nexport const named = 1;\n",
  "apps/web/tsconfig.json": extending,
  "apps/web/src/main.ts": 'import anything from "@org/kit";\nexport const w = anything();\n',
  "apps/star/tsconfig.json": extending,
  "apps/star/src/main.ts": 'import star from "@lib/ui";\nexport const s = star();\n',
  "apps/folder/tsconfig.json": extending,
  "apps/folder/src/main.ts": 'import up from "../../../libs/ui/src";\nexport const f = up();\n',
};

/** CommonJS with no project config. */
export const PLAIN_FILES: Record<string, string> = {
  "package.json": '{"name":"plain"}\n',
  "lib/widget.js": "function makeWidget(n) { return n + 1; }\nmodule.exports = makeWidget;\n",
  "lib/use.js": 'const mk = require("./widget");\nmodule.exports = { run: () => mk(1) };\n',
  "test/w.test.js": 'const mk = require("../lib/widget.js");\nmk(2);\n',
};
