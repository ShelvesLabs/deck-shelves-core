// The other running copies of the plugin, one line each in English, so a copied text reads the
// same in every language. A copy alone gives no line.
import type { CopyState, StandByReason } from "../ports";

const REASONS: Readonly<Record<StandByReason, string>> = {
  "another-acts": "another copy acts",
  "teardown-pending": "waiting for another copy's teardown",
  "teardown-unconfirmed": "another copy's teardown unconfirmed",
};

function standing(copy: CopyState): string {
  if (copy.state === "releasing") return "releasing";
  if (copy.acts) return "acts";
  const reason = copy.reason && (REASONS[copy.reason] ?? copy.reason);
  return reason ? `standing by (${reason})` : "standing by";
}

// A copy of the earlier line says no edition, so it goes by its version, or by its line alone.
function nameOf(copy: CopyState): string {
  const edition = copy.edition || (copy.line === "earlier" ? "" : "unnamed edition");
  return [edition, copy.version].filter(Boolean).join(" ");
}

export function copyLines(others: readonly CopyState[]): string[] {
  return others.map((copy) => {
    const parts = [nameOf(copy), copy.line === "earlier" ? "earlier line" : "", standing(copy)];
    return `Other copy: ${parts.filter(Boolean).join(", ")}`;
  });
}
