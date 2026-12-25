import "fake-indexeddb/auto";
import { inflateRawSync } from "node:zlib";
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../src/format/migrate";
import type { Block, Page } from "../src/format/schema";
import { pieces } from "../src/format/text";
import { db } from "../src/store/db";
import * as nb from "../src/store/notebook";
import * as ops from "../src/store/ops";
import { toDocx, unwritable, type Shot } from "../src/word/docx";
import { toMathMl, toOmml } from "../src/word/math";
import { crc32, zip } from "../src/word/zip";

/** What a converted line says, without how it is laid out. */
const words = (xml: string | null) => xml?.replace(/<[^>]+>/g, "").replace(/&#x2061;/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const page = (blocks: Block[], more: Partial<Page> = {}): Page => ({ id: "p", title: "", createdAt: 1, updatedAt: 1, blocks, ...more });
const math = (id: string, ...latex: string[]): Block => ({ id, kind: "math", lines: latex.map((l, i) => ({ id: `${id}${i}`, latex: l })) });

/** Reads a zip by its index, as other programs do. */
function unzip(data: Uint8Array): Record<string, Buffer> {
  const b = Buffer.from(data);
  const end = b.length - 22;
  expect(b.readUInt32LE(end)).toBe(0x06054b50);
  const out: Record<string, Buffer> = {};
  for (let i = 0, at = b.readUInt32LE(end + 16); i < b.readUInt16LE(end + 10); i++) {
    expect(b.readUInt32LE(at)).toBe(0x02014b50);
    const [size, nameLength, local] = [b.readUInt32LE(at + 20), b.readUInt16LE(at + 28), b.readUInt32LE(at + 42)];
    expect(b.readUInt32LE(local)).toBe(0x04034b50);
    const from = local + 30 + b.readUInt16LE(local + 26);
    const body = b.subarray(from, from + size);
    expect(crc32(body)).toBe(b.readUInt32LE(at + 16));
    out[b.toString("utf8", at + 46, at + 46 + nameLength)] = b.readUInt16LE(at + 10) ? inflateRawSync(body) : body;
    at += 46 + nameLength;
  }
  return out;
}
const documentOf = (p: Page, shots = { blocks: new Map<string, Shot>(), math: new Map<string, Shot>() }) => unzip(toDocx(p, shots))["word/document.xml"].toString();

describe("math for other programs", () => {
  it.each([
    [String.raw`\frac{x^2+1}{2x}`, "<m:f><m:num>", "x2+12x"],
    [String.raw`\frac12`, "<m:f><m:num>", "12"],
    [String.raw`\sqrt[3]{8}+\sqrt2`, "<m:rad><m:deg>", "83+2".replace("83", "38")],
    [String.raw`x_1^2\ge5`, "<m:sSubSup>", "x12≥5"],
    [String.raw`\left|x-1\right|\le3`, '<m:begChr m:val="|"/>', "x−1≤3"],
    [String.raw`180\degree-52^{\circ}`, "<m:t", "180°−52°"],
    [String.raw`x=3\text{ or }x=5`, "<m:nor/>", "x=3 or x=5"],
    [String.raw`\sum_{i=1}^ni^2=5`, '<m:chr m:val="∑"/>', "i=1ni2=5"],
    [String.raw`\lim_{x\to0}\frac{\sin x}{x}`, "<m:limLow>", "limx→0sinxx"],
    [String.raw`\overline{AB}\perp\vec{v}`, "<m:bar>", "AB⊥v"],
    [String.raw`\begin{cases}x&1\\y&2\end{cases}`, "<m:mr>", "x1y2"],
    [String.raw`\binom{5}{2}`, '<m:type m:val="noBar"/>', "52"],
    [String.raw`f'(x)`, "<m:sSup>", "f′(x)"],
    [String.raw`a<b\&c`, "&lt;", "a<b&c"],
    [String.raw`\boxed{x=3}`, "<m:borderBox>", "x=3"],
  ])("writes %s", (latex, has, says) => {
    expect(toOmml(latex)).toContain(has);
    expect(words(toOmml(latex))).toBe(says);
    expect(toMathMl(latex)).toMatch(/^<math xmlns=.*<\/math>$/);
  });

  it("keeps the digits of a number together", () => {
    expect(toMathMl(String.raw`\frac{25}{1.5}`)).toContain("<mfrac><mrow><mn>25</mn></mrow><mrow><mn>1.5</mn></mrow></mfrac>");
  });

  it("gives functions what they are of", () => {
    const of = (latex: string) => [...toOmml(latex)!.matchAll(/<\/m:fName><m:e>(.*?)<\/m:e><\/m:func>/g)].map((m) => words(m[1]));
    expect(of(String.raw`\sin2x\cos x`)).toEqual(["2x", "x"]);
    expect(of(String.raw`\sin\left(x+1\right)y`)).toEqual(["x+1"]);
    expect(of(String.raw`\sin(x+1)y`)).toEqual(["(x+1)"]);
    expect(of(String.raw`\sin^2x+1`)).toEqual(["x"]);
    expect(of(String.raw`\log_{2}8=3`)).toEqual(["8"]);
    expect(of(String.raw`\sin=3`)).toEqual([]);
  });

  it("leaves no holes, which Word shows as dotted boxes", () => {
    for (const latex of [String.raw`\sin`, "^2", "x^{}", String.raw`\sum=3`, String.raw`\frac{\sin}{\cos}`, "52^{\\circ}", "{}^2"])
      expect(toOmml(latex), latex).not.toMatch(/<m:(e|sup|sub|num|den)><\/m:\1>/);
  });

  it("never leaves something out: what it doesn't know is null", () => {
    for (const latex of [String.raw`\cancel{x}`, String.raw`x+\mystery`, String.raw`\frac{1}`, "{x", "x}", "a&b", String.raw`\left(x`, String.raw`\textcolor{red}{x}`, "\\"])
      expect(toOmml(latex), latex).toBeNull();
  });

  it("knows all the math on real pages, down to the last character", () => {
    let count = 0;
    for (const f of readdirSync("tests/fixtures").filter((f) => f.endsWith(".json")))
      for (const p of migrate(JSON.parse(readFileSync(`tests/fixtures/${f}`, "utf8"))))
        for (const latex of p.blocks.flatMap((b) => (b.kind === "math" ? b.lines.map((l) => l.latex) : b.kind === "text" ? pieces(b.text).filter((x) => x.math).map((x) => x.value) : []))) {
          const omml = toOmml(latex);
          expect(omml, latex).not.toBeNull();
          // Letters and digits, in any order: roots and bounds are written elsewhere.
          const plain = latex.replace(/\\(left|right|Big|frac|sqrt|cdot|degree|pi|theta|ldots)(?![a-z])/g, " ").replace(/[^a-zA-Z0-9]/g, "");
          expect([...words(omml)!.replace(/[^a-zA-Z0-9]/g, "")].sort().join(""), latex).toBe([...plain].sort().join(""));
          count++;
        }
    expect(count).toBeGreaterThan(200);
  });
});

describe("a Word file", () => {
  it("is a zip that other programs can read", () => {
    const out = unzip(zip([{ name: "a.txt", data: "hé" }, { name: "b/c.bin", data: new Uint8Array([1, 2, 3]) }]));
    expect(out["a.txt"].toString()).toBe("hé");
    expect([...out["b/c.bin"]]).toEqual([1, 2, 3]);
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("has everything on the page, in order", () => {
    const xml = documentOf(
      page([{ id: "t", kind: "text", text: "# Part 1\nLet \\(x^2\\) be < 5\n- one\nb) two" }, math("m", "2x=6", "", "x=3"), { id: "d", kind: "divider" }], {
        title: "Ch. 4 & 5",
        subtitle: "#1",
        header: { name: "Ada", course: "", date: "May 1" },
      }),
    );
    expect(words(xml)!.trim()).toBe('Name: AdaDate: May 1Ch. 4 & 5#1Part 1Let x2 be < 5oneb)two2x=6x=3');
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain('<w:numId w:val="1"/>');
  });

  it("keeps a question together, with what is said over it", () => {
    const kept = (p: Page) => [...documentOf(p).matchAll(/<w:p>.*?<\/w:p>/g)].map((m) => m[0].includes("<w:keepNext/>"));
    const text: Block = { id: "t", kind: "text", text: "Solve." };
    expect(kept(page([text, math("m", "a", "b", "c")]))).toEqual([true, true, true, false]);
    expect(kept(page([text, { ...math("m", "a"), newPage: true }]))).toEqual([false, false]);
    expect(kept(page([math("m", ...Array.from({ length: 40 }, () => "a"))])).some(Boolean)).toBe(false);
  });

  it("starts new pages where they were asked for", () => {
    const xml = documentOf(page([math("a", "1"), { ...math("b", "2", "3"), newPage: true }]));
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
    expect(words(xml.slice(xml.indexOf("<w:pageBreakBefore/>")))).toBe("23");
  });

  it("has pictures of what can't be written, no wider than the page", () => {
    const shot: Shot = { type: "png", data: new Uint8Array([1, 2]), w: 1200, h: 600 };
    const p = page([math("m", String.raw`\cancel{x}`, "x"), { id: "g", kind: "sketch", strokes: [], labels: [] }]);
    expect(unwritable(p)).toEqual([String.raw`\cancel{x}`]);
    const files = unzip(toDocx(p, { blocks: new Map([["g", shot]]), math: new Map([[String.raw`\cancel{x}`, { ...shot, w: 40, h: 20 }]]) }));
    expect(files["word/media/image1.png"]).toHaveLength(2);
    expect(files["word/media/image2.png"]).toHaveLength(2);
    const xml = files["word/document.xml"].toString();
    expect(xml).toContain(`<wp:extent cx="${40 * 9525}" cy="${20 * 9525}"/>`);
    expect(xml).toContain(`<wp:extent cx="${624 * 9525}" cy="${312 * 9525}"/>`);
  });
});

describe("page breaks", () => {
  it("cuts a block at the line, and can be taken back", () => {
    const blocks = [math("m", "a", "b", "c")];
    const cut = ops.toggleNewPage(blocks, { kind: "line", blockId: "m", lineId: "m1" });
    expect(cut.map((b) => [b.newPage ?? false, b.kind === "math" && b.lines.map((l) => l.latex).join("")])).toEqual([[false, "a"], [true, "bc"]]);
    const off = ops.toggleNewPage(cut, { kind: "line", blockId: cut[1].id, lineId: "m1" });
    expect(off.map((b) => b.newPage)).toEqual([undefined, undefined]);
  });
});

describe("name, class and date", () => {
  const open = () => nb.useNotebook.getState().page!;
  beforeEach(async () => {
    nb.__resetForTests();
    await db.pages.clear();
    await nb.init();
  });

  it("are filled in, can be changed and undone, and are saved", async () => {
    await nb.filePages([open().id], { course: "Math 12" });
    nb.toggleHeader("Ada");
    expect(open().header).toMatchObject({ name: "Ada", course: "Math 12" });
    expect(open().header!.date).toMatch(/\d{4}/);
    nb.setHeader("name", "Ada L.");
    await nb.flush();
    expect((await db.pages.get(open().id))?.header?.name).toBe("Ada L.");
    const file = JSON.parse((await nb.exportCurrentJson())!.json);
    expect(migrate(file)[0].header).toEqual(open().header);

    nb.undo();
    expect(open().header?.name).toBe("Ada");
    nb.undo();
    expect(open().header).toBeUndefined();
    nb.redo();
    nb.toggleHeader("");
    expect(open().header).toBeUndefined();
  });
});
