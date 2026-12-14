// The problem report: the diagnostics as text, without any account id, in the address of the
// edition's report form, and the log for the clipboard. Labels stay in English so every report
// reads the same.
import type { LogEntry } from "./log";

export type ReportKind = "bug" | "enhancement" | "feature";

const TEMPLATES: Readonly<Record<ReportKind, string>> = {
  bug: "bug_report.yml",
  enhancement: "feature_request.yml",
  feature: "feature_request.yml",
};

// A bug's title is the reporter's own.
const TITLES: Readonly<Record<ReportKind, string>> = {
  bug: "",
  enhancement: "[ENHANCEMENT] ",
  feature: "[FEATURE] ",
};

// A long address opens nothing in some browsers, so the full log goes to the clipboard instead.
const CONTEXT_LENGTH = 1800;
const LOG_BUDGET = 6000;
const ACCOUNT_ID = /7656119\d{10}/g;

export const withoutAccountIds = (text: string) => text.replace(ACCOUNT_ID, "[steamid]");

/** The text the form receives: the error first when there is one, then the diagnostics. */
export function reportContext(lines: readonly string[], error?: string): string {
  const parts = [
    ...(error ? ["### Error", "```", error.slice(0, 400), "```", ""] : []),
    "### Diagnostics",
    "```",
    lines.join("\n"),
    "```",
  ];
  return withoutAccountIds(parts.join("\n")).slice(0, CONTEXT_LENGTH);
}

/** The log, newest first, until the budget is spent. */
export function logText(entries: readonly LogEntry[]): string {
  if (!entries.length) return "(no log entries)";
  const out: string[] = [];
  let used = 0;
  for (const e of entries) {
    const line = `[${new Date(e.time).toISOString()}] ${e.level.toUpperCase()}: ${e.message}${e.context ? ` — ${e.context}` : ""}`;
    if (used + line.length > LOG_BUDGET) {
      out.push("… (older entries trimmed)");
      break;
    }
    out.push(line);
    used += line.length + 1;
  }
  return withoutAccountIds(out.join("\n"));
}

/** What goes to the clipboard: the form's text and the log under it. */
export const reportClipboard = (context: string, log: string) =>
  [context, "", "### Logs (most recent first)", "```", log, "```"].join("\n");

/** The form's address with the template, the title's prefix where the kind has one, the text and
 *  the edition's fields. */
export function reportAddress(
  base: string,
  kind: ReportKind,
  context: string,
  fields: Readonly<Record<string, string>> = {},
): string {
  const query = new URLSearchParams();
  query.set("template", TEMPLATES[kind]);
  if (TITLES[kind]) query.set("title", TITLES[kind]);
  query.set("context", context);
  for (const [key, value] of Object.entries(fields)) if (value) query.set(key, value);
  return `${base}?${query.toString()}`;
}
