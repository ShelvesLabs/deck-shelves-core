// An edition's side of the Art cache port, written with the port's types alone: a cache that
// records its calls, and a platform that downloads nothing and has no boxes.
import type { ArtCache, ArtPlatform } from "../../src/index";

export function recordingCache(calls: string[]): ArtCache {
  return {
    peek(address) {
      calls.push(`peek ${address}`);
      return undefined;
    },
    async ask(address) {
      calls.push(`ask ${address}`);
      return address;
    },
    keep: (address) => void calls.push(`keep ${address}`),
    async warm(count) {
      calls.push(`warm ${count}`);
      return 0;
    },
    async expire() {
      calls.push("expire");
      return { ok: true, value: 0 };
    },
    async clear() {
      calls.push("clear");
      return { ok: true, value: undefined };
    },
    async measure() {
      calls.push("measure");
      return { ok: true, value: { held: 1, heldBytes: 100, kept: 2, keptBytes: 2048 } };
    },
    end: () => void calls.push("end"),
  };
}

export function barePlatform(): ArtPlatform {
  const headers = { get: () => null };
  return {
    fetch: async () => ({ ok: false, headers, blob: async () => ({ size: 0, type: "" }) }),
    urls: { createObjectURL: () => "blob:bare", revokeObjectURL: () => {} },
    respond: (image) => ({ ok: true, headers, blob: async () => image }),
  };
}
