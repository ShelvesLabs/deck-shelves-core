// Marks on editions kept by account on this device, whatever start or revision follows: the ones
// the user was already told about, so a new one is told once, and those whose Home card was put
// away.
import type { StoragePort } from "../ports";

export const TOLD_KEY = "rewind-told-v1";

type Told = Readonly<Record<string, readonly string[]>>;

async function allTold(storage: StoragePort, under: string): Promise<Told> {
  const kept = await storage.read(under).catch(() => undefined);
  return typeof kept === "object" && kept !== null ? (kept as Told) : {};
}

const listOf = (told: Told, account: string) => {
  const kept = told[account];
  return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [];
};

export function toldMarks(
  storage: StoragePort | undefined,
  account: () => Promise<string | undefined>,
  under = TOLD_KEY,
) {
  return {
    async has(key: string): Promise<boolean> {
      const id = await account();
      return !!id && !!storage && listOf(await allTold(storage, under), id).includes(key);
    },
    /** Marks an edition; false when it was already, or when nothing can keep the mark. */
    async first(key: string): Promise<boolean> {
      const id = await account();
      if (!id || !storage) return false;
      const told = await allTold(storage, under);
      const list = listOf(told, id);
      if (list.includes(key)) return false;
      await storage.write(under, { ...told, [id]: [...list, key] }).catch(() => {});
      return true;
    },
    async forget() {
      await storage?.remove(under).catch(() => {});
    },
  };
}
