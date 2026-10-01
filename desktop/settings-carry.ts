/**
 * The game's settings follow the bundled build to a new origin (desktop/main.ts, once per profile). localStorage
 * belongs to an origin, so when the build packaged in the app is served on another one (its host renamed), what the
 * old origin holds stays in the profile, unseen by the game. Before the game first loads, the window therefore opens
 * an empty page on the old origin, reads its localStorage, opens an empty page on the new origin and writes there
 * what the new origin does not hold yet. The old origin keeps what it has.
 *
 * It must never keep the game from loading: every step has a deadline, and the caller logs a failure, loads the game
 * and tries again on the next start. The window is passed in as the two things done with it (tests pass a fake).
 */

/** The window, as far as the carry-over uses it. */
export interface SettingsPage {
  /** Open a URL in the window; done when the page has loaded. */
  load(url: string): Promise<unknown>;
  /** Run a script in the page; its value. */
  run(code: string): Promise<unknown>;
}

/** The file in a profile that says its settings were looked for on the old origin (and when, and what was found). */
export const CARRIED_FILE = "settings-carried.txt";
/** Where Chromium keeps a profile's localStorage: absent until a page of the profile has been opened. */
const STORAGE_FOLDER = "Local Storage";
/** The path of the empty page, on either origin (the bundle has no such file). */
const SETTINGS_PATH = "/__settings";
/**
 * How long one step (a page loaded, a script run) may take (ms): long enough for an app's very first launch, when
 * Windows is slow to start a new exe's processes.
 */
const STEP_MS = 10_000;

/** The empty page of an origin ("app://host"): where its localStorage is read or written without the game starting. */
export const settingsPage = (origin: string): string => `${origin}${SETTINGS_PATH}`;

/**
 * "done": the profile's file says the old origin was looked at; "none": a profile that held no data before this start
 * has nothing to carry (the caller writes the file); "due": look. To be asked before the profile is opened.
 */
export function carryState(profile: string, exists: (path: string) => boolean, join: (...parts: string[]) => string): "done" | "none" | "due" {
  if (exists(join(profile, CARRIED_FILE))) return "done";
  return exists(join(profile, STORAGE_FOLDER)) ? "due" : "none";
}

/** Every key and value of the page's localStorage. */
const READ_ALL = "(() => { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== null) out.push([k, localStorage.getItem(k)]); } return out; })()";

/** Write the entries the page's localStorage has no key for; how many were written. */
const writeMissing = (entries: readonly (readonly [string, string])[]): string =>
  `(() => { let n = 0; for (const [k, v] of ${JSON.stringify(entries)}) { if (localStorage.getItem(k) === null) { localStorage.setItem(k, v); n++; } } return n; })()`;

/** What a page answered READ_ALL with, as key and value pairs ([] for anything else). */
function pairs(value: unknown): [string, string][] {
  if (!Array.isArray(value)) return [];
  const out: [string, string][] = [];
  for (const entry of value as unknown[]) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || typeof entry[1] !== "string") return [];
    out.push([entry[0], entry[1]]);
  }
  return out;
}

/** `work`, or an error once `ms` have passed without it. */
function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: no answer in ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Carry the settings from one origin to another ("app://host"): how many the old one held and how many of them were
 * written to the new one. Throws when a step fails or does not answer; nothing more is done in the window then.
 */
export async function carryOverSettings(page: SettingsPage, from: string, to: string, stepMs = STEP_MS): Promise<{ found: number; written: number }> {
  await within(stepMs, `opening ${settingsPage(from)}`, page.load(settingsPage(from)));
  const found = pairs(await within(stepMs, `reading the settings of ${from}`, page.run(READ_ALL)));
  if (found.length === 0) return { found: 0, written: 0 };
  await within(stepMs, `opening ${settingsPage(to)}`, page.load(settingsPage(to)));
  const written = await within(stepMs, `writing the settings of ${to}`, page.run(writeMissing(found)));
  return { found: found.length, written: typeof written === "number" ? written : 0 };
}

type Handler = (req: { readonly url: string; readonly method: string }) => Response | Promise<Response>;

/**
 * `next` (the bundle's handler), with the empty settings page on every host of the scheme: no script, so nothing
 * runs on it but what the carry-over asks, and `background` so the window does not flash.
 */
export function withSettingsPage(background: string, next: Handler): Handler {
  return (req) => {
    let pathname = "";
    try {
      pathname = new URL(req.url).pathname;
    } catch {
      // Not a URL: the bundle's handler answers.
    }
    if (pathname !== SETTINGS_PATH) return next(req);
    return new Response(`<!doctype html><meta charset="utf-8"><title></title><body style="margin:0;background:${background}"></body>`, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  };
}
