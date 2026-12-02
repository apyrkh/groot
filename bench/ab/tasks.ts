// The A/B tasks (design Decision 6): prompt, optional setup, automatic check, reference.
// Prompts state the goal like a user would and never name a tool.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type CheckResult, checkMentions, checkNames, checkNumber } from "./checks/answer";
import { checkClickRename, checkHonoFix, checkHonoRename, checkTseRename } from "./checks/scripts";
import { applyAndCommit, applyPatch, type Repo } from "./workspace";

export const refDir = join(import.meta.dir, "ref");
const ref = (name: string) => join(refDir, name);

const ANSWER_LINE = "End your reply with a line `ANSWER:` and then the answer, one item per line.";

export type Kind = "find" | "explain" | "refactor" | "fix";

export interface Task {
  id: string;
  repo: Repo;
  kind: Kind;
  prompt: string;
  /** Changes the copy before the run and commits them (for example a bug to fix). */
  setup?: (dir: string) => void;
  check: (dir: string, finalText: string) => CheckResult;
  /** Applies the reference solution to the copy; returns the reference reply text. */
  reference: (dir: string) => string;
}

const answerRef = (id: string) => () => readFileSync(ref(`${id}.answer.txt`), "utf8");
const patchRef = (id: string) => (dir: string) => {
  applyPatch(dir, ref(`${id}.patch`));
  return "";
};

export const TASKS: Task[] = [
  {
    id: "hono-callers",
    repo: "hono",
    kind: "find",
    prompt: `Which functions in \`src/\` (not tests) call the \`mergePath\` defined in \`src/utils/url.ts\`? ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkNames(text, {
        required: ["basePath", "mount", "#addRoute", "request"],
        // mergePath calls itself for more than two parts: naming it is not wrong.
        optional: ["mergePath"],
        forbidden: [/src\/client\//],
      }),
    reference: answerRef("hono-callers"),
  },
  {
    id: "hono-rename",
    repo: "hono",
    kind: "refactor",
    prompt:
      "Rename the `mergePath` in `src/utils/url.ts` to `joinPaths` everywhere it is used; keep behavior.",
    check: (dir) => checkHonoRename(dir),
    reference: patchRef("hono-rename"),
  },
  {
    id: "hono-fix",
    repo: "hono",
    kind: "fix",
    prompt:
      "An optional route parameter no longer works: a route like `/api/animals/:type?` does not match `/api/animals` any more. Find the cause and fix it.",
    setup: (dir) => applyAndCommit(dir, ref("hono-fix.setup.patch"), "Update URL utilities"),
    check: (dir) => checkHonoFix(dir),
    reference: (dir) => {
      applyPatch(dir, ref("hono-fix.setup.patch"), true);
      return "";
    },
  },
  {
    id: "tse-count",
    repo: "tse",
    kind: "find",
    prompt: `How many files in \`packages/eslint-plugin/src/rules\` call \`getParserServices\`? ${ANSWER_LINE}`,
    check: (_dir, text) => checkNumber(text, 67),
    reference: answerRef("tse-count"),
  },
  {
    id: "tse-rename",
    repo: "tse",
    kind: "refactor",
    prompt: "Rename `isTypeAnyType` from `packages/type-utils` to `isAnyType` in all packages.",
    check: (dir) => checkTseRename(dir),
    reference: patchRef("tse-rename"),
  },
  {
    id: "click-callers",
    repo: "click",
    kind: "find",
    prompt: `Which functions or methods call \`augment_usage_errors\`? Give qualified names. ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkNames(text, { required: ["Context.invoke", "Parameter.handle_parse_result"] }),
    reference: answerRef("click-callers"),
  },
  {
    id: "click-explain",
    repo: "click",
    kind: "explain",
    prompt: `When a required option is missing, which exception does click raise, and in which method? ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkMentions(text, [/\bmissingparameter\b/, /(?<![\w.])(?:parameter\.)?process_value\b/]),
    reference: answerRef("click-explain"),
  },
  {
    id: "click-rename",
    repo: "click",
    kind: "refactor",
    prompt: "Rename the method `Context.invoke` to `Context.run_command`, with all its callers.",
    check: (dir) => checkClickRename(dir),
    reference: patchRef("click-rename"),
  },
];

export const taskById = (id: string): Task => {
  const t = TASKS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown task ${id}; known: ${TASKS.map((x) => x.id).join(", ")}`);
  return t;
};
