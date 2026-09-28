/**
 * How the golden logs are written (foundation §5.1). The format is part of
 * the recorded logs: change it only in a commit that re-records them and
 * says why.
 *
 * - An event line: `<tick> <type> <field>=<value> …` — today's 30 event types
 *   only, each with today's fields in the fixed order of EVENT_FIELDS. Types
 *   and fields a later step appends are left out (outside the comparison), so
 *   EVENT_FIELDS never grows. The tick is the state's when it was emitted.
 * - Numbers to 12 significant digits, the shortest way JavaScript writes the
 *   rounded value (`num`): stable in every engine (toPrecision is exact by the
 *   spec), -0 written as 0; an absent optional field is `~`.
 * - The canonical view (view.ts) as lines, and its FNV-1a digest (`digest`).
 */
import type { SimEventMap, SimEventType } from "../../src/sim/events";

/** Today's 30 event types and their fields, in the order the logs write them. */
export const EVENT_FIELDS = {
  spawn: ["soldierId", "team", "x", "y", "angle"],
  step: ["soldierId", "x", "y", "foot", "surface", "speed", "loud"],
  shot: ["soldierId", "weapon", "x", "y", "z", "angle", "burst", "mag", "tracer", "spread"],
  bullet: ["soldierId", "weapon", "x0", "y0", "x1", "y1", "z", "tracer", "end"],
  impact: ["soldierId", "weapon", "x", "y", "z", "nx", "ny", "nz", "surface", "ricochet"],
  hit: ["targetId", "targetKind", "attackerId", "source", "damage", "armourDamage", "hpLeft", "x", "y", "z", "angle", "headshot", "distance"],
  death: ["victimId", "victimKind", "killerId", "source", "x", "y", "angle", "headshot"],
  dummyReset: ["dummyId"],
  whizz: ["soldierId", "shooterId", "x", "y", "distance"],
  dryfire: ["soldierId", "weapon"],
  reload: ["soldierId", "weapon", "stage"],
  switch: ["soldierId", "slot", "from", "to", "drawTime"],
  melee: ["soldierId", "heavy", "angle"],
  scope: ["soldierId", "level"],
  flashlight: ["soldierId", "on"],
  pin: ["soldierId", "kind"],
  throw: ["soldierId", "grenadeId", "kind", "lob", "x", "y", "z", "vx", "vy", "vz"],
  bounce: ["grenadeId", "kind", "x", "y", "z", "nx", "ny", "nz", "surface", "speed"],
  rest: ["grenadeId", "kind", "x", "y", "z"],
  explode: ["grenadeId", "ownerId", "x", "y", "z", "radius"],
  flash: ["grenadeId", "ownerId", "x", "y", "z"],
  blind: ["soldierId", "amount", "fromX", "fromY"],
  smoke: ["grenadeId", "smokeId", "x", "y", "radius", "duration"],
  smokeEnd: ["smokeId"],
  drop: ["soldierId", "dropId", "weapon", "x", "y", "vx", "vy"],
  pickup: ["soldierId", "dropId", "weapon", "fromRack"],
  leave: ["soldierId"],
  reset: ["seed"],
  smokeCarve: ["smokeId", "source", "ax", "ay", "bx", "by", "radius", "refill"],
  push: ["grenadeId", "targetKind", "targetId", "x", "y", "z", "vx", "vy", "vz"],
} as const satisfies { readonly [K in SimEventType]?: readonly (keyof SimEventMap[K] & string)[] };

export type GoldenEventType = keyof typeof EVENT_FIELDS;
export const GOLDEN_EVENT_TYPES = Object.keys(EVENT_FIELDS) as GoldenEventType[];

/** A number to 12 significant digits (-0 is 0; NaN and ±Infinity by name). */
export function num(v: number): string {
  if (v === 0) return "0";
  if (!Number.isFinite(v)) return String(v);
  return String(Number(v.toPrecision(12)));
}

/** A field's value: numbers by `num`, identifiers as they are (other strings quoted), booleans, null, `~` when absent. */
export function val(v: unknown): string {
  switch (typeof v) {
    case "number":
      return num(v);
    case "boolean":
      return v ? "true" : "false";
    case "string":
      return /^[\w.:+-]+$/.test(v) ? v : JSON.stringify(v);
    case "undefined":
      return "~";
    default:
      if (v === null) return "null";
      throw new Error(`The golden logs write numbers, strings, booleans and null; got ${JSON.stringify(v)}`);
  }
}

/** One event as a log line, or null for a type outside today's 30 (a later step's). */
export function eventLine(tick: number, type: string, payload: Readonly<Record<string, unknown>>): string | null {
  const fields: readonly string[] | undefined = EVENT_FIELDS[type as GoldenEventType];
  if (!fields) return null;
  let line = `${tick} ${type}`;
  for (const f of fields) line += ` ${f}=${val(payload[f])}`;
  return line;
}

/** `key=value` pairs of a view entry, in the order given. */
export const pairs = (entries: readonly (readonly [string, unknown])[]): string => entries.map(([k, v]) => `${k}=${val(v)}`).join(" ");

/** FNV-1a (32 bits) of a string's UTF-16 code units, as 8 hex digits. */
export function digest(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}
