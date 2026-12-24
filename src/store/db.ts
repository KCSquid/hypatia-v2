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

/** Loads every stored page, skipping (and reporting) any that fail validation. */
export async function loadAllPages(): Promise<{ pages: Page[]; skipped: number }> {
  const rows = await db.pages.toArray();
  const pages: Page[] = [];
  let skipped = 0;
  for (const row of rows) {
    const parsed = pageSchema.safeParse(row);
    if (parsed.success) pages.push(parsed.data);
    else skipped++;
  }
  return { pages, skipped };
}
