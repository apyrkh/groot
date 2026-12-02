import { writeFileSync } from "node:fs";
import { renderInstructions, renderSkill } from "../src/guide";

writeFileSync(new URL("../skills/groot/SKILL.md", import.meta.url), renderSkill());
writeFileSync(
  new URL("../skills/groot/agent-instructions.md", import.meta.url),
  renderInstructions(),
);
