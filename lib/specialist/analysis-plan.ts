/**
 * Plan constants shared by the server and the client. Keep this module free
 * of database imports so the analysis panel can bundle it without pulling
 * Node-only packages (pg) into the browser.
 */
export type AnalysisPlan = "free" | "pro";

export const FREE_ANALYSIS_CREDITS = 3;
export const FREE_ANALYSIS_RESET_MS = 24 * 60 * 60 * 1000;

/** Free analyses are slower; pro accounts are unlimited and faster. */
export const ANALYSIS_DELAY_MS = {
  free: 30_000,
  pro: 8_000,
} as const;