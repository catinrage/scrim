/**
 * A player's ear (docs/plan principle 6 "audible events arrive within hearing range"; M7): where a player hears
 * from, and whether a sound is in its earshot.
 *
 * The ear is the player's soldier — alive, or where it fell: the audio's listener (audio/director.ts) —, or, down and
 * watching (sim/perception/watch.ts), the one it follows, or a free camera's side: its own and every living friend's
 * place (`PlayerView.hears`; the audio's listener is then its camera, which watches them). A sound is in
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
import { nobodys, type PlayerView } from "../perception/player";
import { heardThrough } from "../portals/hearing";
import { links } from "../portals/transit";

/** Where a player's ear is (m). */
export interface Ear {
  readonly x: number;
  readonly y: number;
  /** More places it hears from — a free camera's side (see the header); absent: none. */
  readonly also?: readonly { readonly x: number; readonly y: number }[];
}

/** Where the player with view `view` hears from: its soldier's place — alive, or where it fell —, or whose it watches (null: it has none — a spectator, who is sent everything). */
export function earOf(ctx: Pick<SimWhole, "state">, view: Readonly<PlayerView>): Ear | null {
  if (nobodys(view)) return null;
  const ids = view.hears.length > 0 ? view.hears : [view.id];
  let ear: { x: number; y: number; also?: { x: number; y: number }[] } | null = null;
  for (const id of ids) {
    const s = ctx.state.soldiers.find((x) => x.id === id);
    if (!s) continue;
    if (!ear) ear = { x: s.x, y: s.y };
    else (ear.also ??= []).push({ x: s.x, y: s.y });
  }
  return ear;
}

/** Is (x, y) within `reach` m of any place `ear` hears from? */
function near(ear: Readonly<Ear>, x: number, y: number, reach: number): boolean {
  const dx = x - ear.x;
  const dy = y - ear.y;
  if (dx * dx + dy * dy <= reach * reach) return true;
  if (!ear.also) return false;
  for (const p of ear.also) if ((x - p.x) * (x - p.x) + (y - p.y) * (y - p.y) <= reach * reach) return true;
  return false;
}

/** The least height a sound through a portal is judged at (m): the audio's (audio/director.ts MIN_SOURCE_Z). */
const SOURCE_Z = 0.5;
const through = { x: 0, y: 0 };

/** Is a sound at (x, y), `z` up, that carries `reach` m within earshot of `ear`: straight, or by the way through a linked pair of portals? */
export function inEarshot(ctx: Pick<SimWhole, "map" | "world">, ear: Readonly<Ear>, x: number, y: number, z: number, reach: number): boolean {
  if (!(reach > 0)) return false;
  if (near(ear, x, y, reach)) return true;
  const pairs = links(ctx.world);
  if (pairs.length === 0) return false;
  if (throughPortal(ctx, pairs, ear, x, y, z, reach)) return true;
  if (ear.also) for (const p of ear.also) if (throughPortal(ctx, pairs, p, x, y, z, reach)) return true;
  return false;
}

/** Is a sound at (x, y), `z` up, `reach` m far, heard at `at` by the way through a linked pair of portals? */
function throughPortal(ctx: Pick<SimWhole, "map">, pairs: ReturnType<typeof links>, at: Readonly<{ x: number; y: number }>, x: number, y: number, z: number, reach: number): boolean {
  if (!heardThrough(ctx.map, pairs, at.x, at.y, x, y, Math.max(SOURCE_Z, z), through)) return false;
  const tx = through.x - at.x;
  const ty = through.y - at.y;
  return tx * tx + ty * ty <= reach * reach;
}

/** Is a thing at (x, y) that sounds all along, `reach` m far, within earshot of `ear`? (A loop is heard straight: the audio plays none through a portal.) */
export function hums(ear: Readonly<Ear>, x: number, y: number, reach: number): boolean {
  return reach > 0 && near(ear, x, y, reach);
}
