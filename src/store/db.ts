import Dexie, { type Table } from "dexie";
import { pageSchema, type Page } from "../format/schema";

class HypatiaDB extends Dexie {
  pages!: Table<Page, string>;

  constructor() {
    super("hypatia");
    this.version(1).stores({ pages: "id, updatedAt" });
  }
}

export const db = new HypatiaDB();

/** Loads every stored page. Any that fail validation are returned apart, as
 *  they are stored. */
export async function loadAllPages(): Promise<{ pages: Page[]; unreadable: unknown[] }> {
  const rows = await db.pages.toArray();
  const pages: Page[] = [];
  const unreadable: unknown[] = [];
  for (const row of rows) {
    const parsed = pageSchema.safeParse(row);
    if (parsed.success) pages.push(parsed.data);
    else unreadable.push(row);
  }
  return { pages, unreadable };
}
