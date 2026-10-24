/**
 * The HUD's hint line for a restraint (handcuffs: sim/items/restrain.ts), in any mode that has them — Heist's guards,
 * the sandbox's Give panel: carrying one, with an enemy it can go on in reach (held by the status it needs, not yet
 * restrained, nothing between: the sim's own `restrainTarget` — or, the cuffs in hand, one on his feet with his back to
 * it), "Hold [E] Cuff Viper" — the verb its look's (the sap: "Take down Viper"). Nothing while the hands are busy (the dial says: "Cuffing").
 */
import { lookOf } from "../client/looks";
import { ITEMS } from "../sim/content";
import { CUFFS, freeingTool, freesOf } from "../sim/heist/cuffs";
import type { CuffsEntity } from "../sim/heist/types";
import { restrainOf, restrainTarget } from "../sim/items/restrain";
import { rosterRow } from "../sim/interest/roster";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";
import type { SimView } from "../sim/view";

/** The hint for `s`, or "" when no restraint it carries has anyone in reach. */
export function cuffHint(sim: SimView, s: Readonly<OwnSoldier>): string {
  if (s.busy) return "";
  for (const it of s.items) {
    const action = restrainOf(ITEMS.get(it.def));
    const on = action ? restrainTarget(sim, s, action, s.hand === it.uid) : null;
    if (!on) continue;
    const name = rosterRow(sim.state, on.id)?.name;
    const verb = lookOf(it.def)?.channel?.verb ?? "Cuff";
    return name ? `Hold [E] ${verb} ${name}` : `Hold [E] ${verb}`;
  }
  return "";
}

/** What the first item tagged `tag` is called, small ("keys", "lockpick"), with its article when it is one thing. */
function toolName(tag: string): string {
  const name = ITEMS.all.find((d) => d.tags.includes(tag))?.name.toLowerCase() ?? tag;
  return name.endsWith("s") ? name : `a ${name}`;
}

/**
 * Cuffs on a friend in reach (`near`: what E acts on — sim/heist/cuffs.ts): "Hold [E] Uncuff Viper · 1 s" with a tool
 * that takes them off (the quickest carried, as the sim picks it); without one, what it needs: "Uncuffing Viper needs
 * keys or a lockpick". "" for anything else, or while the hands are busy (the dial says: "Uncuffing").
 */
export function freeHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  if (s.busy || near?.kind !== CUFFS.id) return "";
  const e = near as Known<CuffsEntity>;
  const name = rosterRow(sim.state, e.on)?.name ?? "him";
  const way = freeingTool(s, e);
  if (way) return `Hold [E] Uncuff ${name} · ${way.free.time} s`;
  const tools = freesOf(e).map((f) => toolName(f.tag));
  return tools.length > 0 ? `Uncuffing ${name} needs ${tools.join(" or ")}` : "";
}
