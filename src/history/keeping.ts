// How long the history stays and how it goes: the daily records of this year and the last, older
// years by month; the removals the user asks for; and, in the Storage port, months past 60 days by
// month, and whether each account's history fits its cap.
import type { Clock, Data, Dataset } from "@shelveslabs/data";
import { applyRetention, localDay, removeHistory } from "@shelveslabs/data/history";
import type { Logger } from "../ports";
import { everyStep, idsOf } from "./reads";
import {
  EXTERNAL,
  type External,
  type ExternalSummary,
  GAMES,
  REWIND,
  SEGMENTED,
  SHELVES,
  type ShelvesMonth,
} from "./datasets";

/** Months that keep their monthly records: until the user removes them. */
const MONTHS_KEPT = 1_200;
/** Without the backend, the daily records of about the last 60 days. */
const STORAGE_DAILY_MONTHS = 2;
export const STORAGE_CAP_BYTES = 512 * 1024;

const yearOf = (clock: Clock) => Number(localDay(clock, clock.now()).slice(0, 4));

async function removeDocuments(
  data: Data,
  dataset: Dataset,
  account: string,
  keep: (id: string) => boolean = () => false,
) {
  const ids = (await idsOf(data, dataset, account)).filter((id) => !keep(id));
  if (ids.length === 0) return true;
  return (
    await data.transaction((t) => {
      for (const id of ids) t.remove(dataset, { account, id });
    })
  ).ok;
}

// The last snapshot of each month for the years before the previous one.
function foldedMonth(month: ShelvesMonth | undefined): ShelvesMonth | undefined {
  const last = month?.days.at(-1);
  return month && last ? { ...month, days: [last] } : month;
}

async function foldShelves(data: Data, account: string, before: number) {
  const old = (await idsOf(data, SHELVES, account)).filter((id) => Number(id.slice(0, 4)) < before);
  if (old.length === 0) return true;
  return (
    await data.transaction((t) => {
      for (const id of old) t.update(SHELVES, foldedMonth, { account, id });
    })
  ).ok;
}

export interface KeepingOptions {
  readonly data: Data;
  readonly clock: Clock;
  readonly log?: Logger;
}

export function historyKeeping({ data, clock, log }: KeepingOptions) {
  const retain = (account: string, dailyMonths: number) =>
    everyStep(SEGMENTED, async (dataset) => {
      const policy = { daily: dailyMonths, monthly: MONTHS_KEPT };
      const done = await applyRetention(data, dataset, policy, { account, clock });
      if (!done.ok) log?.warn("history: the days were not joined into months", { code: done.code });
      return done.ok;
    });

  const removeRange = (account: string, range?: { from: string; to: string }) =>
    everyStep(
      SEGMENTED,
      async (dataset) => (await removeHistory(data, dataset, { account, range, clock })).ok,
    );

  async function fits(account: string) {
    const sizes = await data.store.measure();
    if (!sizes.ok) return false;
    const bytes = bytesOf(account, sizes.value);
    if (bytes <= STORAGE_CAP_BYTES) return true;
    log?.warn("history: over the storage cap", { bytes, cap: STORAGE_CAP_BYTES });
    return false;
  }

  return {
    /** At the first start of a year: the year before the previous one goes to months. */
    async newYear(account: string) {
      const month = Number(localDay(clock, clock.now()).slice(5, 7));
      const ok = await retain(account, month + 12);
      return ok && (await foldShelves(data, account, yearOf(clock) - 1));
    },
    /** In the Storage port: months past the last 60 days lose their days, never their records.
     *  Whether the account's history then fits the cap. */
    async compact(account: string) {
      return (await retain(account, STORAGE_DAILY_MONTHS)) && fits(account);
    },
    /** Every record of the account but the recap's archive, which goes apart. */
    async removeAll(account: string) {
      const documents = [SHELVES, GAMES, EXTERNAL] as Dataset[];
      if (!(await removeRange(account))) return false;
      return everyStep(documents, (dataset) => removeDocuments(data, dataset, account));
    },
    /** One calendar year of the account's history, the archive apart. */
    async removeYear(account: string, year: number) {
      const range = { from: `${year}-01-01`, to: `${year + 1}-01-01` };
      if (!(await removeRange(account, range))) return false;
      return removeDocuments(data, SHELVES, account, (id) => !id.startsWith(`${year}-`));
    },
    removeArchive: (account: string) => removeDocuments(data, REWIND, account),
    /** The years the account's history holds, newest first. */
    async years(account: string): Promise<number[]> {
      const years = new Set<number>();
      for (const dataset of [...SEGMENTED, SHELVES] as Dataset[]) {
        for (const id of await idsOf(data, dataset, account)) years.add(Number(id.slice(0, 4)));
      }
      return [...years].sort((a, b) => b - a);
    },
    /** Keeps the summaries another plugin's provider gave, each in place of its earlier one. */
    async keepSummaries(account: string, provider: string, summaries: readonly ExternalSummary[]) {
      const replaced = (current: External | undefined): External => ({
        provider,
        summaries: [
          ...(current?.summaries ?? []).filter((s) => !replacedBy(s, summaries)),
          ...summaries,
        ],
      });
      const saved = await data.transaction((t) =>
        t.update(EXTERNAL, replaced, { account, id: provider }),
      );
      return saved.ok;
    },
    /** A provider's summaries, of every account, once its permission is withdrawn. */
    async forgetProvider(accounts: readonly string[], provider: string) {
      const saved = await data.transaction((t) => {
        for (const account of accounts) t.remove(EXTERNAL, { account, id: provider });
      });
      return saved.ok;
    },
  };
}

const replacedBy = (kept: ExternalSummary, summaries: readonly ExternalSummary[]) =>
  summaries.some((s) => s.metric === kept.metric && s.period === kept.period);

/** What the account's history takes. The recap's archive is not history. */
function bytesOf(account: string, sizes: Readonly<Record<string, number>>): number {
  const own = Object.entries(sizes).filter(([key]) => {
    const [dataset, owner] = key.split(":");
    return owner === account && dataset !== REWIND.id;
  });
  return own.reduce((sum, [, bytes]) => sum + bytes, 0);
}
