/**
 * Metadata parsed from the top of a community custom-game script (`.ts`/`.js` in `%APPDATA%\Scrim\addons\`).
 *
 * Authors may declare optional `@title`, `@blurb`, `@mode`, and `@map` tags in comments near the top of the file:
 *   // @title Gun Game
 *   // @blurb Climb through every weapon — one kill per tier, finish with the knife.
 *   // @mode dm
 *   // @map dust-yard
 *
 * Missing tags fall back cleanly to the filename and sensible defaults (`dm` on `dust-yard`), so any plain `.ts`/`.js`
 * drop-in works out of the box without boilerplate.
 */

export interface AddonMeta {
  /** Bare filename in `addons/` (e.g. `"gun-game.ts"`). */
  readonly file: string;
  readonly title: string;
  readonly blurb: string;
  /** Preferred base mode id (validated against registered modes by callers; default `"dm"`). */
  readonly mode: string;
  /** Preferred map id (validated against registered maps by callers; absent: base mode's default). */
  readonly map?: string;
}

const DEFAULT_BLURB = "Community custom script from your addons folder.";
const DEFAULT_BASE_MODE = "dm";
const HEADER_LINES = 40;
const TAG_RE = /(?:^|\s)@(title|blurb|mode|map)\s+([^\r\n*]+)/i;

/** Turn `"gun-game.ts"` or `"zombie_siege.js"` into `"Gun Game"` / `"Zombie Siege"`. */
export function titleFromFile(file: string): string {
  const stem = file.replace(/\.m?[jt]s$/i, "").replace(/[-_]+/g, " ").trim();
  if (stem === "") return file;
  return stem.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/** Extract optional `@title`, `@blurb`, `@mode`, `@map` tags from the top of `code`. */
export function parseAddonMeta(file: string, code: string): AddonMeta {
  let title = "";
  let blurb = "";
  let mode = "";
  let map = "";
  const lines = code.split(/\r?\n/, HEADER_LINES);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("//") && !trimmed.startsWith("/*") && !trimmed.startsWith("*")) continue;
    const m = TAG_RE.exec(trimmed);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.replace(/\*\/.*$/, "").trim();
    if (!val) continue;
    if (key === "title" && !title) title = val.slice(0, 48);
    else if (key === "blurb" && !blurb) blurb = val.slice(0, 120);
    else if (key === "mode" && !mode) mode = val.split(/\s+/)[0]!.toLowerCase();
    else if (key === "map" && !map) map = val.split(/\s+/)[0]!.toLowerCase();
  }
  return {
    file,
    title: title || titleFromFile(file),
    blurb: blurb || DEFAULT_BLURB,
    mode: mode || DEFAULT_BASE_MODE,
    ...(map ? { map } : {}),
  };
}
