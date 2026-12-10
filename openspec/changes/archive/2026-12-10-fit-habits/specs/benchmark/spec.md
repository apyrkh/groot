## MODIFIED Requirements

### Requirement: Usage scan counts
`bench/usage-scan.ts` SHALL scan local Claude Code transcripts and print counts only. It SHALL NOT print transcript text, prompts, file paths or project names (unless `--names` is given). For each project and in total it SHALL count:

- per groot command: calls; calls piped into `head`, `tail`, `rg` or `grep`; calls with `2>/dev/null`;
- groot share of TS/JS navigation, in total and per UTC day: read-like (groot `def`, `outline`, `at` against the Read tool and the shell reads `cat`, `sed -n`, `head`, `tail` on TS/JS files), search-like (groot `grep`, `refs`, `symbols` against `rg` and `grep`), check-like (`groot check` against `tsc` and typecheck scripts);
- "several matches" lists found in the result text of a groot call, and for each list the next 1 to 3 tool calls of the same agent, as one of: ran a command the list suggested; read or searched by hand (a read of a file named in the list, or a search for the name); nothing related;
- per groot command, the calls that name a file and are followed, in a later part of the same Bash call or within the next 1 to 3 tool calls of the same agent, by a read of the same file (the Read tool, `cat` or `sed -n`);
- whole-file reads of TS/JS files: `cat <file>`, the Read tool without `offset` and `limit`, and `sed -n 1,<N>p <file>`;
- range reads of a TS/JS file (`sed -n <a>,<b>p` with a > 1, `head -n`, `tail -n`, the Read tool with `offset`) that follow, within the next 1 to 3 tool calls of the same agent, a groot call whose result text names the same file;
- `rg` and `grep` calls whose pattern is one bare identifier and whose path is a folder or missing (a search for the uses of a symbol by hand);
- the duration of Bash calls that hold only groot commands (the time from the tool call to its result), as a median and a p90, labelled as an estimate.

A list SHALL be found by the text of the shell answer (`N matches for "<name>"; … run one:`). A "next call" SHALL be a tool call of the same transcript file (the main thread or one subagent), in order.

#### Scenario: A list and a fallback
- **WHEN** a groot call returns a "several matches" list and the next call is `rg` for the same name
- **THEN** the scan counts one list and one "read or searched by hand"

#### Scenario: A list and the suggested command
- **WHEN** the next call runs `groot def <name> <place>` with a place from the list
- **THEN** the scan counts one "ran a suggested command"

#### Scenario: Same-file read after outline
- **WHEN** `groot outline src/a.ts` is followed within 3 calls by `sed -n '10,40p' src/a.ts`
- **THEN** the scan counts one same-file read for `outline`

#### Scenario: Whole-file read
- **WHEN** a call runs `cat src/a.ts`, another uses the Read tool on `src/b.tsx` without a range, and a third runs `sed -n 1,400p src/c.ts`
- **THEN** the scan counts three whole-file reads

#### Scenario: Range read after a groot answer
- **WHEN** a groot call's result names `src/a.ts:40` and the next call runs `sed -n 30,60p src/a.ts`
- **THEN** the scan counts one range read after a groot answer

#### Scenario: Bare identifier over a folder
- **WHEN** a call runs `rg -n mergePath src` and another runs `rg "foo\(" src/a.ts`
- **THEN** the scan counts one bare-identifier search

#### Scenario: Output holds counts only
- **WHEN** the scan runs on a transcript whose commands hold file paths and prompts
- **THEN** no path, prompt or command text appears in the output
