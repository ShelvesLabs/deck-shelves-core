// The Data category's fields as the screens read them: a document without them reads their
// defaults.
import type { Doc } from "./values";

const MEGABYTE = 1024 * 1024;

/** The size of snapshots and backups past which the Data & Backup tab warns, in bytes. */
export function recoveryWarnBytes(doc: Doc): number {
  const given = doc.recoveryWarnMegabytes;
  const megabytes = typeof given === "number" && Number.isFinite(given) ? Math.round(given) : 200;
  return Math.min(2000, Math.max(50, megabytes)) * MEGABYTE;
}
