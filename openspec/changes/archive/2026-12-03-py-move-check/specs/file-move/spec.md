## ADDED Requirements

### Requirement: Python move to another folder is right or refused with the real reason
When a Python file is moved to another folder, `lsp_move_file` SHALL either apply the import edits that the Python language server returned and that leave the importers resolving to the new module, or refuse and write nothing. It SHALL never write an edit that the spike has shown to be wrong for this kind of move. A refusal SHALL name the server, give one official link, and say whether the server does not support the move or the move is outside what groot can ask of it, in one line. The tool and core code SHALL hold no Python rule for this; the decision lives in the Python engine.

#### Scenario: Server gives right edits
- **WHEN** a Python file is moved to another folder, and the server (as found by the spike) returns edits that update absolute, `from pkg import mod` and relative importers
- **THEN** the edits are applied, `lsp_diagnostics` on the importers is clean, and the mentions list names what the server left

#### Scenario: Server cannot do it
- **WHEN** a Python file is moved to another folder and the server is known to return wrong edits
- **THEN** the result is an error that names the server and says the server cannot update imports for a move to another folder (its edit renames only the last module name), and no file changes
