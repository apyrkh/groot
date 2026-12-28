// What a shell call gets from its host, and what it prints.

import type { ToolCore, ToolResult } from "../core/tool-core";
import type { LockInput, LockResult } from "../core/write-lock";
import type { GrepFiles } from "./grep-host";

/** What one shell call prints, and its exit code. */
export interface ShellOutput {
  stdout: string;
  /**
   * Error lines without the `groot: ` prefix (see `stderrText`), or empty: the one or two lines
   * of an error, for each failed argument of a call with several.
   */
  stderr: string;
  code: number;
}

export interface ShellDeps {
  core: Pick<ToolCore, "run">;
  /** The working directory of the call. */
  cwd: string;
  /** The package version, for `--version`. */
  version: string;
  exists(path: string): Promise<boolean>;
  readText(path: string): Promise<string | undefined>;
  /**
   * The characters that can be part of a name in `file`, as the body of a regex character
   * class (`LanguageProvider.identifierChars`); undefined when the language has no rule.
   */
  identifierChars?(file: string): string | undefined;
  /** True when the path is an existing file (not a folder); `exists` when not given. */
  isFile?(path: string): Promise<boolean>;
  /** Realpath of a path; the path itself when it cannot be resolved. */
  realpath(path: string): Promise<string>;
  /** The home folder (a real path): project files there and above say nothing about a project. */
  home?: string;
  /** The files for `groot grep`; the command fails without it. */
  grep?: GrepFiles;
  /** Takes the lock of a root for a command that writes; without it nothing is locked. */
  writeLock?(input: Omit<LockInput, "runtime">): Promise<LockResult>;
  /** See `Runtime.onSignal`; used by the commands that write. */
  onSignal?(cb: (exitCode: number) => void): void;
}

export const fail = (stderr: string): ShellOutput => ({ stdout: "", stderr, code: 1 });

/** Exit code when a name matches several symbols: the ready commands are on stdout. */
export const AMBIGUOUS_EXIT = 2;

export const answer = (stdout: string): ShellOutput => ({
  stdout: stdout.endsWith("\n") ? stdout : `${stdout}\n`,
  stderr: "",
  code: 0,
});

/** The answer with note lines after it; an error stays as it is. */
export const withNotes = (out: ShellOutput, notes: readonly string[]): ShellOutput =>
  out.stdout === "" || notes.length === 0
    ? out
    : { ...out, stdout: `${out.stdout}${notes.join("\n")}\n` };

/** An answer of the core as the shell prints it: the text, or the one or two lines of an error. */
export function print(res: ToolResult): ShellOutput {
  return res.isError ? fail(res.text.trim() || "error") : answer(res.text);
}
