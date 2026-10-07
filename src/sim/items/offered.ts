/**
 * Where an item is offered (`ItemDef.notIn`: the game modes it is not, by their ids — body armour is none of
 * Strike's): the sandbox's Give list leaves it out there (ui/give-picker.ts), the console's `give` does not know it
 * (client/console/args.ts), and a `give` of it is refused — by the sim (sim/sim.ts) and, before that, by a server's
 * judgement of what its clients ask (server/policy.ts). Picking one up is another matter: what lies in a match got
 * there by its rules.
 */
import { ITEMS } from "../content";
import type { ItemDef } from "./types";

/** Is `def` offered in mode `mode` (undefined: no match — anywhere)? */
export const offeredIn = (def: Pick<ItemDef, "notIn">, mode: string | undefined): boolean => mode === undefined || !(def.notIn?.includes(mode) ?? false);

/** Is the item `id` one there is, and offered in mode `mode`? */
export function itemOffered(id: string, mode: string | undefined): boolean {
  const def = ITEMS.find(id);
  return def !== undefined && offeredIn(def, mode);
}
