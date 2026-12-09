/**
 * The HUD's interaction and action hint priority chain (shown under the
 * crosshair by ui/game-ui.ts): hands-up, active build plan, in-reach E target
 * (drone, seat, cuffs/free, door/switch, heist safe/loot, Strike bomb,
 * building, ground weapon pickup), deployable prompt, and builder's kit prompt.
 */
import { PICKUP, type PickupEntity } from "../sim/drops";
import { CUSTOM_ENTITY_KIND, type CustomEntity } from "../sim/world/custom-entity";
import type { Known, OwnSoldier } from "../sim/known";
import type { SimView } from "../sim/view";
import { interactable } from "../sim/world/interact";
import { bombHint } from "./bomb-model";
import { buildingHint, kitHint, planHint } from "./build-hints";
import { cuffHint, freeHint } from "./cuff-hints";
import { deployHint } from "./deploy-hint";
import { droneHint } from "./drone-hints";
import { fixtureHint } from "./fixture-hints";
import { pickupText } from "./format";
import { heistHint } from "./heist-hints";
import { seatHint } from "./seat-hud";

/**
 * "[E] Pick up Longshot" when E would take a weapon — "[E] Replace AK-47 with Longshot" when its slot is full (E
 * swaps them; with the slot empty, walking over it picks it up) —: the sim's own rule for what E reaches (sim/world/interact.ts);
 * "[E] Man the M2" near a gun it may man, how to leave it while it mans one (ui/seat-hud.ts).
 */
export function pickupHint(sim: SimView, me: OwnSoldier): string {
  const e = me.seat >= 0 ? null : interactable(sim, me);
  // A drone flown, a station's table or a drone lying switched off in reach (ui/drone-hints.ts).
  const drone = droneHint(sim, me, e);
  if (drone) return drone;
  const seat = seatHint(sim, me, e);
  if (seat) return seat;
  // Cuffs carried and an enemy in reach to put them on (ui/cuff-hints.ts): E's first business (sim/pickup.ts); a friend's to take off.
  const cuffs = me.seat >= 0 ? "" : cuffHint(sim, me) || freeHint(sim, me, e);
  if (cuffs) return cuffs;
  // A door or a switch in reach (ui/fixture-hints.ts).
  const fixture = fixtureHint(sim, me, e);
  if (fixture) return fixture;
  // The heist's safe and loot (ui/heist-hints.ts).
  const heist = heistHint(sim, me, e);
  if (heist) return heist;
  // Strike's bomb (ui/bomb-model.ts): plant it, defuse it, pick it up.
  const bomb = bombHint(sim, me, e);
  if (bomb) return bomb;
  // A building in reach (ui/build-hints.ts): a site to help with, one to take down, a lamp's switch.
  const building = buildingHint(sim, me, e);
  if (building) return building;
  if (e?.kind === CUSTOM_ENTITY_KIND) {
    const ce = e as Known<CustomEntity>;
    return `[E] ${ce.prompt || ce.label || "Interact"}`;
  }
  return e?.kind === PICKUP.id ? pickupText(me, (e as Known<PickupEntity>).item.def) : "";
}

/** The highest-priority HUD action hint for `me` this frame (empty while down). */
export function actionHint(sim: SimView, me: OwnSoldier, handsUpText: string): string {
  if (!me.alive) return "";
  return handsUpText || planHint(sim, me) || pickupHint(sim, me) || deployHint(sim, me) || kitHint(sim, me);
}
