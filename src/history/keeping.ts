// How long the history stays and how it goes: the daily records of this year and the last, older
// years by month; the removals the user asks for; and, in the Storage port, months past 60 days
// under a cap per account.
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
      return (await applyRetention(data, dataset, policy, { account, clock })).ok;
    });

  const removeRange = (account: string, range?: { from: string; to: string }) =>
    everyStep(
      SEGMENTED,
      async (dataset) => (await removeHistory(data, dataset, { account, range, clock })).ok,
    );

  return {
    /** At the first start of a year: the year before the previous one goes to months. */
    async newYear(account: string) {
      const month = Number(localDay(clock, clock.now()).slice(5, 7));
      const ok = await retain(account, month + 12);
      return ok && (await foldShelves(data, account, yearOf(clock) - 1));
    },
    /** In the Storage port: months past the last 60 days, then the oldest months over the cap. */
    async compact(account: string) {
      if (!(await retain(account, STORAGE_DAILY_MONTHS))) return false;
      return trimToCap({ data, account, current: localDay(clock, clock.now()).slice(0, 7), log });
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

interface Trim {
  readonly data: Data;
  readonly account: string;
  /** The current month, `YYYY-MM`. */
  readonly current: string;
  readonly log?: Logger | undefined;
}

// The oldest month of the account goes until its history fits; the current month always stays.
async function trimToCap(trim: Trim) {
  for (let left = 24; left > 0; left--) {
    const done = await trimOnce(trim);
    if (done !== undefined) return done;
  }
  return true;
}

// True once it fits or only the current month is left, false when its size cannot be read,
// nothing while there is more to trim.
async function trimOnce({ data, account, current, log }: Trim): Promise<boolean | undefined> {
  const measured = await data.measure();
  if (!measured.ok) return false;
  // The recap's archive is not history: it never pushes a month out.
  const total = Object.entries(measured.value.datasets)
    .filter(([id]) => id !== REWIND.id)
    .reduce((sum, [, n]) => sum + n, 0);
  if (total <= STORAGE_CAP_BYTES) return true;
  if (await removeOldestMonth(data, account, current)) return undefined;
  log?.warn("history: the current month alone is over the storage cap", { bytes: total });
  return true;
}

// False when no month before the current one is left to remove.
async function removeOldestMonth(data: Data, account: string, current: string) {
  const oldest = (await idsOf(data, SEGMENTED[0] as Dataset, account))[0];
  if (!oldest || oldest >= current) return false;
  const from = oldest.length === 4 ? `${oldest}-01-01` : `${oldest}-01`;
  const to = nextPeriod(oldest);
  for (const dataset of SEGMENTED)
    await removeHistory(data, dataset, { account, range: { from, to } });
  await data.transaction((t) => t.remove(SHELVES, { account, id: oldest }));
  return true;
}

function nextPeriod(id: string): string {
  if (id.length === 4) return `${Number(id) + 1}-01-01`;
  const [year, month] = id.split("-").map(Number) as [number, number];
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}
