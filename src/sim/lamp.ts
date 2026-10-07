/**
 * A soldier's own light — a lamp worn on the body (`WornDef.lamp`: the flashlight on its shoulder strap) — as the
 * sim has it: where it shines from and which way (`lampBeam`), and how much of it reaches a point (`beamShare`: the
 * soft cone of core/light-cone.ts). The dark rule (sim/dark-sight.ts: who stands lit in a beam, the spill round it),
 * Nightfall's glare, the interest filter (sim/interest/bodies.ts: whose light a player sees) and the client's light
 * (client/rig/lamp-light.ts) all ask these, so what is drawn lit is what the rules call lit (principle 3).
 *
 * - **Where**: the lamp's place on the body — `forward` and `left` of its centre in its facing (`aim`), `lean`
 *   further ahead in a full crouch —, `below` its eyes (sim/stance.ts `eyeHeight`: the stance's eyes and the lift),
 *   so 1.45 m up standing and under a low wall's top crouched (D27), as the eyes are. Leant into a wall (a crouch
 *   against it), it is pulled back to just in front of the wall's face, along the line from the body's centre: it
 *   lights the room, never the far side (the client's own rule for a light carried on a body: rig/light-out.ts).
 * - **Which way**: its facing, pitched `pitch` down: the pool on the floor starts ahead of the feet.
 * - **How much**: `coneShare` of the angle off that axis, out to `range` (m, straight from the lamp); none past it.
 *
 * Its light shines while it is switched on (`Soldier.flashlight`, F) and a lamp is worn (`wornLamp`: without one F
 * does nothing, and taking it off puts the light out — sim/soldier-step.ts). A body whose kit a client is not told
 * (another's, known only by its light) shines from the first lamp the items' registry holds (`firstLamp`: the
 * flashlight, the only one there is).
 */
import { coneShare } from "../core/light-cone";
import * as smath from "../core/smath";
import { traceLine, type HeightQuery } from "./hitscan";
import { ITEMS } from "./content";
import type { ItemDef, LampDef } from "./items/types";
import type { KnownSoldier } from "./known";
import { eyeHeight } from "./stance";

/** Where a lamp shines from (m, world: x, y and z over the floor), its unit axis, and its cone's cosines. */
export interface LampBeam {
  x: number;
  y: number;
  z: number;
  ax: number;
  ay: number;
  az: number;
  /** The cosines of its core's half-angle and of its edge's (coneShare's). */
  ci: number;
  co: number;
  /** How far it lights (m), and how strong it is beside a flashlight (LampDef.power). */
  range: number;
  power: number;
}

export const lampBeam0 = (): LampBeam => ({ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0, ci: 1, co: 1, range: 0, power: 1 });

/** The lamp `s` wears (an item worn whose definition has a `lamp`: the flashlight), or null. */
export function wornLamp(s: Readonly<Pick<KnownSoldier, "items">>): LampDef | null {
  for (const it of s.items) {
    const lamp = ITEMS.find(it.def)?.worn?.lamp;
    if (lamp) return lamp;
  }
  return null;
}

/** The first item in the registry that is a lamp: what a body whose kit is not known shines from (the flashlight). */
export function firstLamp(): ItemDef | null {
  for (const d of ITEMS.all) if (d.worn?.lamp) return d;
  return null;
}

/** The lamp `s`'s light shines from now, or null: its light is off. (One whose kit is not known: `firstLamp`'s.) */
export function shiningLamp(s: Readonly<Pick<KnownSoldier, "items" | "flashlight">>): LampDef | null {
  return s.flashlight ? (wornLamp(s) ?? firstLamp()?.worn?.lamp ?? null) : null;
}

/** What `lampBeam` reads of a soldier. */
export type LampBearer = Readonly<Pick<KnownSoldier, "x" | "y" | "aim" | "crouch" | "lift" | "actor">>;

/** How far a lamp leant into a wall stays from its face (m: as rig/light-out.ts keeps a carried light). */
const CLEARANCE = 0.04;
/** A lamp no further than this from its bearer's centre is inside its body (a soldier's circle: 0.3 m), never in a wall. */
const INSIDE = 0.29;

/** A lamp's fixed numbers, worked out once: its pitch's cosine and sine, its cone's cosines. */
interface LampTrig {
  readonly level: number;
  readonly down: number;
  readonly ci: number;
  readonly co: number;
}
const TRIG = new WeakMap<LampDef, LampTrig>();

function trigOf(lamp: LampDef): LampTrig {
  let t = TRIG.get(lamp);
  if (!t) {
    t = { level: smath.cos(lamp.pitch), down: smath.sin(lamp.pitch), ci: smath.cos(lamp.inner), co: smath.cos(lamp.outer) };
    TRIG.set(lamp, t);
  }
  return t;
}

/** Where `s`'s `lamp` shines from and which way, into `out` (see the file's comment); `map`: kept out of its walls. */
export function lampBeam(s: LampBearer, lamp: LampDef, out: LampBeam, map?: HeightQuery): LampBeam {
  const c = s.crouch < 0 ? 0 : s.crouch > 1 ? 1 : s.crouch;
  const fx = smath.cos(s.aim);
  const fy = smath.sin(s.aim);
  const ahead = lamp.forward + lamp.lean * c;
  // (y is down the screen: the left of a facing (fx, fy) is (fy, −fx).)
  out.x = s.x + fx * ahead + fy * lamp.left;
  out.y = s.y + fy * ahead - fx * lamp.left;
  out.z = eyeHeight(s) - (lamp.below.stand + (lamp.below.crouch - lamp.below.stand) * c);
  const t = trigOf(lamp);
  out.ax = fx * t.level;
  out.ay = fy * t.level;
  out.az = -t.down;
  out.ci = t.ci;
  out.co = t.co;
  out.range = lamp.range;
  out.power = lamp.power ?? 1;
  if (map) keepOut(map, s.x, s.y, out);
  return out;
}

/** Lamp `b`, carried from (x, y), pulled back to just in front of a wall at least as tall as itself that it pokes into. */
function keepOut(map: HeightQuery, x: number, y: number, b: LampBeam): void {
  const len = smath.hypot(b.x - x, b.y - y);
  if (len <= INSIDE) return;
  const hit = traceLine(map, x, y, b.z, (b.x - x) / len, (b.y - y) / len, 0, len);
  if (!hit) return;
  const t = Math.max(0, hit.t - CLEARANCE) / len;
  b.x = x + (b.x - x) * t;
  b.y = y + (b.y - y) * t;
}

/** How much of beam `b`'s light reaches the point (x, y, z): its cone's share there (coneShare), 0 past its range. */
export function beamShare(b: Readonly<LampBeam>, x: number, y: number, z: number): number {
  const dx = x - b.x;
  const dy = y - b.y;
  const dz = z - b.z;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > b.range * b.range) return 0;
  if (d2 < 1e-8) return 1;
  const d = Math.sqrt(d2);
  return coneShare((dx * b.ax + dy * b.ay + dz * b.az) / d, b.ci, b.co);
}
