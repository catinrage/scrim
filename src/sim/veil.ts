/**
 * The veil (light and shadow: worn equipment whose passive has a `veil` — `VeilDef`, sim/items/types.ts): the sight
 * rule's stealth modifier.
 *
 * **It gathers** (`stepVeils`, once a tick after the light is judged: sim/team-sight.ts) while its wearer
 * - is down: at least the veil's `crouch` of a crouch;
 * - is in the dark: its exposure (sim/dark-sight.ts) no more than the veil's `exposure` — outdoors on a dark night
 *   away from lights, or anywhere in a darkness that swallows light — or it stands under a roof with no light on it
 *   at all (no lamp's pool, no beam, no flare or fire, not its own torch, flash or flames: `litNow`, by day too);
 * - moves no faster than its `speed`;
 * - has not fired, swung or thrown for its `quiet` s.
 * Then `Soldier.veil` rises to 1 over the veil's `settle` s. Anything else — it stands up, runs, fires, light falls
 * on it — ends it at once (0), and it must gather again. A `veil` event says when it is whole and when it breaks.
 *
 * **What it does** (`veiledFrom`: asked by the sight rule, sim/perception/sight.ts — so bots, guards, the teams'
 * sight, pings and the fog of war all obey it at once): a body whose veil has gathered at all is made out only within
 * `within` / veil m — the whole view at first, closing to `within` as it settles. Nothing else changes: it is heard,
 * hit and bumped into as ever, a device that spotted it shows it still (`spotted`), and its own eyes see as before.
 *
 * Deterministic; nothing written but `Soldier.veil`.
 */
import * as smath from "../core/smath";
import { ITEMS } from "./content";
import type { SimContext } from "./context";
import { litNow } from "./dark-sight";
import type { VeilDef } from "./items/types";
import { underRoof } from "./roofs";
import { TICK_DT } from "./types";
import type { KnownSoldier, OwnSoldier } from "./known";

/** The veil soldier `s` wears, with the item it is (null: none): the first worn piece, switched on, whose passive has one. */
export function veilOf(s: Readonly<Pick<KnownSoldier, "items">>): { readonly def: VeilDef; readonly item: string } | null {
  for (const it of s.items) {
    if (!it.on) continue;
    const def = ITEMS.get(it.def).worn?.passive.veil;
    if (def) return { def, item: it.def };
  }
  return null;
}

/** Why soldier `s`'s veil (`v`) cannot hold now ("": it can): see the file's comment. */
export function veilBroken(ctx: SimContext, s: Readonly<OwnSoldier>, v: VeilDef): string {
  if (!s.alive || s.hidden || s.seat >= 0) return "gone";
  if (s.crouch < v.crouch) return "stand";
  if (s.sinceShot < v.quiet || s.grenadeHold !== 0) return "shot";
  if (smath.hypot(s.vx, s.vy) > v.speed) return "move";
  // In the dark: by its exposure — or, under a roof, with no light on it at all.
  if (s.exposure <= v.exposure) return "";
  return underRoof(ctx.map, s.x, s.y) && !litNow(ctx, s) ? "" : "light";
}

/** Each soldier's veil for this tick (after `stepLight`: its exposure is this tick's). */
export function stepVeils(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) {
    const worn = s.items.length > 0 ? veilOf(s) : null;
    if (!worn) {
      s.veil = 0;
      continue;
    }
    const why = veilBroken(ctx, s, worn.def);
    const was = s.veil;
    s.veil = why !== "" ? 0 : Math.min(1, was + TICK_DT / Math.max(worn.def.settle, TICK_DT));
    if (was > 0 && s.veil === 0) ctx.emit("veil", { soldierId: s.id, item: worn.item, on: false, why, x: s.x, y: s.y });
    else if (was < 1 && s.veil === 1) ctx.emit("veil", { soldierId: s.id, item: worn.item, on: true, why: "", x: s.x, y: s.y });
  }
}

/**
 * How near a veiled soldier must be to be made out (m): its veil's `within` / how far it has gathered — or its body
 * armour's cloak, while that hides it (`Soldier.cloak`: sim/armour/conceal.ts), the nearer of the two; Infinity with
 * neither.
 */
export function veilReach(s: Readonly<Pick<KnownSoldier, "items" | "veil" | "cloak">>): number {
  const cloak = s.cloak > 0 ? s.cloak : Number.POSITIVE_INFINITY;
  if (!(s.veil > 0)) return cloak;
  const worn = veilOf(s);
  return worn ? Math.min(cloak, worn.def.within / s.veil) : cloak;
}

/** `target`'s veil (or cloak) hides it from an eye (dx, dy) m away: it has gathered, and the eye is beyond its reach. */
export function veiledFrom(target: Readonly<Pick<KnownSoldier, "items" | "veil" | "cloak">>, dx: number, dy: number): boolean {
  if (!(target.veil > 0) && !(target.cloak > 0)) return false;
  const reach = veilReach(target);
  return dx * dx + dy * dy > reach * reach;
}
