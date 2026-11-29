## Why

C9 plans a Java `LanguageProvider` after v0.2. Which Java language server to use is unknown: jdtls (Eclipse) and Oracle's NetBeans-based server (oracle/javavscode) have not been measured for groot's needs (start time, memory, readiness signal, capabilities, correctness on a multi-module repo, Java 25 support). `java-spike` is spike S7, the first item of C9.

## What Changes

- Add the C9 section to `docs/project-context.md` (build order: `java-spike`, `java-provider`) and set the top line to "Current build order: C9".
- Add `spikes/s7-java.ts`: measures jdtls and the Oracle server by the S1/S4 method on a pinned public Java multi-module repo and on a small local Java 25 fixture.
- The script also runs on any repo path given by the user, with an anonymous output mode (numbers and counts only).
- Commit raw results as `spikes/results/s7-*.json` (paths redacted).
- Write "Spike S7 result" into C3, with a recommended default engine and a proposed scope rule for `java-provider`. The decision stays with the user.

## Capabilities

### New Capabilities

### Modified Capabilities
- `engine-spikes`: S7 results go into C3; a spike script that the user runs on a private repo must have an anonymous output mode.

## Impact

- New: `spikes/s7-java.ts`, `spikes/lib/` additions if needed, `spikes/fixtures/java25/`, `spikes/results/s7-*.json`, README run steps.
- Changed: `docs/project-context.md` (top line, C3, new C9).
- No change to `src/`, the README, root dependencies, CI or `npm pack`.
- Installs (approved by the user): `openjdk@25` and `jdtls` through brew, Oracle's server vsix into `spikes/.cache/`. No sudo, no publishing.
