/**
 * Who hears what: the one rule (docs/plan M2.2; principle 3 "one rule, one implementation"). Bots and guards, the
 * HUD's sound pings and noise rings ask it; a server's interest management and scripts will.
 *
 * A listener **hears a sound** (`hears`: how well, 0 for not at all) when it is within the sound's reach as it gets
 * to that ear:
 *
 * - **the sound's reach in the open** (m): its own (a `noise` says how far it carries, a blade's scream and a beam's
 *   hum are their items') or its kind's in the one table, SOUNDS — a shot, a shot through a suppressor, a running
 *   step, a blast;
 * - **the weather**: rain and wind mask a sound that says so (`masked`: a footstep; `rules.stepHearing`);
 * - **the ear**: a deafened listener hears less far (its `hearing` status mod), a keen one further (`keen`: a bot's
 *   difficulty);
 * - **what stands between** (`soundThrough`): every metre of wall-high solid on the straight line from the sound to
 *   the ear leaves a share of the reach, by what it is made of (MATERIALS `sound`: a metre of plaster a half, a
 *   wooden door's leaf more, rock less) — so a shut door muffles, a wall muffles more, two walls more still. What is
 *   lower than a standing body (a crate, sandbags, a low wall) a sound goes over; the tiles the sound and the ear are
 *   in never count (a door's own latch, a switch on its wall). However much stands between, a sound keeps
 *   HEARING.least of its reach: it finds its way round. A **loud** sound (`loud`: gunfire, a blast) defies that
 *   share of the cut: a wall takes less of a shot's reach than of a footstep's.
 *
 * It is the tiles' rule alone, like sight's: a shut door is a wall-high tile of its definition's material
 * (sim/doors/door.ts), an open one is floor — nothing here knows a door.
 *
 * What is not behind it: how loud the audio plays a sound (src/audio: its own curve and one muffle for any wall — but
 * a narrow, high tone's, a bomb's beep, which takes `soundThrough`'s share: audio/cue-table.ts `through`; a test holds
 * SOUNDS' `audible` to it), and a drone's buzz, which comes down through the air (sim/bot-drone.ts).
 *
 * Pure questions: nothing is written, no randomness is drawn.
 */
import * as smath from "../../core/smath";
import { MATERIALS } from "../content";
import { statusMod } from "../damage/status";
import type { GameMap } from "../game-map";
import { WALL, type WallName } from "../map-types";
import type { SimRules } from "../state";
import type { KnownSoldier } from "../known";

export const HEARING = {
  /** A solid at least this tall (m) stands between a sound and an ear: a wall, a shut door, a tall block. Lower, a sound goes over it. */
  over: 2,
  /** The share of a sound's reach a metre of solid leaves when its material does not say (MATERIALS `sound`). */
  wall: 0.5,
  /** However much stands between, a sound keeps this share of its reach. */
  least: 0.2,
  /** How well a sound at the very end of its reach is heard (`hears`: it is heard, faintly — never 0). */
  faint: 1e-3,
} as const;

/** A kind of sound without a reach of its own. */
export interface SoundDef {
  /** How far a listener notices it with nothing in the way (m): a bot within it goes to look. */
  readonly reach: number;
  /** How far it is still made out (m): what the HUD rings and a server sends — about as far as the audio plays it in the open. */
  readonly audible: number;
  /** Rain and wind mask it (`rules.stepHearing`). */
  readonly masked?: boolean;
  /** The share of what stands between that it defies (0..1; absent: none — a quiet sound takes the whole cut). */
  readonly loud?: number;
  // appended (footsteps are heard, never drawn: the owner, 2026-10-06)
  /**
   * False: heard — by the bots, and played where it happens — and a client draws no ring for it (ui/ui-events.ts),
   * as a noise's own `ring` says (sim/noise.ts: a bomb's beep). Absent: its ring is drawn where it is heard and not seen.
   */
  readonly ring?: boolean;
}

/**
 * The one table of reaches: gunfire, a shot through a suppressor (a gun "silenced" in the mode it is in), a running
 * footstep (walking and creeping are silent), an explosion.
 *
 * A running step is told by ear alone (its `ring` false): played all round the head where it lands, clear to about
 * 22 m and made out to its `audible` (audio/cue-table.ts CUE_INFO.step, as CS's), and drawn as nothing.
 */
export const SOUNDS = {
  shot: { reach: 30, audible: 90, loud: 0.7 },
  silenced: { reach: 10, audible: 10 },
  step: { reach: 9, audible: 26.6, masked: true, ring: false },
  blast: { reach: 40, audible: 132, loud: 0.8 },
} as const satisfies Readonly<Record<string, SoundDef>>;

/** A sound as the rule takes it: where it is and how far it carries in the open. */
export interface Sound {
  readonly x: number;
  readonly y: number;
  /** How far it carries with nothing in the way (m). */
  readonly reach: number;
  /** Rain and wind mask it (a footstep). */
  readonly masked?: boolean;
  /** The share of what stands between that it defies (a loud sound: gunfire, a blast; absent: none). */
  readonly loud?: number;
}

/** What the rule asks of a sim (or of a view of one): the weather's rule and the tiles. */
export interface HearingContext {
  readonly state: { readonly rules: Pick<SimRules, "stepHearing"> };
  readonly map: GameMap;
}

const WALL_NAMES = Object.keys(WALL) as WallName[];
/** ln of the share a metre of each wall material leaves, by its index (WALL); built on the first ask. */
let lnShares: number[] | null = null;

function lnShareOf(material: number): number {
  lnShares ??= WALL_NAMES.map((name) => smath.log(Math.min(1, Math.max(1e-6, MATERIALS.find(name)?.sound ?? HEARING.wall))));
  return lnShares[material] ?? lnShares[0]!;
}

/** ln of the share a metre of tile (tx, ty) leaves: 0 for open floor and for what a sound goes over. Off the map: wall. */
function lnShareAt(map: GameMap, tx: number, ty: number): number {
  return map.heightAt(tx, ty) < HEARING.over ? 0 : lnShareOf(map.wallAt(tx, ty));
}

/**
 * The share of a sound's reach that gets from (ax, ay) to (bx, by): 1 with nothing wall-high on the straight line
 * between them, less for every metre of it (by its material), never under HEARING.least. The tiles the two ends are
 * in do not count.
 */
export function soundThrough(map: GameMap, ax: number, ay: number, bx: number, by: number): number {
  const len = smath.hypot(bx - ax, by - ay);
  if (len < 1e-9) return 1;
  const dx = (bx - ax) / len;
  const dy = (by - ay) / len;
  let tx = Math.floor(ax);
  let ty = Math.floor(ay);
  const ex = Math.floor(bx);
  const ey = Math.floor(by);
  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const deltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const deltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  let maxX = stepX > 0 ? (tx + 1 - ax) / dx : stepX < 0 ? (ax - tx) / -dx : Infinity;
  let maxY = stepY > 0 ? (ty + 1 - ay) / dy : stepY < 0 ? (ay - ty) / -dy : Infinity;
  // Where the line came into the tile it is in, and the sum of metres × ln(share) so far.
  let t = 0;
  let sum = 0;
  // Every step crosses one grid line; this many always reach the far end.
  const limit = Math.ceil(len * 2) + 4;
  for (let i = 0; i < limit && (tx !== ex || ty !== ey); i++) {
    const out = Math.min(maxX, maxY);
    if (i > 0) {
      const k = lnShareAt(map, tx, ty);
      if (k !== 0) sum += (Math.min(out, len) - t) * k;
    }
    if (out >= len) break;
    t = out;
    if (maxX <= maxY) {
      tx += stepX;
      maxX += deltaX;
    } else {
      ty += stepY;
      maxY += deltaY;
    }
  }
  return sum === 0 ? 1 : Math.max(HEARING.least, smath.exp(sum));
}

/**
 * How well an ear at (ex, ey) hears `sound`, 0..1: 0 not at all; else the share of its reach to that ear still
 * ahead of it (1 beside the ear, HEARING.faint at the very end of the reach). `ear` and `keen`: that ear's shares
 * of every reach — a deafened soldier's mod, a bot's difficulty (1: plain).
 */
export function hearsAt(ctx: HearingContext, ex: number, ey: number, sound: Sound, ear = 1, keen = 1): number {
  const d = smath.hypot(ex - sound.x, ey - sound.y);
  // In the open first — the cheap half: most ears are too far to ask the tiles.
  const open = sound.reach * (sound.masked ? ctx.state.rules.stepHearing : 1) * ear * keen;
  if (!(open > 0) || d > open) return 0;
  const through = soundThrough(ctx.map, sound.x, sound.y, ex, ey);
  // Nothing in the way: its whole reach (to the bit). Else what the solids leave of it — less of a loud sound is lost.
  const reach = through === 1 ? open : open * (1 - (1 - through) * (1 - (sound.loud ?? 0)));
  return d > reach ? 0 : Math.max(HEARING.faint, 1 - d / reach);
}

/**
 * How well soldier `listener` hears `sound` (see the file's comment), 0 for not at all: where it stands, with its
 * ears as they are (deafened, it hears less far), `keen` times as far as a plain ear (a bot's difficulty).
 */
export function hears(ctx: HearingContext, listener: Readonly<Pick<KnownSoldier, "id" | "x" | "y" | "status">>, sound: Sound, keen = 1): number {
  return hearsAt(ctx, listener.x, listener.y, sound, statusMod(listener, "hearing"), keen);
}
