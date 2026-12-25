import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";

/** Writes the service worker once the app is built, with a list of every file
 *  in it, so that one visit is enough to work offline afterwards. */
export function offline(): Plugin {
  let out = "";
  return {
    name: "hypatia-offline",
    apply: "build",
    configResolved(config) {
      out = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== "sw.js" && !f.name.endsWith(".map"))
        .map((f) => join(f.parentPath, f.name).slice(out.length + 1).replaceAll("\\", "/"))
        .sort();
      const hash = createHash("sha256");
      for (const file of files) hash.update(file).update(readFileSync(join(out, file)));
      const worker = readFileSync(join(import.meta.dirname, "sw.js"), "utf8")
        .replace('"__FILES__"', () => JSON.stringify(files.map((f) => `./${f}`)))
        .replace("__CACHE__", `hypatia-${hash.digest("hex").slice(0, 12)}`);
      writeFileSync(join(out, "sw.js"), worker);
    },
  };
}
