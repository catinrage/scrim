/**
 * A test run's minute of sound (`--boot-sound[=old-rain]`; desktop/sound-check.ts runs one and judges it): once every
 * program is built, the page — muted, so nobody hears it — plays a short scripted minute while its own meter listens
 * to the buses and the master chain (`__scrim.ext.audio.meter()`: src/audio/meter.ts), and what the meter kept is
 * posted as `{ stage: "sound" }`.
 *
 * The minute, a phase of the meter each:
 *
 *  - **clear**, then each **weather** for a few seconds — windy, mist, rain, storm (a strike of lightning in it),
 *    snow, blizzard — heard from under the open sky (the player is put there: a roof overhead muffles the rain and
 *    keeps the wind out), with the match's bots fighting on (the check starts a Team Deathmatch: they come back and
 *    fight for as long as it lasts) and the player, whom nothing can hurt, firing all the while: whatever the bots
 *    are at, there are shots, casings and their echoes on the effects' bus and in the reverb;
 *  - **roof**: rain again, the player put under the nearest roof and walked along it;
 *  - **paused** and **resumed**: the pause menu's key stops the game and lets it go on, and its sound with it;
 *  - **change** and **second**: the match is left for another (the sandbox, in rain) — the engine, its master chain
 *    and its meter go on; the first is the leaving and the making, the second the new match being played.
 *
 * With `old-rain` the rain's texture has its first length (`__scrim.ext.audio.oldRain`), the one that silenced the
 * app: the check must hear that fault, and see the engine's guard heal it.
 *
 * This file drives the page through `read` alone — in the app, the window's `executeJavaScript`; the shot harness
 * plays the same minute in its Chrome with a page's `evaluate` (tools/scenarios/sound.ts `sound-minute`) — and has
 * nothing of Electron in it. None of it runs outside a test run.
 */
import type { AudioStats } from "../src/audio/director";
import type { MeterReport } from "../src/audio/meter";
import type { PageRead } from "./frame-report";
import { keyScript, LAYER_SCRIPT, OVERLAY_KEYS } from "./frames";

/** The weathers played, in order, each with the wind it is played in (m/s). */
export const SOUND_WEATHERS: readonly (readonly [weather: string, wind: number])[] = [
  ["windy", 9],
  ["mist", 1.5],
  ["rain", 3.5],
  ["storm", 7],
  ["snow", 2],
  ["blizzard", 11],
];
/** How long each phase is listened to (ms). */
const CLEAR_MS = 4000;
const WEATHER_MS = 5000;
const ROOF_MS = 5000;
const WALK_MS = 1500;
const PAUSED_MS = 2000;
const RESUMED_MS = 3000;
const SECOND_MS = 6000;
/** How long the audio may take to start, and the second match to be made and drawn (ms). */
const START_MS = 8000;
const MATCH_MS = 90_000;
/** After the beds are made, before they are listened to: they swell from nothing (ms). */
const SWELL_MS = 1500;
/** After a key: how long the game may take to read it and show what it asked for (ms). */
const KEY_MS = 2500;
/** The second match: the sandbox in the same page, opened in rain. */
export const SECOND_MATCH = "map=dust-yard&bots=2v2&weather=rain";

export interface SoundOptions {
  /** The rain's texture at its first length: the fault that silenced the app, played on purpose. */
  readonly oldRain: boolean;
}

/** `--boot-sound`'s value ("" or absent: the plain minute; `old-rain`), or null for anything else. */
export function soundOptions(raw: string | null): SoundOptions | null {
  const words = (raw ?? "").split(",").filter((w) => w !== "");
  if (words.some((w) => w !== "old-rain")) return null;
  return { oldRain: words.includes("old-rain") };
}

/** What a sound run posts. */
export interface SoundRun {
  /** Why the minute could not be played to its end (null: it was). */
  readonly error: string | null;
  readonly options: SoundOptions;
  /** What the page's meter kept, phase by phase (null: the minute never started). */
  readonly report: MeterReport | null;
  /** The audio's own account at the end (`__scrim.ext.audio.stats()`). */
  readonly stats: AudioStats | null;
  /** What the script did on the way that a reader of the report should know. */
  readonly notes: readonly string[];
}

const A = "window.__scrim.ext.audio";
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** In the page: the match's settings changed (the sandbox panel's way), and the weather brought to them at once. */
const settings = (fields: Readonly<Record<string, unknown>>): string =>
  `(() => { const g = window.__scrim.game; Object.assign(g.settings, ${JSON.stringify(fields)}); g.applySettings(); const w = window.__scrim.ext.weather; if (w) w.settle(); return true; })()`;
const mark = (name: string): string => `(${A}.meter().mark(${JSON.stringify(name)}), true)`;
/**
 * In the page: the player put on the walkable roofed tile nearest to it that has another to its east (so a step
 * that way stays under the roof); where that is, or null without a player or a roof.
 */
const UNDER_ROOF =
  "(() => { const s = window.__scrim; const g = s.game; const map = g.sim.map; const me = s.soldier(); if (!me) return null; const open = (x, y) => map.isCovered(x, y) && !map.isSolid(x, y); " +
  "let best = null; let near = Infinity; for (let y = 1; y < map.data.h - 1; y++) for (let x = 1; x < map.data.w - 2; x++) { if (!open(x, y) || !open(x + 1, y)) continue; const d = Math.hypot(x + 0.5 - me.x, y + 0.5 - me.y); if (d < near) { near = d; best = { x: x + 0.5, y: y + 0.5 }; } } " +
  "if (best) s.teleport(best.x, best.y); return best; })()";
/**
 * In the page: the player put on the walkable tile nearest to it with the open sky over it and over every tile round
 * it; where that is, or null without a player or such a tile.
 */
const IN_THE_OPEN =
  "(() => { const s = window.__scrim; const map = s.game.sim.map; const me = s.soldier(); if (!me) return null; const sky = (x, y) => !map.isCovered(x, y) && !map.isSolid(x, y); " +
  "let best = null; let near = Infinity; for (let y = 2; y < map.data.h - 2; y++) for (let x = 2; x < map.data.w - 2; x++) { let open = true; for (let dy = -1; dy <= 1 && open; dy++) for (let dx = -1; dx <= 1; dx++) if (!sky(x + dx, y + dy)) { open = false; break; } " +
  "if (!open) continue; const d = Math.hypot(x + 0.5 - me.x, y + 0.5 - me.y); if (d < near) { near = d; best = { x: x + 0.5, y: y + 0.5 }; } } " +
  "if (best) s.teleport(best.x, best.y); return best; })()";
const COVERED = "(() => { const s = window.__scrim; const me = s.soldier(); return me ? s.game.sim.map.isCovered(Math.floor(me.x), Math.floor(me.y)) : null; })()";
const READY = "(window.__scrim && window.__scrim.ready && window.__scrim.screen === 'playing') === true";
/** In the page: the player's trigger held (through the debug API's own `hold`), and every key let go. */
const FIRE = "(window.__scrim.hold({ buttons: window.__scrim.BUTTON.Fire }), true)";
const LET_GO = "(window.__scrim.hold(null), true)";

/** Wait until `condition` (page JS) holds, asking every tenth of a second; false after `ms`. */
async function until(read: PageRead, condition: string, ms: number, gone: () => boolean, wait: (ms: number) => Promise<void>): Promise<boolean> {
  for (let waited = 0; waited <= ms && !gone(); waited += 100) {
    if ((await read(condition)) === true) return true;
    await wait(100);
  }
  return false;
}

function parse<T>(raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * Play the minute in the page behind `read` and give back what its meter kept. `gone`: the page is no more (the run
 * ends where it is). `wait`: how the minute's time passes (a test's passes at once).
 */
export async function soundReport(read: PageRead, options: SoundOptions, gone: () => boolean = () => false, wait: (ms: number) => Promise<void> = sleep): Promise<SoundRun> {
  const notes: string[] = [];
  const end = async (error: string | null): Promise<SoundRun> => {
    const report = parse<MeterReport>(await read(`JSON.stringify(${A}.meter().report())`));
    const stats = parse<AudioStats>(await read(`JSON.stringify(${A}.stats())`));
    await read(`(${A}.meter().stop(), true)`);
    return { error, options, report, stats, notes };
  };
  /**
   * Bring the game to the match ("none") or under its pause menu, by the key that opens and leaves it; whether it got
   * there. The key is read by the game's next frame: it is pressed again only once the page has had its time to
   * answer the last press (a second press too soon would undo the first).
   */
  const toLayer = async (want: "none" | "pause"): Promise<boolean> => {
    for (let tries = 0; tries < 3; tries++) {
      if ((await read(LAYER_SCRIPT)) === want) return true;
      await read(keyScript(OVERLAY_KEYS.pause));
      if (await until(read, `${LAYER_SCRIPT} === ${JSON.stringify(want)}`, KEY_MS, gone, wait)) return true;
    }
    return false;
  };
  /** Listen for `ms`; false: the page went away meanwhile. */
  const listen = async (ms: number): Promise<boolean> => {
    await wait(ms);
    return !gone();
  };

  // The audio: started without a gesture (the run's autoplay policy allows it), and a player nothing can hurt.
  if ((await read(`typeof ${A}.meter === "function"`)) !== true) return { error: "the page has no sound meter (`__scrim.ext.audio.meter`): a build from before it", options, report: null, stats: null, notes };
  await read(`${A}.unlock()`);
  if (!(await until(read, `${A}.stats().state === "running"`, START_MS, gone, wait))) return { error: `the audio context did not start (it is ${String(await read(`${A}.stats().state`))})`, options, report: null, stats: null, notes };
  await read(settings({ godMode: true, botsAi: true, weather: "clear", weatherIntensity: 1, windStrength: 3 }));
  if (!(await read(IN_THE_OPEN))) notes.push("the player could not be put under the open sky: the weathers were heard from where it stood");
  // (The beds are made by the first frame that finds the audio running, and swell from nothing.)
  if (!(await until(read, `${A}.stats().ambience === true`, START_MS, gone, wait))) return { error: "the world's beds did not start: no frame found the audio running", options, report: null, stats: null, notes };
  await wait(SWELL_MS);
  if (options.oldRain) {
    await read(`(${A}.oldRain(true), true)`);
    notes.push("the rain's texture has its first length (129600 frames at 48 kHz): the fault is played on purpose");
  }
  if ((await read(`${A}.meter().start("clear")`)) !== true) return { error: "the meter did not start", options, report: null, stats: null, notes };
  await read(FIRE);
  if (!(await listen(CLEAR_MS))) return end("the page went away");

  // Each weather, the bots fighting on.
  for (const [weather, wind] of SOUND_WEATHERS) {
    await read(settings({ weather, weatherIntensity: 1, windStrength: wind }));
    await read(mark(weather));
    if (weather === "storm") await read("(window.__scrim.ext.weather.strike(300), true)");
    if (!(await listen(WEATHER_MS))) return end("the page went away");
  }

  // Under a roof in the rain, and along it.
  await read(settings({ weather: "rain", weatherIntensity: 1, windStrength: 3.5 }));
  const roof = (await read(UNDER_ROOF)) as { x: number; y: number } | null;
  if (!roof) notes.push("no roof to stand under on this map (or no player): the roof phase was played in the open");
  await read(mark("roof"));
  await read("(window.__scrim.hold({ moveX: 1, moveY: 0 }), true)");
  await wait(WALK_MS);
  await read(LET_GO);
  if (roof && (await read(COVERED)) !== true) notes.push("the walk under the roof ended in the open");
  if (!(await listen(ROOF_MS - WALK_MS))) return end("the page went away");

  // A pause and a resume, by the pause menu's own key: the world's sound is held, and goes on.
  if (!(await toLayer("pause"))) notes.push("the pause menu did not open");
  await read(mark("paused"));
  await wait(PAUSED_MS);
  if (!(await toLayer("none"))) notes.push("the pause menu did not close");
  await read(mark("resumed"));
  if (!(await listen(RESUMED_MS))) return end("the page went away");

  // The match left for another: the engine, its master chain and its meter go on.
  await read(mark("change"));
  await read(`(window.__scrim.ext.session.play(${JSON.stringify(SECOND_MATCH)}), true)`);
  await wait(300);
  if (!(await until(read, READY, MATCH_MS, gone, wait))) return end(`the second match did not start (the page shows "${String(await read("window.__scrim && window.__scrim.screen"))}")`);
  await read(settings({ godMode: true, botsAi: true }));
  if (!(await read(IN_THE_OPEN))) notes.push("the player could not be put under the open sky in the second match");
  await read(mark("second"));
  await read(FIRE);
  if (!(await listen(SECOND_MS))) return end("the page went away");
  await read(LET_GO);
  return end(null);
}
