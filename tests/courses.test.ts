import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../src/format/migrate";
import type { MathBlock } from "../src/format/schema";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";
import { useUI } from "../src/store/ui";

type Store = typeof nb;
const state = (store: Store = nb) => store.useNotebook.getState();
const page = (store: Store = nb) => state(store).page!;
const write = (latex: string, store: Store = nb) => {
  const block = page(store).blocks[0] as MathBlock;
  store.setLineLatex(block.id, block.lines[0].id, latex);
};
const courses = () => nb.coursesOf(state().pages);
const soon = () => new Promise((r) => setTimeout(r, 30));

beforeEach(async () => {
  nb.__resetForTests();
  await db.pages.clear();
  await nb.init();
  useUI.setState({ toasts: [] });
});

describe("courses", () => {
  it("files a page without counting as a change to it", async () => {
    const { id, updatedAt } = page();
    await nb.filePages([id], { course: "Math 12" });
    await nb.filePages([id], { pinned: true });
    expect(page()).toMatchObject({ course: "Math 12", pinned: true, updatedAt });
    expect(state().pages[0]).toMatchObject({ course: "Math 12", pinned: true });
    expect(await db.pages.get(id)).toMatchObject({ course: "Math 12", pinned: true, updatedAt });
    expect(nb.hasUnsavedChanges()).toBe(false);
    expect(nb.canUndo()).toBe(false);
  });

  it("keeps the course through typing, saving and undo", async () => {
    write("x");
    const saving = nb.flush();
    await nb.filePages([page().id], { course: "Math 12" });
    await saving;
    write("xy");
    nb.undo();
    await nb.flush();
    expect(page().course).toBe("Math 12");
    expect((await db.pages.get(page().id))?.course).toBe("Math 12");
  });

  it("starts a new page in the course of the open one, or the one named", async () => {
    await nb.filePages([page().id], { course: "Math 12" });
    await nb.createPage();
    expect(page().course).toBe("Math 12");
    await nb.createPage("Physics 11");
    expect(page().course).toBe("Physics 11");
    expect(courses()).toEqual(["Math 12", "Physics 11"]);
  });

  it("renames and merges, and removes a course but not its pages", async () => {
    await nb.filePages([page().id], { course: "Math" });
    await nb.createPage("Maths");
    await nb.renameCourse("Math", "Maths");
    expect(courses()).toEqual(["Maths"]);
    useUI.getState().toasts.at(-1)!.action!.run();
    await soon();
    expect(courses()).toEqual(["Math", "Maths"]);
    await nb.renameCourse("Math", "Maths");
    await nb.removeCourse("Maths");
    expect(courses()).toEqual([]);
    expect(await db.pages.count()).toBe(2);
    expect(await db.pages.filter((p) => "course" in p).count()).toBe(0);
    useUI.getState().toasts.at(-1)!.action!.run();
    await soon();
    expect(state().pages.map((p) => p.course)).toEqual(["Maths", "Maths"]);
  });

  it("sorts numbers as numbers", () => {
    const at = (course?: string) => ({ id: course ?? "", title: "", updatedAt: 0, course });
    expect(nb.coursesOf([at("Math 12"), at("Math 9"), at(), at("Art")])).toEqual(["Art", "Math 9", "Math 12"]);
  });

  it("comes back with a deleted page and with a backup", async () => {
    await nb.filePages([page().id], { course: "Math 12", pinned: true });
    const { id } = page();
    const backup = JSON.parse((await nb.exportAllJson()).json);
    await nb.deletePage(id);
    useUI.getState().toasts.at(-1)!.action!.run();
    await soon();
    expect(await db.pages.get(id)).toMatchObject({ course: "Math 12", pinned: true });

    await nb.deletePage(id);
    await nb.importJson(backup);
    expect(await db.pages.get(id)).toMatchObject({ course: "Math 12", pinned: true });
  });

  it("doesn't take a page that only moved since the backup for another version", async () => {
    write("x");
    const backup = JSON.parse((await nb.exportAllJson()).json);
    await nb.filePages([page().id], { course: "Math 12" });
    expect(await nb.importJson(backup)).toBe(0);
    expect(page().course).toBe("Math 12");
  });

  it("keeps the course of an imported page, but doesn't pin it", async () => {
    await nb.filePages([page().id], { course: "Math 12", pinned: true });
    const { json } = (await nb.exportCurrentJson())!;
    expect(JSON.parse(json).version).toBe(5);
    await nb.importJson(JSON.parse(json));
    expect(page().course).toBe("Math 12");
    expect(page().pinned).toBeUndefined();
  });

  it("reads files from before courses", () => {
    const old = page();
    expect(old).not.toHaveProperty("course");
    expect(migrate({ format: "hypatia", version: 4, page: old })).toEqual([old]);
  });

  it("tells other tabs, which keep it when they save", async () => {
    vi.resetModules();
    const other: Store = await import("../src/store/notebook");
    const channels = [nb, other].map((store) => {
      const channel = new BroadcastChannel("courses");
      store.connectTabs(channel);
      return channel;
    });
    await other.init();
    write("theirs", other);
    await nb.filePages([page().id], { course: "Math 12" });
    await soon();
    expect(page(other).course).toBe("Math 12");
    expect(state(other).pages[0].course).toBe("Math 12");
    await other.flush();
    await soon();
    expect(await db.pages.count()).toBe(1);
    expect(page()).toMatchObject({ course: "Math 12", blocks: page(other).blocks });
    for (const c of channels) c.close();
    other.__resetForTests();
  });

  it("says so when it can't be saved", async () => {
    const fail = vi.spyOn(db, "transaction").mockRejectedValue(new Error("disk full"));
    expect(await nb.filePages([page().id], { course: "Math 12" })).toBe(false);
    fail.mockRestore();
    expect(page().course).toBeUndefined();
    expect(useUI.getState().toasts.at(-1)?.message).toContain("disk full");
  });
});
