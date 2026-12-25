import { exportAllJson, exportCurrentJson, importJson } from "./store/notebook";
import { toast } from "./store/ui";

function download(name: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportCurrent() {
  const file = await exportCurrentJson();
  if (file) download(file.name, file.json);
}

export async function exportEverything() {
  const file = await exportAllJson();
  download(file.name, file.json);
  toast("Backup downloaded");
}

/** Opens a file picker and imports every chosen file (any Hypatia format). */
export function pickAndImport() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.multiple = true;
  input.onchange = async () => {
    for (const file of input.files ?? []) {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        toast(`Couldn't import ${file.name}: it isn't valid JSON.`, { kind: "error" });
        continue;
      }
      await importJson(json, file.name);
    }
  };
  input.click();
}

/** The browser's print dialog, which also saves PDFs. The print styles are at
 *  the end of styles.css. */
export function printPage() {
  setTimeout(() => window.print(), 50); // once the palette is off the screen
}
