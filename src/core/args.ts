export type ArgType = "string" | "number" | "integer" | "boolean" | "string[]";

/** One argument of a tool. The JSON schema and validation both come from this. */
export interface ArgSpec {
  name: string;
  type: ArgType;
  required?: boolean;
  default?: unknown;
  min?: number;
  max?: number;
  enum?: readonly string[];
  description: string;
}

export interface JsonSchema {
  type: "object";
  properties: Record<string, Record<string, unknown>>;
  required?: string[];
  additionalProperties: false;
}

export function toJsonSchema(args: readonly ArgSpec[]): JsonSchema {
  const properties: JsonSchema["properties"] = {};
  const required: string[] = [];
  for (const a of args) {
    const p: Record<string, unknown> =
      a.type === "string[]" ? { type: "array", items: { type: "string" } } : { type: a.type };
    p.description = a.description;
    if (a.default !== undefined) p.default = a.default;
    // For arrays, min/max count items.
    if (a.min !== undefined) p[a.type === "string[]" ? "minItems" : "minimum"] = a.min;
    if (a.max !== undefined) p[a.type === "string[]" ? "maxItems" : "maximum"] = a.max;
    if (a.enum) p.enum = [...a.enum];
    properties[a.name] = p;
    if (a.required) required.push(a.name);
  }
  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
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
      else if (a.required)
        return { ok: false, error: `bad argument "${a.name}": expected ${a.type}` };
      continue;
    }
    if (!typeMatches(a.type, v)) {
      return { ok: false, error: `bad argument "${a.name}": expected ${a.type}` };
    }
    if (typeof v === "number") {
      if (a.min !== undefined && v < a.min) {
        return { ok: false, error: `bad argument "${a.name}": must be at least ${a.min}` };
      }
      if (a.max !== undefined && v > a.max) {
        return { ok: false, error: `bad argument "${a.name}": must be at most ${a.max}` };
      }
    }
    if (Array.isArray(v)) {
      if (a.min !== undefined && v.length < a.min) {
        return { ok: false, error: `bad argument "${a.name}": needs at least ${a.min} item(s)` };
      }
      if (a.max !== undefined && v.length > a.max) {
        return { ok: false, error: `bad argument "${a.name}": at most ${a.max} items` };
      }
    }
    if (a.enum && typeof v === "string" && !a.enum.includes(v)) {
      return { ok: false, error: `bad argument "${a.name}": must be one of ${a.enum.join(", ")}` };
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
  description: "Absolute or workspace-relative",
};

/** `body` of `lsp_definition` and `symbol_brief`: the definition's source. */
export const bodyArg: ArgSpec = {
  name: "body",
  type: "boolean",
  default: false,
  description: "Source of the definition, instead of Read",
};

/** The common input of the position tools (A2). Tools spread it into their own table. */
export const positionArgs: readonly ArgSpec[] = [
  fileArg,
  { name: "line", type: "number", required: true, min: 1, description: "1-based" },
  {
    name: "symbol",
    type: "string",
    description: "Name within ±3 lines. Required without column",
  },
  {
    name: "column",
    type: "number",
    min: 1,
    description: "1-based; overrides symbol",
  },
  {
    name: "occurrence",
    type: "number",
    min: 1,
    description: "Nth match on the line",
  },
];
