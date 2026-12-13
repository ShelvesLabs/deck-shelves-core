// The recap's archive in `ds.rewind`: one document per year and account, which the recap itself
// fills.
import type { Data } from "@shelveslabs/data";
import { type ArchivedRecap, REWIND } from "./datasets";
import { idsOf } from "./reads";

const place = (account: string, year: number) => ({ account, id: String(year) });

export function recapArchive(data: Data) {
  async function read(account: string, year: number): Promise<ArchivedRecap | undefined> {
    const found = await data.readDocument(REWIND, place(account, year));
    return found.ok ? found.value?.value : undefined;
  }
  return {
    read,
    /** Every year's entry, newest first. */
    async list(account: string): Promise<ArchivedRecap[]> {
      const years = (await idsOf(data, REWIND, account)).map(Number).sort((a, b) => b - a);
      const found = await Promise.all(years.map((year) => read(account, year)));
      return found.filter((recap): recap is ArchivedRecap => recap !== undefined);
    },
    async write(account: string, recap: ArchivedRecap) {
      return (await data.writeDocument(REWIND, recap, place(account, recap.year))).ok;
    },
    async remove(account: string, year: number) {
      return (await data.removeDocument(REWIND, place(account, year))).ok;
    },
  };
}
