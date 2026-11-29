## Context

- A4 proposes `typescript-language-server` (ts-ls) as default and keeps `vtsls` as opt-in. A7 lists S1–S3. A8 item 2 says: scripts in `spikes/`, results written into A4/A7, and a change of default engine goes to the user.
- The repo has a root `package.json` with `files: ["dist"]`, so a new top-level `spikes/` folder is not packed. `biome.json` and `tsconfig.json` only cover `src`, `test` and `scripts`, so spikes are outside `bun run check`.
- The root devDependency is `typescript@^7`. The engines need TS 6, so spikes use their own install.

## Goals / Non-Goals

**Goals:**
- Answer S1, S2, S3 with measured numbers and a clear decision for each.
- Hand `lsp-core` concrete facts: engine quirks, readiness signals, runtime-adapter pitfalls.
- Keep everything reproducible and out of the shipped package.

**Non-Goals:**
- No code in `src/`. No `LspClient`, `Engine` or adapter implementation. The spike client is throwaway.
- No tuning of the shipped A5 text beyond recording recommendations.
- No tsgo or TS 7 engine work (planned for v0.3). TS 7 is only checked as far as the A4 caveat needs.
- No third engine, no other languages.

## Decisions

### Layout and install
- `spikes/README.md` (commands, pinned repos), `spikes/lib/` (mini LSP client, recorder), `spikes/s1-engine-bakeoff.ts`, `spikes/s2-readiness.ts`, `spikes/s3-runtime-parity.ts`, `spikes/results/*.json`.
- `spikes/package.json` is private and has its own `bun.lock`. It pins `typescript-language-server`, `@vtsls/language-server`, `typescript@6`, and `typescript@7` (via an npm alias) only for the caveat check. Install with `bun install --cwd spikes`.
- Cloned repos and any temp installs go to `spikes/.cache/` (gitignored).
- Proof that the package is unaffected: save `npm pack --dry-run --json` file lists before and after, and compare them.

### S1 — Engine bake-off
- **Question:** Is ts-ls still the right default, or does vtsls do clearly better on real repos?
- **Repos:** two real public repos, pinned by SHA. Repo A: single package, a few hundred TS files, local `typescript` dependency. Repo B: a monorepo whose tsconfigs use project `references`, with imports across packages. Candidates are checked and chosen in the first task, and the choice is written to `spikes/README.md`.
- **Ground truth:** for each repo, pick 3 symbols (one used only in its package, two used across packages). Compute the expected reference set with a small script on the TS compiler API, and the expected rename result by applying the edits and running `tsc -b --noEmit` for new errors.
- **Method per engine (ts-ls, vtsls), 5 cold runs each, same machine, nothing else heavy running:**
  - Cold start: time from process spawn to the first correct `definition` answer.
  - RSS: sum of the server process tree via `ps`, taken after the first answer and after references + rename.
  - Correctness: `references` and `rename` edit set compared with ground truth, including across packages.
  - Workspace TS: ts-ls reports `$/typescriptVersion` with source `workspace`; vtsls with `autoUseWorkspaceTsdk` uses the workspace TS.
  - Package size: unpacked size of each engine and its dependencies, with and without `typescript@6`.
  - TS 7 caveat: with `typescript@7` in the workspace, record what each engine does, and check that pointing `tsserver.path` at the bundled TS 6 works.
- **Decision criteria:**
  - Keep ts-ls if it matches ground truth on every check, **and** vtsls does not give both ≥30% faster median cold start on repo B and no worse correctness.
  - Flip candidate if ts-ls misses any reference or rename edit that vtsls gets right, or fails to run in the workspace.
  - RSS and size are reported, not decisive, unless one engine is more than 2x the other. Then it is called out for the user.
  - Package size: record the total. If ts-ls plus `typescript@6` is over 100 MB unpacked, call it out as a risk for `release-v0-1`.
- **Stop rule:** a flip candidate is not applied. Stop and ask the user with the numbers and a recommendation.
- **Written to:** A4 ("Spike S1 result" paragraph with numbers) and A7 S1.

### S2 — Readiness signals
- **Question:** Which messages does each engine really send during warm-up, and does the A5 cold-start algorithm give a correct answer instead of a false empty one?
- **Method:** reuse the S1 repos and engines. The spike client declares `window.workDoneProgress` and logs every server message with a monotonic timestamp: `$/progress` begin/report/end, `publishDiagnostics`, `$/typescriptVersion`, `window/logMessage`. It also polls `definition` and `references` every 50 ms after `didOpen` to find when answers first become correct.
- **Cases:** 10 cold runs per engine per repo. In repo B, also query a file in a package that was not opened first, to see if each project loads on demand.
- **Algorithm test:** implement the A5 wait (first of `publishDiagnostics` for the URI, `$/progress` end, 15 s cap) plus retry with backoff, in the spike only. Count false empty or incomplete answers, and the extra delay from retries.
- **Decision criteria:**
  - A5 holds if there are 0 silent wrong answers in all runs. A wrong answer means empty or missing references where ground truth is not empty.
  - If not, record which signal is late or missing, and give a concrete change (for example, a quiet period, per-project warm-up, a different backoff).
  - Record the real warm-up time per engine and repo. These numbers set the "warming up" message and the 15 s cap.
- **Written to:** A7 S2 (signal table per engine, numbers, recommended A5 changes). A5 text itself is not edited here; `lsp-core` applies the recommendations.

### S3 — Runtime parity
- **Question:** Does stdio framing (Content-Length) behave the same with `Bun.spawn` and `node:child_process`, including under load?
- **Method:** one framing reader/writer, two spawn backends. Run against (a) a tiny echo server script that replays what it receives, and (b) the real ts-ls.
- **Matrix:** Bun.spawn under Bun, node:child_process under Node, and node:child_process under Bun (to see if the Node path is enough for both).
- **Load cases:** `didChange` payloads of 1 KB, 64 KB, 1 MB and 10 MB; 200 requests in flight; messages split at awkward points (inside the header, and inside a multi-byte UTF-8 character); a server that writes a lot to stderr; clean shutdown and kill with no zombie.
- **Decision criteria:**
  - Pass if every case gives the same message sequence byte for byte on all backends, over 20 runs, with no hang, loss or reordering.
  - Any difference is recorded with a workaround for the runtime adapter (for example, a single backend, or explicit backpressure handling).
  - Latency is reported; a gap of more than 2x on the same payload is called out.
- **Written to:** A7 S3, with a short "adapter notes" list for `lsp-core`.

### Decisions without the user

- Spike scripts get their own `spikes/package.json` and lockfile. Nothing is added to the root `package.json`, so the shipped package cannot change.
- Cloned repos and installs live in gitignored `spikes/.cache/`, not in a temp dir outside the repo, so runs can be rerun and inspected.
- Spikes are plain TypeScript run with Bun (S3 also with Node). They are not part of `bun run check` or CI.
- The two real repos are chosen during the work, pinned by SHA, and named in `spikes/README.md`. If no suitable monorepo with project references is found, this is a stop-and-ask, not a silent swap to a synthetic one.
- Numeric thresholds (≥30% cold-start gain, 2x RSS or latency gap, 100 MB size flag, 5 and 10 and 20 run counts) are my choices. They are decision aids, not locked values.
- S1 may also run the TS 7 caveat check, because A4's v0.1 rule depends on it. Nothing else about TS 7 is explored.
- Results go to A4 and A7 only. A5 recommendations from S2 are recorded as text in A7. A5 and §1 are not edited, including the "(proposed, confirmed by spike S1)" wording.
- Raw results are committed as JSON in `spikes/results/`, so the numbers can be checked.
- **Repos (chosen):** `honojs/hono` @ `717dc17c` (single package, 293 TS files, `typescript@6.0.3`, tsconfig solution with references for build and spec) and `typescript-eslint/typescript-eslint` @ `90497319` (pnpm monorepo, project references between about 19 packages). Full SHAs are in `spikes/README.md`. Installed with the repo's own pnpm version, `--ignore-scripts`.
- **Symbols:** hono `compose`, `HonoRequest`, `parseBody` (local); typescript-eslint `getParserServices` and `isTypeAnyType` (cross-package) and `getStaticStringValue` (package-local).
- **Ground truth:** one whole-repo TS program with symbol identity, not `tsc -b`. Rename is checked as "edit set equals reference set" instead of applying edits and running `tsc -b`. JSDoc `{@link}` mentions are not in ground truth; they are counted separately.
- **Extra spikes beyond the plan:** `s1-crosspackage.ts` (why cross-package references are incomplete) and `s2-variants.ts` (test of the recommended A5 change). Both only add evidence; they do not change scope.
- **Same TS 7 check on TS 7.0.2** via the `typescript7` alias, copied into a tiny workspace `node_modules/typescript`.
- **S2 poll rule:** if references never match ground truth, the poll stops after the count has been stable for 5 s and records a plateau, so a server limit does not cost 90 s per run.
- **Spikes are outside `bun run check`** without any config change: biome only includes `src`, `test`, `scripts` and root `*.json`, and root `tsconfig.json` only includes `src` and `test`. `spikes/tsconfig.json` exists for editors only.
- **Baseline pack list** is taken from a `main` worktree after `bun build`, with `--ignore-scripts`, saved as `spikes/results/npm-pack-baseline.json` (paths only).
- **Result:** S1 confirms ts-ls (no flip criterion met), so no stop. A4 got the result; §1 and A5 are not edited.

## Risks / Trade-offs

- Timing results depend on the machine and cache state. Mitigation: median of several runs, record machine and versions, clear the TS cache between cold runs.
- Real repos can change or disappear. Mitigation: pin SHAs; results JSON keeps the numbers.
- vtsls headless setup needs `workspace/configuration` answers. The spike client must answer them; a wrong answer could make vtsls look worse. Mitigation: use its documented defaults and note the config used.
- The spike client is not the production client. Differences in capabilities declared could change signals. Mitigation: declare the same capabilities `lsp-core` plans to use, and list them in the results.
- Network is needed for clones and installs.
