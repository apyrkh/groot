// S13: tokens of each map level for some folders (smallest budget that reaches the level). Usage: bun spikes/s13/levels.ts <root> <dir>...
import { mapFolder, render } from "./map.ts";
const [root, ...dirs] = process.argv.slice(2);
for (const d of dirs) {
  const files = await mapFolder(root!, d);
  const row = [0, 1, 2, 3, 4, 5].map((l) => { for (let b = 200; b < 200000; b = Math.ceil(b * 1.05)) { const r = render(files, b, "x"); if (r.level <= l) return r.tokens; } return -1; });
  console.log(d || ".", files.length, row.join(" "));
}
