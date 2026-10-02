/**
 * A player's ear (docs/plan principle 6 "audible events arrive within hearing range"; M7): where a player hears
 * from, and whether a sound is in its earshot.
 *
 * The ear is the player's soldier — alive, or where it fell: the audio's listener (audio/director.ts). A sound is in
 * earshot when the ear is within its **reach**: how far the audio carries it (its cue's reach in the open, or the
 * hearing rule's `audible` for a shot, a step and a blast: sim/interest/event-classes.ts). So a client is sent what
 * its audio would play, and nothing it would not.
 *
 * **Walls do not cut it.** The audio muffles a sound that comes through a wall and never loses it to one
 * (audio/spatial.ts: a muffle's gain and a low-pass, whatever stands between), so a filter that cut a reach by walls —
 * as the hearing rule does for the bots and the HUD's rings (sim/perception/hearing.ts `hearsAt`) — would silence the
 * footsteps and the reloads a player hears through a wall today. Nor do the weather or a deafened ear cut it: those
 * are the rings' to ask of the hearing rule on the client, with what it is sent, and the audio's to muffle.
 *
 * **Through a portal**: a sound near one end of a linked pair is heard at the other as if behind its face
 * (sim/portals/hearing.ts, the audio's own rule) — in earshot by that way too.
 *
 * Pure questions: nothing written.
 */
import type { SimWhole } from "../context";
import type { PlayerView } from "../perception/player";
import { heardThrough } from "../portals/hearing";
import { links } from "../portals/transit";

/** Where a player's ear is (m). */
export interface Ear {
  readonly x: number;
  readonly y: number;
}

/** Where the player with view `view` hears from: its soldier's place — alive, or where it fell (null: it has none — a spectator, who is sent everything). */
export function earOf(ctx: Pick<SimWhole, "state">, view: Readonly<PlayerView>): Ear | null {
  if (view.id < 0) return null;
  for (const s of ctx.state.soldiers) if (s.id === view.id) return { x: s.x, y: s.y };
  return null;
}

/** The least height a sound through a portal is judged at (m): the audio's (audio/director.ts MIN_SOURCE_Z). */
const SOURCE_Z = 0.5;
const through = { x: 0, y: 0 };

/** Is a sound at (x, y), `z` up, that carries `reach` m within earshot of `ear`: straight, or by the way through a linked pair of portals? */
export function inEarshot(ctx: Pick<SimWhole, "map" | "world">, ear: Readonly<Ear>, x: number, y: number, z: number, reach: number): boolean {
  if (!(reach > 0)) return false;
  const dx = x - ear.x;
  const dy = y - ear.y;
  if (dx * dx + dy * dy <= reach * reach) return true;
  const pairs = links(ctx.world);
  if (pairs.length === 0 || !heardThrough(ctx.map, pairs, ear.x, ear.y, x, y, Math.max(SOURCE_Z, z), through)) return false;
  const tx = through.x - ear.x;
  const ty = through.y - ear.y;
  return tx * tx + ty * ty <= reach * reach;
}

/** Is a thing at (x, y) that sounds all along, `reach` m far, within earshot of `ear`? (A loop is heard straight: the audio plays none through a portal.) */
export function hums(ear: Readonly<Ear>, x: number, y: number, reach: number): boolean {
  if (!(reach > 0)) return false;
  const dx = x - ear.x;
  const dy = y - ear.y;
  return dx * dx + dy * dy <= reach * reach;
}
