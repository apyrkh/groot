// The A/B tasks (design Decision 6): prompt, optional setup, automatic check, reference.
// Prompts state the goal like a user would and never name a tool.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CheckResult,
  checkMentions,
  checkNames,
  checkNumber,
  checkPaths,
} from "./checks/answer";
import {
  checkClickRename,
  checkHonoFix,
  checkHonoMoveUrl,
  checkHonoRename,
  checkTseRename,
  checkTseTypeNameRename,
  checkVueFixImports,
} from "./checks/scripts";
import { applyAndCommit, applyAndCommitAll, applyPatch, type Repo } from "./workspace";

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

/** From groot's references (`groot refs`) and a hand review (bench/ab/truth.ts); see ref/ and the design. */
const MOCKITO_ANSWER_CLASSES = [
  "ReporterTest",
  "DeepStubReturnsEnumJava11Test",
  "ReturnsDeepStubsConcurrentTest",
  "ReturnsGenericDeepStubsTest",
  "ReturnsOptionalMocksTest",
  "GenericArrayReturnTypeTest",
  "MocksSerializationTest",
  "ResetTest",
  "ClassCastExOnVerifyZeroInteractionsTest",
  "StubbingMocksThatAreConfiguredToReturnMocksTest",
  "DeepStubFailingWhenGenericNestedAsRawTypeTest",
  "DeepStubsAnswerFirstStubbingTest",
  "DeepStubsWronglyReportsSerializationProblemsTest",
  "ModellingDescriptiveMessagesTest",
  "CallingRealMethodTest",
  "CloningParameterTest",
  "DeepStubbingTest",
  "SmartNullsStubbingTest",
  "StubbingReturnsSelfTest",
  "StubbingWithDelegateTest",
  "ThreadLocalTest",
];
const HONO_STATIC_FILES = [
  "src/adapter/bun/serve-static.ts",
  "src/adapter/deno/serve-static.ts",
  "src/adapter/cloudflare-workers/serve-static.ts",
];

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
    id: "hono-move-url",
    repo: "hono",
    kind: "refactor",
    prompt:
      "Move `src/utils/url.ts` to a new folder: `src/http/url.ts`. Update everything that refers to it, so the project still builds, its tests pass and the published entry points still work.",
    check: (dir) => checkHonoMoveUrl(dir),
    reference: (dir) => {
      applyPatch(dir, ref("hono-move-url.patch"));
      return "";
    },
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
  {
    id: "hono-get-callers",
    repo: "hono",
    kind: "find",
    prompt: `Which functions in \`src/\` (not tests) call the \`get\` method of \`Context\` in \`src/context.ts\`? For a call inside a nested function, name the outer named function. ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkNames(text, {
        required: ["timing", "setMetric", "startTime", "endTime", "NONCE"],
      }),
    reference: answerRef("hono-get-callers"),
  },
  {
    id: "click-invoke-callers",
    repo: "click",
    kind: "find",
    prompt: `Which functions or methods in \`src/click\` call \`Context.invoke\`? Give qualified names (\`Class.method\`); for a call inside a nested function, name the outer function. ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkNames(text, {
        required: [
          "Context.forward",
          "Command.invoke",
          "Group.invoke",
          "make_pass_decorator",
          "pass_meta_key",
        ],
      }),
    reference: answerRef("click-invoke-callers"),
  },
  {
    id: "mockito-mock-answer",
    repo: "mockito",
    kind: "find",
    prompt: `Which test classes in \`mockito-core/src/test\` call \`Mockito.mock\` with a default answer, the overload \`mock(Class<T>, Answer)\`? Include calls through static imports; ignore the other \`mock\` overloads. Give the class names. ${ANSWER_LINE}`,
    check: (_dir, text) => checkNames(text, { required: MOCKITO_ANSWER_CLASSES }),
    reference: answerRef("mockito-mock-answer"),
  },
  {
    id: "tse-typename-rename",
    repo: "tse",
    kind: "refactor",
    prompt: "Rename `getTypeName` from `packages/type-utils` to `getTypeNameOf` in all packages.",
    check: (dir) => checkTseTypeNameRename(dir),
    reference: patchRef("tse-typename-rename"),
  },
  {
    id: "hono-static-callers",
    repo: "hono",
    kind: "find",
    prompt: `Which files in \`src/\` (not tests) call the \`serveStatic\` defined in \`src/middleware/serve-static/index.ts\`, under any name? ${ANSWER_LINE}`,
    check: (_dir, text) => checkPaths(text, HONO_STATIC_FILES),
    reference: answerRef("hono-static-callers"),
  },
  {
    // code-actions (D7 item 5): fix imports after a code move, in a repo with path aliases.
    // Historical: `lsp_fix_imports` was removed in v0.7 (`fix-imports-verdict`); the task stays as the record.
    id: "vue-fix-imports",
    repo: "vue",
    kind: "fix",
    prompt:
      "I moved the prop validation code (`validateProps` and the functions it uses) from `packages/runtime-core/src/componentProps.ts` to the new file `packages/runtime-core/src/componentPropsValidation.ts`, but I did not fix the imports. Fix the imports in both files so that `pnpm check` passes. Do not change any other code.",
    setup: (dir) =>
      applyAndCommitAll(dir, ref("vue-fix-imports.setup.patch"), "Move prop validation"),
    check: (dir) => checkVueFixImports(dir),
    reference: patchRef("vue-fix-imports"),
  },
  {
    // S13 code-map-spike (D8 item 4): exploration, "how does Y work" on a medium repo.
    id: "hono-request-flow",
    repo: "hono",
    kind: "explain",
    prompt: `In this repo, how does a request get from \`app.fetch\` to the route handler? Name the files and the functions or methods on the way, in order. Do not change any code. ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkMentions(text, [
        /hono-base\.ts/,
        /\bdispatch\b/,
        /\bmatch\b/,
        /\bcompose\b/,
        /\bcontext\b/,
      ]),
    reference: answerRef("hono-request-flow"),
  },
  {
    // S13 code-map-spike (D8 item 4): exploration, "which files would I change to add Y" in a monorepo.
    id: "tse-parser-option",
    repo: "tse",
    kind: "explain",
    prompt: `I want to add a new boolean option to the parser options of typescript-eslint, read by typescript-estree when it parses a file. Which files would I change, and which types or functions in them? Do not change any code. ${ANSWER_LINE}`,
    check: (_dir, text) =>
      checkMentions(text, [
        /packages\/types\/src\/parser-options\.ts/,
        /packages\/typescript-estree\/src\/parser-options\.ts/,
        /parsesettings\/index\.ts/,
        /parsesettings\/createparsesettings\.ts/,
        /\bparseroptions\b/,
        /\b(?:parseoptions|parseandgenerateservicesoptions|tsestreeoptions)\b/,
      ]),
    reference: answerRef("tse-parser-option"),
  },
];

export const taskById = (id: string): Task => {
  const t = TASKS.find((x) => x.id === id);
  if (!t) throw new Error(`unknown task ${id}; known: ${TASKS.map((x) => x.id).join(", ")}`);
  return t;
};
