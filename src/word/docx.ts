/**
 * A page as a Word file, which Google Docs opens too. Math becomes equations
 * that can be edited there; what Word has no way to write is a picture.
 */
import type { Page } from "../format/schema";
import { parseLine, pieces } from "../format/text";
import { escapeXml, toOmml } from "./math";
import { zip } from "./zip";

/** A picture in the file. The size is how big it is shown, in pixels of 1/96". */
export interface Shot {
  type: "png" | "jpeg";
  data: Uint8Array;
  w: number;
  h: number;
}

/** Pictures of what can't be written, by block id, or by LaTeX for math. */
export interface Shots {
  blocks: Map<string, Shot>;
  math: Map<string, Shot>;
}

/** The math on a page that has to be a picture. */
export function unwritable(page: Page): string[] {
  const all = page.blocks.flatMap((b) =>
    b.kind === "math" ? b.lines.map((l) => l.latex) : b.kind === "text" ? pieces(b.text).flatMap((p) => (p.math ? [p.value] : [])) : [],
  );
  return [...new Set(all)].filter((latex) => latex.trim() && !toOmml(latex));
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Twentieths of a point. */
const INCH = 1440;
const PAPER = { letter: [12240, 15840], a4: [11906, 16838] } as const;
/** 1/96" in the units of drawings. */
const EMU = 9525;
/** More lines than this don't have to stay on one page. */
const LONG = 22;

export function toDocx(page: Page, shots: Shots, paper: keyof typeof PAPER = "letter"): Uint8Array<ArrayBuffer> {
  const [wide, high] = PAPER[paper];
  const roomPx = ((wide - 2 * INCH) / INCH) * 96;
  const media: { name: string; shot: Shot }[] = [];

  const run = (t: string, props = "") => (t ? `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${escapeXml(t)}</w:t></w:r>` : "");
  const picture = (shot: Shot, label: string): string => {
    const id = media.push({ name: `image${media.length + 1}.${shot.type}`, shot });
    const scale = Math.min(1, roomPx / shot.w, 800 / shot.h);
    const [cx, cy] = [shot.w, shot.h].map((n) => Math.max(1, Math.round(n * scale * EMU)));
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}" descr="${escapeXml(label)}"/>` +
      `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${media[id - 1].name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="rIdImage${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    );
  };
  const math = (latex: string): string => {
    if (!latex.trim()) return "";
    const shot = shots.math.get(latex);
    return toOmml(latex) ?? (shot ? picture(shot, latex) : run(latex));
  };
  /** The order of these is fixed: style, keeping together, new page, list, border, spacing, indent. */
  const paragraph = (inside: string, props = "") => `<w:p>${props && `<w:pPr>${props}</w:pPr>`}${inside}</w:p>`;

  const body: string[] = [];
  const { header } = page;
  const filled = header ? [["Name", header.name], ["Class", header.course], ["Date", header.date]].filter(([, v]) => v.trim()) : [];
  for (const [label, value] of filled) body.push(paragraph(run(`${label}: `, "<w:b/>") + run(value), '<w:spacing w:after="0"/>'));
  if (page.title) body.push(paragraph(run(page.title), '<w:pStyle w:val="Title"/>'));
  if (page.subtitle) body.push(paragraph(run(page.subtitle), '<w:pStyle w:val="Subtitle"/>'));

  page.blocks.forEach((b, at) => {
    const next = page.blocks[at + 1];
    const start = b.newPage ? "<w:pageBreakBefore/>" : "";
    // What is said or shown over a question stays with it.
    const withNext = next && !next.newPage && next.kind !== "divider" ? "<w:keepNext/>" : "";
    switch (b.kind) {
      case "math": {
        const lines = b.lines.filter((l) => l.latex.trim());
        if (!lines.length && start) body.push(paragraph("", start));
        lines.forEach((l, i) => {
          const last = i === lines.length - 1;
          const keep = !last && lines.length <= LONG ? "<w:keepNext/>" : "";
          body.push(paragraph(math(l.latex), `${keep}${i ? "" : start}<w:spacing w:after="${last ? 240 : 80}"/>`));
        });
        break;
      }
      case "text":
        if (!b.text.trim()) break;
        b.text.split("\n").forEach((source, i, all) => {
          const line = parseLine(source);
          const inside = pieces(line.body).map((p) => (p.math ? math(p.value) : run(p.value))).join("");
          const style = line.kind === "h1" ? '<w:pStyle w:val="Heading1"/>' : line.kind === "h2" ? '<w:pStyle w:val="Heading2"/>' : "";
          const keep = style || i === all.length - 1 ? withNext : "";
          const list = line.kind === "ul" ? `<w:numPr><w:ilvl w:val="${line.indent}"/><w:numId w:val="1"/></w:numPr>` : "";
          const left = 360 * (line.indent + 1);
          // Numbers stay as they were written: "3." or "b)", wherever the list starts.
          const numbered = line.kind === "ol";
          const indent = numbered ? `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs>` : "";
          const hang = numbered ? `<w:ind w:left="${left}" w:hanging="360"/>` : "";
          const spacing = style ? "" : `<w:spacing w:after="${i === all.length - 1 ? 160 : 40}"/>`;
          const mark = numbered ? `${run(line.marker)}<w:r><w:tab/></w:r>` : "";
          body.push(paragraph(mark + inside, `${style}${keep}${i ? "" : start}${list}${indent}${spacing}${hang}`));
        });
        break;
      case "divider":
        body.push(paragraph("", `${start}<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr><w:spacing w:after="200"/>`));
        break;
      case "division":
      case "sketch":
      case "picture": {
        const shot = shots.blocks.get(b.id);
        const label = b.kind === "sketch" ? "Graph" : b.kind === "division" ? "Division table" : "Picture";
        const keep = b.kind === "picture" ? withNext : "";
        body.push(paragraph(shot ? picture(shot, label) : run(`[${label}]`), `${keep}${start}<w:spacing w:after="200"/>`));
      }
    }
  });

  const document = `${XML}<w:document ${NS}><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="${wide}" w:h="${high}"/><w:pgMar w:top="${INCH}" w:right="${INCH}" w:bottom="${INCH}" w:left="${INCH}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const relation = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  return zip([
    {
      name: "[Content_Types].xml",
      data: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${["document.main", "styles", "numbering", "settings"].map((p) => `<Override PartName="/word/${p.split(".")[0]}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${p}+xml"/>`).join("")}</Types>`,
    },
    { name: "_rels/.rels", data: `${XML}<Relationships xmlns="${RELS}">${relation("rId1", `${OFFICE}/officeDocument`, "word/document.xml")}</Relationships>` },
    { name: "word/document.xml", data: document },
    {
      name: "word/_rels/document.xml.rels",
      data: `${XML}<Relationships xmlns="${RELS}">${["styles", "numbering", "settings"].map((p) => relation(`rId${p}`, `${OFFICE}/${p}`, `${p}.xml`)).join("")}${media.map((m, i) => relation(`rIdImage${i + 1}`, `${OFFICE}/image`, `media/${m.name}`)).join("")}</Relationships>`,
    },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/numbering.xml", data: NUMBERING },
    { name: "word/settings.xml", data: SETTINGS },
    ...media.map((m) => ({ name: `word/media/${m.name}`, data: m.shot.data })),
  ]);
}

const heading = (id: string, name: string, size: number, before: number, after: number, more = "", run = "<w:b/>") =>
  `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="${after}"/>${more}</w:pPr><w:rPr>${run}<w:sz w:val="${size}"/></w:rPr></w:style>`;

const STYLES = `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${heading("Title", "Title", 36, 120, 60)}${heading("Subtitle", "Subtitle", 24, 0, 200, "", '<w:color w:val="555555"/>')}${heading("Heading1", "heading 1", 30, 240, 100, '<w:outlineLvl w:val="0"/>')}${heading("Heading2", "heading 2", 25, 200, 80, '<w:outlineLvl w:val="1"/>')}</w:styles>`;

const NUMBERING = `${XML}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1, 2, 3, 4].map((i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${i % 2 ? "◦" : "•"}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const SETTINGS = `${XML}<w:settings ${NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;
