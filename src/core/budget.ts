/**
 * What one command may load. Large values: the process ends after the command, so nothing it
 * loads stays in memory. The one set of limits, given to each step that needs one.
 */
export const LOAD = {
  /** Open documents per server. */
  maxDocs: 200,
  /** Projects opened by one workspace-wide search. */
  warmProjects: 100,
  /** Files opened by one dependents step. */
  dependentFiles: 100,
};
