/**
 * Convert any Hypatia export to the current format.
 *
 *   pnpm convert <in.json> [out.json]
 *
 * Without out.json the result is written next to the input as
 * <name>.v6.json. A file holding several pages is written as a backup
 * ({ pages: [...] }); a single page as { page: {...} }.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { MigrationError, exportAll, exportPage, migrate, picturesIn } from "../src/format/migrate";
import { FORMAT_VERSION } from "../src/format/schema";

function main(argv: string[]): number {
  const [input, output] = argv;
  if (!input || input === "-h" || input === "--help") {
    console.log("Usage: pnpm convert <in.json> [out.json]");
    return input ? 0 : 1;
  }
  const inPath = resolve(input);
  const outPath = output
    ? resolve(output)
    : join(dirname(inPath), `${basename(inPath, extname(inPath))}.v${FORMAT_VERSION}.json`);

  let json: unknown;
  try {
    json = JSON.parse(readFileSync(inPath, "utf8"));
  } catch (e) {
    console.error(`Could not read ${inPath} as JSON: ${(e as Error).message}`);
    return 1;
  }

  try {
    const pages = migrate(json);
    const pictures = picturesIn(json);
    const file = pages.length === 1 ? exportPage(pages[0], pictures) : exportAll(pages, pictures);
    writeFileSync(outPath, JSON.stringify(file, null, 2) + "\n", "utf8");
    for (const p of pages) {
      const lines = p.blocks.reduce((n, b) => n + (b.kind === "math" ? b.lines.length : 0), 0);
      console.log(`✓ "${p.title}": ${p.blocks.length} blocks, ${lines} math lines`);
    }
    console.log(`Wrote ${outPath}`);
    return 0;
  } catch (e) {
    if (e instanceof MigrationError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
}

process.exit(main(process.argv.slice(2)));
