/**
 * The HUD's hint line for a restraint (handcuffs: sim/items/restrain.ts), in any mode that has them — Heist's guards,
 * the sandbox's Give panel: carrying one, with an enemy it can go on in reach (held by the status it needs, not yet
 * restrained, nothing between: the sim's own `restrainTarget` — or, the cuffs in hand, one on his feet with his back to
 * it), "Hold [E] Cuff Viper". Nothing while the hands are busy (the dial says: "Cuffing").
 */
import { ITEMS } from "../sim/content";
import { restrainOf, restrainTarget } from "../sim/items/restrain";
import { rosterRow } from "../sim/interest/roster";
import type { OwnSoldier } from "../sim/known";
import type { SimView } from "../sim/view";

/** The hint for `s`, or "" when no restraint it carries has anyone in reach. */
export function cuffHint(sim: SimView, s: Readonly<OwnSoldier>): string {
  if (s.busy) return "";
  for (const it of s.items) {
    const action = restrainOf(ITEMS.get(it.def));
    const on = action ? restrainTarget(sim, s, action, s.hand === it.uid) : null;
    if (!on) continue;
    const name = rosterRow(sim.state, on.id)?.name;
    return name ? `Hold [E] Cuff ${name}` : "Hold [E] Cuff";
  }
  return "";
}
