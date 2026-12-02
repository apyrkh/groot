import { describe, expect, test } from "bun:test";
import {
  answerLines,
  checkMentions,
  checkNames,
  checkNumber,
  lineName,
} from "../../bench/ab/checks/answer";
import { taskById } from "../../bench/ab/tasks";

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
