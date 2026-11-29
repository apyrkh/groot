import { writeFileSync } from "node:fs";
import { renderSkill } from "../src/guide";

writeFileSync(new URL("../skills/groot/SKILL.md", import.meta.url), renderSkill());
