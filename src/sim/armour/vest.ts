/**
 * The blast vest (`ArmourDef.detonate`): its wearer sets it off.
 *
 * - **Arming**: the Detonate key (BUTTON.Detonate) pressed while a vest is worn, its wearer free to (not held by a
 *   status, not disarmed by one, not seated) starts it: `Soldier.arming` is that tick, and the `vest` event says
 *   "arming" with the vest's `hold` (its beeps). Each tick after, the key must still be held.
 * - **Let go** before the hold is out — or the vest taken off, its wearer held, disarmed or seated —: nothing goes
 *   off ("cancel", `why`). **Dying** while arming sets nothing off either (sim/death.ts: "cancel", "died").
 * - **Held** its whole `hold` (from the tick it was pressed): "detonate", then its blast at its wearer's chest — the
 *   one blast payload (sim/projectiles/blast.ts: falling off to its radius, held to the 2.5D line rule, its bang),
 *   credited to the wearer, sourced to the vest (the kill feed's icon) — and the wearer dies, whatever spared it
 *   (god mode, a big body): its own kill. The vest is gone with it.
 *
 * A prediction (sim/predict.ts) arms and cancels as the server will; the blast and the death are the server's alone.
 * Deterministic: tick-stamped, no dice.
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import { ITEMS } from "../content";
import { isPrediction, type SimContext } from "../context";
import { isDisarmed, isHeld } from "../damage/status";
import { killSoldier } from "../death";
import { unstow, type ItemInstance } from "../items/inventory";
import { blast } from "../projectiles/blast";
import { chestHeight } from "../stance";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { DetonateDef } from "./types";
import { armourItemOf } from "./worn";
import { disarmVest } from "./wear";

/** Ticks are counted as whole: a hold of 0.6 s is out on the first tick at least 0.6 s after the press (a hair spared). */
const EDGE = 1e-9;

/** The vest `s` wears (its instance and what setting it off does), or null. */
export function vestOf(s: Readonly<Pick<Soldier, "items">>): { readonly item: ItemInstance; readonly def: DetonateDef } | null {
  const item = armourItemOf(s);
  const def = item ? ITEMS.get(item.def).armour?.detonate : undefined;
  return item && def ? { item, def } : null;
}

/** How far `s`'s vest has armed at tick `tick`, 0..1 (0: not arming, or no vest). */
export function armingShare(s: Readonly<Pick<Soldier, "items" | "arming">>, tick: number): number {
  const vest = s.arming >= 0 ? vestOf(s) : null;
  return vest ? Math.min(1, Math.max(0, ((tick - s.arming) * TICK_DT) / vest.def.hold)) : 0;
}

/** May `s` work its vest now: alive, not held, not disarmed, not seated? */
const free = (s: Soldier): boolean => s.alive && s.seat < 0 && !isHeld(s) && !isDisarmed(s);

/** One tick of soldier `s`'s vest under command `cmd` (its buttons; `s.buttons` still last tick's). */
export function stepVest(ctx: SimContext, s: Soldier, cmd: Command): void {
  if (s.arming < 0) {
    if (!pressedNow(cmd.buttons, s.buttons, BUTTON.Detonate) || !free(s)) return;
    const vest = vestOf(s);
    if (!vest) return;
    s.arming = ctx.state.tick;
    ctx.emit("vest", { soldierId: s.id, item: vest.item.def, what: "arming", why: "", time: vest.def.hold, x: s.x, y: s.y });
    return;
  }
  const vest = vestOf(s);
  if (!vest) {
    // (Gone without a word: taken off says so as it goes — `disarmVest` —; this is a state that lost it otherwise.)
    s.arming = -1;
    return;
  }
  if (!hasButton(cmd.buttons, BUTTON.Detonate) || !free(s)) {
    disarmVest(ctx, s, vest.item.def, "released");
    return;
  }
  if ((ctx.state.tick - s.arming) * TICK_DT + EDGE < vest.def.hold) return;
  // The blast and the death are the server's: a prediction waits for them.
  if (isPrediction(ctx)) return;
  detonate(ctx, s, vest.item, vest.def);
}

/** It goes off: said, the vest gone, its blast at the wearer's chest — and the wearer dead, its own kill. */
function detonate(ctx: SimContext, s: Soldier, item: ItemInstance, def: DetonateDef): void {
  s.arming = -1;
  ctx.emit("vest", { soldierId: s.id, item: item.def, what: "detonate", why: "", time: def.hold, x: s.x, y: s.y });
  unstow(s, item.uid);
  blast(ctx, { id: -1, owner: s.id, team: s.team, item: item.def, x: s.x, y: s.y, z: s.lift }, def.blast);
  if (!s.alive) return;
  killSoldier(ctx, s, {
    attackerId: s.id,
    source: item.def,
    damage: s.hp,
    angle: s.aim,
    x: s.x,
    y: s.y,
    z: chestHeight(s),
    type: "explosive",
    penetration: def.blast.penetration,
    byId: -1,
    fromAbove: false,
  });
}
