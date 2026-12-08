// The backend's sanitizer, run by the Python the backend tests use, for the round trip between the
// renderer and the backend.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const backend = join(import.meta.dirname, "..", "..", "backend");
const venv =
  process.platform === "win32"
    ? join(backend, ".venv", "Scripts", "python.exe")
    : join(backend, ".venv", "bin", "python");
const python =
  process.env.DS_PYTHON ||
  (existsSync(venv) ? venv : process.platform === "win32" ? "python" : "python3");

// Each document as the backend's sanitizer keeps it.
export function sanitizeInBackend(documents: readonly unknown[]): unknown[] {
  const run = spawnSync(python, ["-I", join(backend, "tests", "sanitize_documents.py")], {
    input: JSON.stringify(documents),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(run.stderr || String(run.error));
  return JSON.parse(run.stdout) as unknown[];
}

/** The hosts the backend's request method sends to. */
export function backendHosts(): unknown {
  const code =
    "import json; from deck_shelves_backend.network import HOSTS; print(json.dumps(HOSTS))";
  const run = spawnSync(python, ["-c", code], { cwd: backend, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr || String(run.error));
  return JSON.parse(run.stdout);
}
