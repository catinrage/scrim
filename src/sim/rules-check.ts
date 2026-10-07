/**
 * Rules as an input (the `setRules` action, a match's options): checked and
 * held to their ranges before they reach the state. A key the rules do not
 * have is dropped; so is a value of the wrong kind (a number where a switch
 * is expected, NaN, ±Infinity); a number outside its range is clamped to it;
 * a bot difficulty the content does not have is dropped.
 *
 * What a rule's value must be is read off DEFAULT_RULES (a switch, a number,
 * an id, a list of ids), so a rule appended later is checked by its kind the
 * day it is added; `RANGES` adds the numbers' limits.
 */
import { BOT_DIFFICULTIES } from "./content";
import { DEFAULT_RULES, type SimRules } from "./state";
import { CLEAR_VISIBILITY } from "./weather";
import { WIND_LIMIT } from "./weather-mix";

type NumberRule = { [K in keyof SimRules]: SimRules[K] extends number ? K : never }[keyof SimRules];

/** The longest a delay or a protection may be (s): "never", for all a match cares. */
const FOREVER = 1e9;

/** Each numeric rule's range (a rule without one: any finite number ≥ 0). */
export const RANGES: Readonly<Partial<Record<NumberRule, readonly [number, number]>>> = {
  respawnDelay: [0, FOREVER],
  botRespawnDelay: [0, FOREVER],
  botViewHalfWidth: [1, 500],
  botViewHalfHeight: [1, 500],
  windX: [-WIND_LIMIT, WIND_LIMIT],
  windY: [-WIND_LIMIT, WIND_LIMIT],
  visibility: [0, CLEAR_VISIBILITY],
  stepHearing: [0, 4],
  rain: [0, 1],
  wet: [0, 1],
  dark: [0, 1],
  gloom: [0, 1],
  spawnProtection: [0, FOREVER],
  commandHold: [0, 640],
  friendlyFireScale: [0, 1],
  damageScale: [0, 10],
  centreHitScale: [0, 10],
  regenDelay: [0, 600],
  regenRate: [0, 1000],
  regenCap: [0, 1],
  spectate: [0, 2],
};

/** Rules that count whole things (ticks): rounded. */
const WHOLE: ReadonlySet<string> = new Set<NumberRule>(["commandHold", "spectate"]);

/** A rule that names a bot difficulty ("" in a team's list: the match's own). */
const difficulty = (v: unknown, allowNone: boolean): v is string => typeof v === "string" && ((allowNone && v === "") || BOT_DIFFICULTIES.has(v));

/**
 * The rules in `raw` that are rules, each as the sim takes it (see the header). The result shares nothing with `raw`.
 */
export function cleanRules(raw: unknown): Partial<SimRules> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== "object") return out;
  const defaults = DEFAULT_RULES as unknown as Readonly<Record<string, unknown>>;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Object.hasOwn(defaults, key)) continue;
    const kind = defaults[key];
    if (key === "botDifficulty") {
      if (difficulty(value, false)) out[key] = value;
    } else if (key === "teamBotDifficulty") {
      if (Array.isArray(value)) out[key] = value.map((v) => (difficulty(v, true) ? v : ""));
    } else if (typeof kind === "boolean") {
      if (typeof value === "boolean") out[key] = value;
    } else if (typeof kind === "number") {
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      const [lo, hi] = RANGES[key as NumberRule] ?? [0, FOREVER];
      const v = Math.min(hi, Math.max(lo, value));
      out[key] = WHOLE.has(key) ? Math.round(v) : v;
    } else if (typeof kind === "string") {
      if (typeof value === "string") out[key] = value;
    }
  }
  return out as Partial<SimRules>;
}
