/**
 * What one call may load: open documents per server, projects opened by one workspace-wide
 * search, files opened by the dependents step. The long-lived values hold memory down for a
 * process that lives for hours (repeat calls load the rest). A one-shot shell process exits
 * after one call, so it uses larger ones.
 */
export interface LoadBudget {
  maxDocs: number;
  warmProjects: number;
  dependentFiles: number;
}

/** The budget of a long-lived core (no front end runs one). */
export const SERVER_LOAD: LoadBudget = { maxDocs: 50, warmProjects: 16, dependentFiles: 12 };

/** The shell command's budget: one process, one call. */
export const SHELL_LOAD: LoadBudget = { maxDocs: 200, warmProjects: 100, dependentFiles: 100 };
