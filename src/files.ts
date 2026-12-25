import { exportAllJson, exportCurrentJson, importJson } from "./store/notebook";
import { toast } from "./store/ui";

export function download(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const asJson = (json: string) => new Blob([json], { type: "application/json" });

export async function exportCurrent() {
  const file = await exportCurrentJson();
  if (file) download(file.name, asJson(file.json));
}

/** When the last backup was, or the last time we asked for one. */
const BACKUP_KEY = "hypatia.backup";
const TWO_WEEKS = 14 * 24 * 60 * 60 * 1000;

function noteBackup() {
  try {
    localStorage.setItem(BACKUP_KEY, String(Date.now()));
  } catch {
    // storage unavailable: no reminders then
  }
}

export async function exportEverything() {
  const file = await exportAllJson();
  download(file.name, asJson(file.json));
  noteBackup();
  if (file.unreadable) {
    const some = file.unreadable === 1 ? "1 page that can't be opened is" : `${file.unreadable} pages that can't be opened are`;
    toast(`Backup downloaded. ${some} in it as stored.`, { kind: "error" });
  } else toast("Backup downloaded");
}

/** Pages are only in this browser, and clearing its data takes them along. */
export function remindBackup() {
  let last: number;
  try {
    last = Number(localStorage.getItem(BACKUP_KEY));
  } catch {
    return;
  }
  if (last && Date.now() - last < TWO_WEEKS) return;
  noteBackup(); // the first time, this only starts the count
  if (last)
    toast("Your pages are only in this browser. It's been a while since you backed them up.", {
      action: { label: "Back up", run: () => void exportEverything() },
      seconds: 20,
    });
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

/** Questions are kept whole on paper. One that takes most of a page isn't, or
 *  it would leave the page before it half empty. */
export function markLong() {
  for (const block of document.querySelectorAll<HTMLElement>(".blocks > .block-math"))
    block.toggleAttribute("data-long", block.offsetHeight > 600);
}

/** The browser's print dialog, which also saves PDFs. The print styles are at
 *  the end of styles.css. */
export function printPage() {
  setTimeout(() => window.print(), 50); // once the palette is off the screen
}
