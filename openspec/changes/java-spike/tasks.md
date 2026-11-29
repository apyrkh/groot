## Handover

- Status: proposal artifacts written. Branch `java-spike`. Next: roadmap edit (C9), then installs.

## 1. Roadmap
- [ ] 1.1 Add C9 to `docs/project-context.md` and set the top line to "Current build order: C9"

## 2. Setup
- [ ] 2.1 Install openjdk@25 and jdtls; download the Oracle vsix into `spikes/.cache/`; record versions
- [ ] 2.2 Pick and pin a public Java multi-module repo; clone and build it; write the local Java 25 fixture

## 3. Script
- [ ] 3.1 Write `spikes/s7-java.ts` with `--anon`; add README run steps
- [ ] 3.2 Smoke test on the fixture

## 4. Run
- [ ] 4.1 Measure both servers; save `spikes/results/s7-*.json`
- [ ] 4.2 Check correctness samples by hand

## 5. Record
- [ ] 5.1 Write the S7 block into C3 and the results into `design.md`, with recommendation
- [ ] 5.2 `bun run check`, diff scan for local paths and emails, `git diff --stat main -- src README.md` empty
