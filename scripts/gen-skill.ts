import { writeFileSync } from "node:fs";
import { renderInstructions, renderShellInstructions, renderSkill } from "../src/guide";

writeFileSync(new URL("../skills/groot/SKILL.md", import.meta.url), renderSkill());
writeFileSync(
  new URL("../skills/groot/agent-instructions.md", import.meta.url),
  renderInstructions(),
);
writeFileSync(
  new URL("../skills/groot/shell-instructions.md", import.meta.url),
  renderShellInstructions(),
);
