// Pinned real repos and the symbols used for ground truth. Clone dir: spikes/.cache/<id>.
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";

// Real path: .cache may be a link to another checkout's clones, and servers answer with real paths.
const cacheLink = join(import.meta.dirname, ".cache");
export const CACHE = existsSync(cacheLink) ? realpathSync(cacheLink) : cacheLink;

export interface RepoSpec {
  id: string;
  url: string;
  sha: string;
  pnpm: string; // pnpm version used for install (repo's packageManager)
  /** Files to open first for the cold-start test: where the query is made. */
  symbols: { name: string; file: string; note: string }[];
}

export const REPOS: Record<string, RepoSpec> = {
  hono: {
    id: "hono",
    url: "https://github.com/honojs/hono",
    sha: "717dc17cb80bff270ddc557614fe3c3e1b916a1f",
    pnpm: "12.6.0",
    symbols: [
      { name: "compose", file: "src/compose.ts", note: "local" },
      { name: "HonoRequest", file: "src/request.ts", note: "local" },
      { name: "parseBody", file: "src/utils/body.ts", note: "local" },
    ],
  },
  tse: {
    id: "tse",
    url: "https://github.com/typescript-eslint/typescript-eslint",
    sha: "904973196321a8b480ae4da7414c7dfbd2dbc9ac",
    pnpm: "12.22.0",
    symbols: [
      { name: "getParserServices", file: "packages/utils/src/eslint-utils/getParserServices.ts", note: "cross-package" },
      { name: "isTypeAnyType", file: "packages/type-utils/src/predicates.ts", note: "cross-package" },
      { name: "getStaticStringValue", file: "packages/eslint-plugin/src/util/getStaticStringValue.ts", note: "package-local" },
    ],
  },
};

export const repoDir = (id: string) => join(CACHE, id);
