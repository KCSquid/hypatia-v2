import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { shownWidth, storedSize } from "../src/format/picture";
import { migrate, picturesIn } from "../src/format/migrate";
import type { Block, MathBlock, PictureBlock } from "../src/format/schema";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";
import * as ops from "../src/store/ops";
import { getPicture, packPictures, picturesOn, putPicture, tidyPictures, unpackPictures } from "../src/store/pictures";
import { useUI } from "../src/store/ui";

const DAY = 24 * 60 * 60 * 1000;
const bytes = (...n: number[]) => new Uint8Array(n);
const page = () => nb.useNotebook.getState().page!;
const kinds = (blocks: Block[]) => blocks.map((b) => (b.kind === "math" ? b.lines.map((l) => l.latex || "_").join("/") : b.kind)).join(" ");
const math = (...latex: string[]): MathBlock => ({ id: `m${latex.join()}`, kind: "math", lines: latex.map((l, i) => ({ id: `${latex.join()}:${i}`, latex: l })) });
const picture = (id: string, of = id): PictureBlock => ({ id, kind: "picture", picture: of, w: 400, h: 300, width: 400 });
const at = (b: MathBlock, i: number): ops.Target => ({ kind: "line", blockId: b.id, lineId: b.lines[i].id });
/** Adds a stored picture to the open page. */
const add = async (...data: number[]) => addBytes(bytes(...data));
const addBytes = async (data: Uint8Array<ArrayBuffer>) => {
  const name = await putPicture(data, "image/png");
  nb.addPictures(null, [{ picture: name, w: 40, h: 30, width: 40 }]);
  return name;
};

beforeEach(async () => {
  nb.__resetForTests();
  await db.pages.clear();
  await db.pictures.clear();
  await nb.init();
  useUI.setState({ toasts: [] });
});

describe("sizes", () => {
  it("makes photos smaller and leaves small ones alone", () => {
    expect(storedSize(800, 600)).toEqual({ w: 800, h: 600 });
    const { w, h } = storedSize(4032, 3024);
    expect(w * h).toBeLessThanOrEqual(2_405_000);
    expect(w / h).toBeCloseTo(4 / 3, 2);
    // A long screenshot stays wide enough to read.
    expect(storedSize(800, 6000).w).toBeGreaterThan(500);
    expect(Math.max(...Object.values(storedSize(50, 20000)))).toBeLessThanOrEqual(8000);
  });

  it("shows them at their own size if the page has room", () => {
    expect(shownWidth(300, 200)).toBe(300);
    expect(shownWidth(600, 400, 2)).toBe(300);
    expect(shownWidth(1789, 1341)).toBe(587);
    expect(shownWidth(1341, 1789)).toBe(330);
    expect(shownWidth(20, 20)).toBe(20);
  });
});

describe("where a picture goes", () => {
  const put = (blocks: Block[], place: ops.Target | number | null) => {
    const out = ops.insertPictures(blocks, place, [picture("p")]);
    const on = out.blocks.findIndex((b) => b.id === out.land || (b.kind === "math" && b.lines.some((l) => l.id === out.land)));
    return `${kinds(out.blocks)} @${on}`;
  };

  it("is over an empty line, which stays under it to write on", () => {
    const empty = math("");
    expect(put([empty], at(empty, 0))).toBe("picture _ @1");
    expect(put([empty], null)).toBe("picture _ @1");
    const last = math("a", "");
    expect(put([last], at(last, 1))).toBe("a picture _ @2");
  });

  it("is under a line with something on it, with a new one under that", () => {
    const m = math("a", "b");
    expect(put([m], at(m, 1))).toBe("a/b picture _ @2");
    expect(put([m], at(m, 0))).toBe("a picture b @2");
    expect(put([m, math("c")], at(m, 1))).toBe("a/b picture c @2");
    expect(put([m], null)).toBe("a/b picture _ @2");
  });

  it("is over an empty text and under one with words", () => {
    const text = (t: string): Block => ({ id: "t", kind: "text", text: t });
    expect(put([text("")], { kind: "text", blockId: "t" })).toBe("picture text @1");
    expect(put([text("Hi")], { kind: "text", blockId: "t" })).toBe("text picture _ @2");
  });

  it("is just where it was dropped", () => {
    expect(put([math("a"), math("b")], 1)).toBe("a picture b @1");
    expect(put([math("a")], 0)).toBe("picture a @0");
    expect(put([math("a")], 1)).toBe("a picture @1");
  });

  it("goes at the end if the place is gone", () => {
    expect(put([math("a")], { kind: "text", blockId: "gone" })).toBe("a picture _ @2");
  });
});

describe("pictures on a page", () => {
  it("are one step to undo, and so is each change", async () => {
    await add(1);
    const block = page().blocks[0] as PictureBlock;
    expect(kinds(page().blocks)).toBe("picture _");
    nb.setPicture(block.id, { width: 90 });
    nb.setPicture(block.id, { width: 90 });
    expect(nb.useNotebook.getState().undo).toHaveLength(2);
    nb.undo();
    expect((page().blocks[0] as PictureBlock).width).toBe(40);
    nb.undo();
    expect(kinds(page().blocks)).toBe("_");
    nb.redo();
    expect(kinds(page().blocks)).toBe("picture _");
  });

  it("are stored once each, whatever the number of times they are used", async () => {
    expect(await add(1, 2)).toBe(await add(1, 2));
    expect(await db.pictures.count()).toBe(1);
    const blob = await getPicture((page().blocks[0] as PictureBlock).picture);
    expect(blob?.type).toBe("image/png");
    expect([...new Uint8Array(await blob!.arrayBuffer())]).toEqual([1, 2]);
    expect(await getPicture("nothing")).toBeNull();
  });
});

describe("in files", () => {
  it("come with a backup and with a page, and back again", async () => {
    const data = Array.from({ length: 70_000 }, (_, i) => i % 256);
    const name = await addBytes(new Uint8Array(data));
    const backup = JSON.parse((await nb.exportAllJson()).json);
    const file = JSON.parse((await nb.exportCurrentJson())!.json);
    expect(Object.keys(backup.pictures)).toEqual([name]);
    expect(file.pictures).toEqual(backup.pictures);

    await db.pages.clear();
    await db.pictures.clear();
    expect(await nb.importJson(backup)).toBe(1);
    expect([...(await db.pictures.get(name))!.data]).toEqual(data);
    expect(kinds(page().blocks)).toBe("picture _");
  });

  it("come back from a backup even if the page is still here", async () => {
    const name = await add(1);
    const backup = JSON.parse((await nb.exportAllJson()).json);
    await db.pictures.clear();
    expect(await nb.importJson(backup)).toBe(0);
    expect(await db.pictures.get(name)).toBeDefined();
  });

  it("are only the ones on those pages", async () => {
    await putPicture(bytes(9), "image/png");
    await add(1);
    expect(Object.keys(await packPictures(page()))).toHaveLength(1);
    expect(JSON.parse((await nb.exportAllJson()).json).pictures).toBeDefined();
  });

  it("leave files without any as they were", async () => {
    expect(JSON.parse((await nb.exportAllJson()).json)).not.toHaveProperty("pictures");
  });

  it("are in a backup for pages that can't be read", async () => {
    const name = await putPicture(bytes(3), "image/png");
    await db.pages.put({ id: "broken", updatedAt: 1, blocks: [picture("p", name), { kind: "hologram" }] } as never);
    const backup = JSON.parse((await nb.exportAllJson()).json);
    expect(Object.keys(backup.pictures)).toEqual([name]);
  });

  it("are left out when they aren't pictures", () => {
    const good = "data:image/webp;base64,AAAA";
    const pictures = { good, script: "data:text/html;base64,AAAA", svg: "data:image/svg+xml;base64,AAAA", link: "https://example.com/a.png", odd: 5 };
    expect(picturesIn({ format: "hypatia", version: 6, pages: [], pictures })).toEqual({ good });
    expect(picturesIn([{ pictures: { a: good } }, { pictures: { b: good } }, 4])).toEqual({ a: good, b: good });
    expect(picturesIn(null)).toEqual({});
  });

  it("never take the place of one that is here", async () => {
    const name = await putPicture(bytes(1), "image/png");
    await unpackPictures({ [name]: "data:image/png;base64,AAAA" });
    expect([...(await db.pictures.get(name))!.data]).toEqual([1]);
    await unpackPictures({ damaged: "data:image/png;base64,AAAAA", fine: "data:image/png;base64,AAAA" });
    expect(await db.pictures.toCollection().primaryKeys()).toEqual([name, "fine"].sort());
  });

  it("keep their name when a page is copied", () => {
    const file = { format: "hypatia", version: 6, page: { id: "a", title: "", createdAt: 1, updatedAt: 1, blocks: [picture("p", "name")] } };
    expect([...picturesOn(migrate(file))]).toEqual(["name"]);
  });
});

describe("tidying", () => {
  const left = async () => (await db.pictures.toCollection().primaryKeys()).length;

  it("removes a picture once no page has had it for a week", async () => {
    await putPicture(bytes(1), "image/png");
    await tidyPictures(0);
    await tidyPictures(6 * DAY);
    expect(await left()).toBe(1);
    await tidyPictures(8 * DAY);
    expect(await left()).toBe(0);
  });

  it("keeps those in use, and starts again for one that came back", async () => {
    const name = await add(1);
    await nb.flush();
    await tidyPictures(0);
    await tidyPictures(30 * DAY);
    expect(await left()).toBe(1);

    nb.undo();
    await nb.flush();
    await tidyPictures(30 * DAY);
    expect((await db.pictures.get(name))?.unused).toBe(30 * DAY);
    nb.redo();
    await nb.flush();
    await tidyPictures(40 * DAY);
    expect((await db.pictures.get(name))?.unused).toBeUndefined();
  });

  it("keeps those of pages that can't be read", async () => {
    const name = await putPicture(bytes(3), "image/png");
    await db.pages.put({ id: "broken", updatedAt: 1, blocks: [picture("p", name), { kind: "hologram" }] } as never);
    await tidyPictures(0);
    await tidyPictures(30 * DAY);
    expect(await left()).toBe(1);
  });
});
