export type ArgType = "string" | "number" | "integer" | "boolean" | "string[]";

/** One argument of a core operation: validation comes from this. An agent never sees it. */
export interface ArgSpec {
  name: string;
  type: ArgType;
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  enum?: readonly string[];
  /** The shell flag of this argument (without `--`): errors name it as the user typed it. */
  flag?: string;
}

export type ValidationResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string };

function typeMatches(type: ArgType, v: unknown): boolean {
  switch (type) {
    case "string":
      return typeof v === "string";
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
      return typeof v === "number" && Number.isInteger(v);
    case "boolean":
      return typeof v === "boolean";
    case "string[]":
      return Array.isArray(v) && v.every((x) => typeof x === "string");
  }
}

const label = (a: ArgSpec) => (a.flag ? `--${a.flag}` : `bad argument "${a.name}"`);

/** Checks `raw` against the spec and fills defaults. Errors are one line. */
export function validateArgs(args: readonly ArgSpec[], raw: unknown): ValidationResult {
  const input = raw === undefined || raw === null ? {} : raw;
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "bad arguments: expected an object" };
  }
  const given = input as Record<string, unknown>;
  const known = new Set(args.map((a) => a.name));
  for (const k of Object.keys(given)) {
    if (!known.has(k)) return { ok: false, error: `unknown argument "${k}"` };
  }
  const value: Record<string, unknown> = {};
  for (const a of args) {
    const v = given[a.name];
    if (v === undefined || v === null) {
      if (a.default !== undefined) value[a.name] = a.default;
      else if (a.required) return { ok: false, error: `${label(a)}: expected ${a.type}` };
      continue;
    }
    if (!typeMatches(a.type, v)) {
      return { ok: false, error: `${label(a)}: expected ${a.type}` };
    }
    if (typeof v === "number") {
      const low = a.min !== undefined && v < a.min;
      const high = a.max !== undefined && v > a.max;
      if (low || high) {
        const range =
          a.min !== undefined && a.max !== undefined
            ? `from ${a.min} to ${a.max}`
            : low
              ? `at least ${a.min}`
              : `at most ${a.max}`;
        return { ok: false, error: `${label(a)}: must be ${range}` };
      }
    }
    if (Array.isArray(v)) {
      if (a.min !== undefined && v.length < a.min) {
        return { ok: false, error: `${label(a)}: needs at least ${a.min} item(s)` };
      }
      if (a.max !== undefined && v.length > a.max) {
        return { ok: false, error: `${label(a)}: at most ${a.max} items` };
      }
    }
    if (a.enum && typeof v === "string" && !a.enum.includes(v)) {
      return { ok: false, error: `${label(a)}: must be one of ${a.enum.join(", ")}` };
    }
    value[a.name] = v;
  }
  return { ok: true, value };
}

/** The `file` input shared by the position tools. */
export const fileArg: ArgSpec = {
  name: "file",
  type: "string",
  required: true,
};

/** `body` of `lsp_definition` and `symbol_brief`: the definition's source. */
export const bodyArg: ArgSpec = {
  name: "body",
  type: "boolean",
  default: false,
};

/** The common input of the position tools (A2). Tools spread it into their own table. */
export const positionArgs: readonly ArgSpec[] = [
  fileArg,
  { name: "line", type: "number", required: true, min: 1 },
  {
    name: "symbol",
    type: "string",
  },
  {
    name: "column",
    type: "number",
    min: 1,
  },
];
