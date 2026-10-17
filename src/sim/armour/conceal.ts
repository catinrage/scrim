/**
 * Armour that hides its wearer (`ArmourDef.conceal`, `ground`): the stealth suit's cloak and the ghillie's lie-still.
 *
 * **Once a tick** (`stepCloaks`, with the veils, before the teams look: sim/team-sight.ts) each living wearer's cloak
 * is judged from what it does now — its `ConcealDef`'s stance, speed and last shot — and written where everyone who
 * perceives the body reads it (presence):
 * - `Soldier.cloak`: while it hides, how near its enemies must be to make it out (m: its `within`); 0 when it hides
 *   nothing (stood up, moving, a moment after a shot — or no such armour);
 * - `Soldier.stealth`: while it hides in a see-through suit, how much of it its enemies' picture leaves out (1 − its
 *   `opacity`, still or moving); 0 otherwise — drawn whole;
 * - `Soldier.ground`: the floor under a wearer whose armour notes it (the ghillie's colours: map-types FLOOR's index),
 *   -1 for anyone else.
 *
 * **What a cloak does** is the sight rule's (sim/perception/sight.ts, as a veil's: sim/veil.ts `veilReach` takes the
 * nearer of the two): a body that hides is made out only within its cloak's reach — by a bot, a player's view (and so
 * a server's interest filter: it sends no client a body beyond it), a device's eye, a guard alike. Its friends know it
 * as ever. Nothing else changes: it is heard, hit and bumped into as ever — the stealth suit's footsteps are its
 * counter —, and its own eyes see as before.
 *
 * **Off the radar** (`offRadar`): its enemies' team sight never marks it — not by a member's eyes, a device or a
 * flare — and forgets what it had of it (sim/team-sight.ts asks `offRadar`). Who sees it close by sees it; the team
 * is never told.
 *
 * Deterministic; nothing written but those three fields.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import type { KnownSoldier } from "../known";
import type { Soldier } from "../state";
import type { ConcealDef } from "./types";
import { armourOf } from "./worn";

/** Does `s`, in armour that hides as `c` says, hide now? */
export function hides(s: Readonly<Pick<Soldier, "alive" | "hidden" | "crouch" | "vx" | "vy" | "sinceShot">>, c: ConcealDef): boolean {
  if (!s.alive || s.hidden) return false;
  if (c.crouch !== undefined && s.crouch < c.crouch) return false;
  if (c.still !== undefined && smath.hypot(s.vx, s.vy) > c.still) return false;
  return c.reveal === undefined || s.sinceShot >= c.reveal;
}

/** Each soldier's cloak, see-through share and ground for this tick (see the file's comment). */
export function stepCloaks(ctx: SimContext): void {
  for (const s of ctx.state.soldiers) {
    const def = s.items.length > 0 ? armourOf(s) : null;
    const ground = def?.ground === true && s.alive ? ctx.map.floorAt(Math.floor(s.x), Math.floor(s.y)) : -1;
    if (s.ground !== ground) s.ground = ground;
    const c = def?.conceal;
    const on = c !== undefined && hides(s, c);
    // (A script's tuning hides it too — sim/scripts/tune.ts —, the nearer and the more see-through of the two.)
    const tuned = s.tune;
    const worn = on ? c.within : 0;
    const cloak = tuned?.cloak !== undefined && s.alive ? (worn > 0 ? Math.min(worn, Math.max(tuned.cloak, 0.01)) : Math.max(tuned.cloak, 0.01)) : worn;
    const own = on && c.opacity ? 1 - (smath.hypot(s.vx, s.vy) > c.opacity.speed ? c.opacity.moving : c.opacity.still) : 0;
    const stealth = tuned?.stealth !== undefined && s.alive ? Math.max(own, tuned.stealth) : own;
    if (s.cloak !== cloak) s.cloak = cloak;
    if (s.stealth !== stealth) s.stealth = stealth;
  }
}

/** Is `s` never on its enemies' radar — its armour's cloak says so? */
export const offRadar = (s: Readonly<Pick<KnownSoldier, "items">>): boolean => armourOf(s)?.conceal?.offRadar === true;

/** What `s`'s HUD says of its cloak now ("Cloaked", "Hidden"; "" when it hides nothing). */
export function cloakLabel(s: Readonly<Pick<KnownSoldier, "items" | "cloak">>): string {
  if (!(s.cloak > 0)) return "";
  return armourOf(s)?.conceal?.label ?? "";
}
