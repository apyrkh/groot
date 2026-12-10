## REMOVED Requirements

### Requirement: Start from the package bin
**Reason**: The MCP server is removed (owner, 2026-12-10). The package has one bin, `groot`.
**Migration**: Run the `groot` command in a shell (shell-command "Installation").

### Requirement: Stdout is reserved for MCP
**Reason**: No MCP JSON-RPC any more. stdout carries the answer of the command.
**Migration**: The console guard moves to shell-command "Console output stays off stdout".

### Requirement: Logger with levels
**Reason**: The logger is no longer part of an MCP process.
**Migration**: Moved to shell-command "Logs".

### Requirement: Runtime adapter
**Reason**: The adapter is not part of the MCP server.
**Migration**: Moved to project-tooling "Runtime adapter".

### Requirement: Clean shutdown
**Reason**: No process that waits for stdin to close.
**Migration**: The shell command stops its servers after the answer (shell-command "Exit after the answer").

### Requirement: Workspace root from the front-end
**Reason**: No MCP `roots`. The shell command uses its working directory (shell-command "Commands").
**Migration**: Run `groot` in the folder to work in.

### Requirement: Tool schema budget
**Reason**: No tool list.
**Migration**: None. The instructions block keeps its token budget (agent-guide "Block budget").

### Requirement: Two tools
**Reason**: No MCP tools.
**Migration**: `groot <command>` in a shell; `groot status` in place of `groot_status`.

### Requirement: Command line splitting
**Reason**: The shell splits the command line.
**Migration**: None.

### Requirement: Result mapping
**Reason**: No MCP result.
**Migration**: stdout, stderr and the exit code of the `groot` command (shell-command "Output and exit codes").

### Requirement: Writes through the one tool
**Reason**: No MCP tool.
**Migration**: `groot rename` and `groot mv` in a shell, `--dry-run` to preview.

### Requirement: Same answer as the shell command
**Reason**: One transport is left, so there is nothing to compare.
**Migration**: None.

### Requirement: Server instructions
**Reason**: No `initialize` result.
**Migration**: `groot instructions` prints the block for AGENTS.md or CLAUDE.md.
