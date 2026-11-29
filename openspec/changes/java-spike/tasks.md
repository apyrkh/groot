## Handover

- Branch `java-spike`. All work is done and committed except the final push steps, which are not allowed here (no archive, push, PR or merge).
- Results: C3 "Spike S7" in `docs/project-context.md` and `design.md` Results. Raw: `spikes/results/s7-*.json`. Recommendation: jdtls default, Oracle not in the first `java-provider`; the user decides.
- Re-run: `spikes/README.md` (S7). Run on a private repo: `bun spikes/s7-java.ts all --repo <path> --anon --runs 3`.
- Left for the user: the private-repo run, Gradle (untested), Oracle on built modules.

## 1. Roadmap
- [x] 1.1 Add C9 to `docs/project-context.md` and set the top line to "Current build order: C9"

## 2. Setup
- [x] 2.1 Install openjdk@25 and jdtls; download the Oracle vsix into `spikes/.cache/`; record versions
- [x] 2.2 Pick and pin a public Java multi-module repo; clone and build it; write the local Java 25 fixture

## 3. Script
- [x] 3.1 Write `spikes/s7-java.ts` with `--anon`; add README run steps
- [x] 3.2 Smoke test on the fixture

## 4. Run
- [x] 4.1 Measure both servers; save `spikes/results/s7-*.json`
- [x] 4.2 Check correctness samples by hand

- [x] 4.3 Run `s7-extras.ts` (readiness timeline, warm start, data dir, file watching, server requests, jdt:// URIs, rename resource ops, roots, dependents) and record the 9 answers

## 5. Record
- [x] 5.1 Write the S7 block into C3 and the results into `design.md`, with recommendation
- [x] 5.2 `bun run check`, diff scan for local paths and emails, `git diff --stat main -- src README.md` empty
