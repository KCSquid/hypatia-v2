import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MathBlock, Page } from "../src/format/schema";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";
import { useUI } from "../src/store/ui";

type Store = typeof nb;
const pageIn = (store: Store) => store.useNotebook.getState().page!;
const write = (store: Store, latex: string) => {
  const block = pageIn(store).blocks[0] as MathBlock;
  store.setLineLatex(block.id, block.lines[0].id, latex);
};
const latexIn = (page: Page | undefined) => (page?.blocks[0] as MathBlock).lines[0].latex;
const soon = () => new Promise((r) => setTimeout(r, 30));
const lastToast = () => useUI.getState().toasts.at(-1);

beforeEach(async () => {
  nb.__resetForTests();
  await db.pages.clear();
  await nb.init();
  useUI.setState({ toasts: [] });
});
afterEach(() => vi.restoreAllMocks());

describe("when saving fails", () => {
  it("says so once, keeps the changes and stays on the page", async () => {
    const { id } = pageIn(nb);
    write(nb, "x");
    const put = vi.spyOn(db, "transaction").mockRejectedValue(new Error("disk full"));
    expect(await nb.flush()).toBe(false);
    expect(await nb.flush()).toBe(false);
    expect(nb.useNotebook.getState().saveStatus).toBe("error");
    expect(useUI.getState().toasts).toHaveLength(1);
    expect(lastToast()?.message).toContain("disk full");

    await nb.createPage();
    expect(pageIn(nb).id).toBe(id);
    expect(nb.hasUnsavedChanges()).toBe(true);

    put.mockRestore();
    expect(await nb.flush()).toBe(true);
    expect(nb.useNotebook.getState().saveStatus).toBe("saved");
    expect(latexIn(await db.pages.get(id))).toBe("x");
  });

  it("saves what was typed while a save was running", async () => {
    write(nb, "a");
    const saving = nb.flush();
    write(nb, "ab");
    await saving;
    expect(latexIn(await db.pages.get(pageIn(nb).id))).toBe("ab");
    expect(nb.hasUnsavedChanges()).toBe(false);
  });

  it("writes at once when the tab closes", async () => {
    write(nb, "last words");
    nb.flushNow();
    await soon();
    expect(latexIn(await db.pages.get(pageIn(nb).id))).toBe("last words");
  });
});

describe("two tabs", () => {
  let other: Store;
  const open: BroadcastChannel[] = [];
  beforeEach(async () => {
    vi.resetModules();
    other = await import("../src/store/notebook");
    for (const store of [nb, other]) {
      const channel = new BroadcastChannel("test");
      open.push(channel);
      store.connectTabs(channel);
    }
    await other.init();
    expect(pageIn(other).id).toBe(pageIn(nb).id);
  });
  afterEach(() => {
    for (const c of open.splice(0)) c.close();
    other.__resetForTests();
  });

  it("shows in one what was written in the other", async () => {
    write(other, "from the other tab");
    await other.flush();
    await soon();
    expect(latexIn(pageIn(nb))).toBe("from the other tab");
    expect(nb.hasUnsavedChanges()).toBe(false);
  });

  it("keeps both versions when both wrote on the same page", async () => {
    write(nb, "mine");
    write(other, "theirs");
    await other.flush();
    await soon();
    expect(latexIn(pageIn(nb))).toBe("mine");
    await nb.flush();
    const stored = await db.pages.toArray();
    expect(stored.map(latexIn).sort()).toEqual(["mine", "theirs"]);
    expect(stored.find((p) => latexIn(p) === "theirs")?.title).toContain("(other version)");
  });

  it("leaves a page that was deleted in the other tab", async () => {
    const { id } = pageIn(nb);
    await other.deletePage(id);
    await soon();
    expect(pageIn(nb).id).not.toBe(id);
    expect(nb.useNotebook.getState().pages.some((p) => p.id === id)).toBe(false);
  });
});

describe("backups", () => {
  it("restores only what is missing, with its dates", async () => {
    nb.setTitle("One");
    await nb.flush();
    await nb.createPage();
    nb.setTitle("Two");
    const gone = pageIn(nb).id;
    const backup = JSON.parse((await nb.exportAllJson()).json);
    const { updatedAt } = (await db.pages.get(gone))!;
    await nb.deletePage(gone);

    expect(await nb.importJson(backup)).toBe(1);
    expect(await db.pages.count()).toBe(2);
    expect((await db.pages.get(gone))?.updatedAt).toBe(updatedAt);
    expect(await nb.importJson(backup)).toBe(0);
    expect(lastToast()?.message).toContain("already here");
  });

  it("puts an older version next to the page that changed since", async () => {
    write(nb, "old");
    const backup = JSON.parse((await nb.exportAllJson()).json);
    write(nb, "new");
    expect(await nb.importJson(backup)).toBe(1);
    expect((await db.pages.toArray()).map(latexIn).sort()).toEqual(["new", "old"]);
  });

  it("includes pages that can't be read, as they are stored", async () => {
    const broken = { id: "broken", updatedAt: 1, blocks: "?" };
    await db.pages.put(broken as unknown as Page);
    const out = await nb.exportAllJson();
    expect(out.unreadable).toBe(1);
    expect(JSON.parse(out.json).unreadable).toEqual([broken]);
  });
});
