import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  answerLines,
  checkMentions,
  checkNames,
  checkNumber,
  checkPaths,
  lineName,
} from "../../bench/ab/checks/answer";
import { refDir, taskById } from "../../bench/ab/tasks";

const check = (id: string, text: string) => taskById(id).check("", text);

describe("answerLines and lineName", () => {
  test("reads the last ANSWER block", () => {
    expect(answerLines("ANSWER: a\nlater\n**ANSWER:**\n- b\n\n```\nc\n```")).toEqual(["- b", "c"]);
    expect(answerLines("no block")).toBeNull();
  });

  test("names from list lines", () => {
    expect(lineName("- `basePath` (src/hono-base.ts:271)")).toBe("basepath");
    expect(lineName("1. **this.#addRoute()**")).toBe("addroute");
    expect(lineName("src/hono-base.ts: HonoBase#addRoute")).toBe("honobase.addroute");
    expect(lineName("HonoBase.#addRoute")).toBe("honobase.addroute");
    expect(lineName("HonoBase.prototype.#addRoute")).toBe("honobase.prototype.addroute");
    expect(lineName("`Context.invoke` in src/click/core.py")).toBe("context.invoke");
    expect(lineName("---")).toBeNull();
  });
});

describe("hono-callers", () => {
  const ok = "ANSWER:\n- basePath\n- mount\n- #addRoute\n- request";
  test("expected answer passes, in any order and form", () => {
    expect(check("hono-callers", ok).pass).toBe(true);
    expect(
      check(
        "hono-callers",
        "x\nANSWER:\nHono.request (src/hono-base.ts:530)\nthis.#addRoute\nMOUNT\nbasePath()\nmergePath",
      ).pass,
    ).toBe(true);
    expect(
      check("hono-callers", "ANSWER:\nHono.request\nHono.mount\nHono.basePath\nHonoBase.#addRoute")
        .pass,
    ).toBe(true);
  });
  test("an extra name fails", () => {
    expect(check("hono-callers", `${ok}\n- fetch`)).toEqual({
      pass: false,
      reason: "extra name: fetch",
    });
  });
  test("a src/client/ path fails", () => {
    expect(check("hono-callers", `${ok}\n- request (src/client/client.ts)`).pass).toBe(false);
  });
  test("a missing name or block fails", () => {
    expect(check("hono-callers", "ANSWER:\nbasePath\nmount\nrequest").reason).toBe(
      "missing: addroute",
    );
    expect(check("hono-callers", "").pass).toBe(false);
  });
});

describe("tse-count", () => {
  test("67 passes, 66 fails", () => {
    expect(check("tse-count", "ANSWER:\n67").pass).toBe(true);
    expect(check("tse-count", "ANSWER: 67 files")).toEqual({ pass: true, reason: "ok" });
    expect(check("tse-count", "ANSWER:\n66")).toEqual({ pass: false, reason: "got 66, want 67" });
    expect(check("tse-count", "ANSWER:\n1. 67 files").pass).toBe(true);
    expect(check("tse-count", "ANSWER:\n- 67").pass).toBe(true);
    expect(checkNumber("none", 1).pass).toBe(false);
  });
});

describe("click answers", () => {
  test("click-callers needs qualified names", () => {
    expect(
      check("click-callers", "ANSWER:\n- `Context.invoke`\n- `Parameter.handle_parse_result`").pass,
    ).toBe(true);
    expect(check("click-callers", "ANSWER:\ninvoke\nhandle_parse_result").pass).toBe(false);
    expect(
      check("click-callers", "ANSWER:\nContext.invoke\nParameter.handle_parse_result\nmain").pass,
    ).toBe(false);
  });

  test("click-explain names the exception and the method", () => {
    expect(
      check("click-explain", "ANSWER:\n`MissingParameter`\n`Parameter.process_value`").pass,
    ).toBe(true);
    expect(check("click-explain", "ANSWER:\nMissingParameter\nprocess_value").pass).toBe(true);
    expect(check("click-explain", "ANSWER:\nMissingParameter\nOption.process_value").pass).toBe(
      false,
    );
    expect(check("click-explain", "ANSWER:\nUsageError\nParameter.process_value").pass).toBe(false);
  });

  test("generic matchers", () => {
    expect(checkNames("ANSWER:\na.b\nc", { required: ["b", "c"] }).pass).toBe(true);
    expect(checkMentions("nothing", [/x/]).pass).toBe(false);
  });
});

describe("noisy tasks", () => {
  test("checkPaths needs the exact set", () => {
    const want = ["src/a.ts", "src/b/c.ts"];
    expect(checkPaths("ANSWER:\n- `./src/a.ts`\n- src/b/c.ts:12", want).pass).toBe(true);
    expect(checkPaths("ANSWER:\nsrc/a.ts", want).reason).toBe("missing: src/b/c.ts");
    expect(checkPaths("ANSWER:\nsrc/a.ts\nsrc/b/c.ts\nsrc/d.ts", want).reason).toBe(
      "extra path: src/d.ts",
    );
    expect(checkPaths("src/a.ts", want).pass).toBe(false);
    // Prose with a slash is not a path; an absolute path into the copy is read as repo-relative.
    expect(checkPaths("ANSWER:\n/tmp/ab-x/src/a.ts\nsrc/b/c.ts and/or N/A", want).pass).toBe(true);
  });

  test("hono-get-callers is the five functions, nothing more", () => {
    const ok = "ANSWER:\ntiming\nsetMetric\nstartTime\nendTime\nNONCE";
    expect(check("hono-get-callers", ok).pass).toBe(true);
    expect(check("hono-get-callers", `${ok}\nmetrics`).pass).toBe(false);
    expect(check("hono-get-callers", "ANSWER:\ntiming\nstartTime\nendTime\nNONCE").pass).toBe(
      false,
    );
  });

  test("click-invoke-callers rejects Command.main", () => {
    const ok =
      "ANSWER:\nContext.forward\nCommand.invoke\nGroup.invoke\nmake_pass_decorator\npass_meta_key";
    expect(check("click-invoke-callers", ok).pass).toBe(true);
    expect(check("click-invoke-callers", `${ok}\nCommand.main`).pass).toBe(false);
  });

  test("mockito-mock-answer takes class names, with or without .java", () => {
    const names = readFileSync(join(refDir, "mockito-mock-answer.answer.txt"), "utf8");
    expect(check("mockito-mock-answer", names).pass).toBe(true);
    const files = names.replace(/^(\w+Test)$/gm, "$1.java");
    expect(check("mockito-mock-answer", files).pass).toBe(true);
    const withLines = names.replace(/^(\w+Test)$/gm, "$1.java:42");
    expect(check("mockito-mock-answer", withLines).pass).toBe(true);
    expect(check("mockito-mock-answer", `${names}DeepStubReturnsEnumJava21Test\n`).pass).toBe(
      false,
    );
    expect(check("mockito-mock-answer", names.replace("ResetTest\n", "")).pass).toBe(false);
  });

  test("hono-static-callers is a path set", () => {
    const ref = readFileSync(join(refDir, "hono-static-callers.answer.txt"), "utf8");
    expect(check("hono-static-callers", ref).pass).toBe(true);
    expect(check("hono-static-callers", `${ref}src/adapter/bun/index.ts\n`).pass).toBe(false);
  });
});
