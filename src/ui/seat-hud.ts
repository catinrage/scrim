/**
 * The HUD of a manned emplacement (docs/tracks/emplacements.md): while the local player mans a gun, the arms block
 * shows the gun, not what the player holds — its name (and the round it loads next, a mortar's shell), its belt or its
 * shells and what is left in reserve, its box change as the reload bar, its heat bar burning red when it overheats —
 * and the hint under it says how to use it and how to leave. Near one it may man, the hint says so (`[E] Man the M2`).
 */
import { AMMO, ITEMS } from "../sim/content";
import { MAG_STAGES, reloadOf, stageDuration } from "../sim/items/reload";
import { aimedOf, coneOf } from "../sim/items/spread";
import type { ItemDef } from "../sim/items/types";
import type { HandState } from "../sim/items/wielder";
import { EMPLACEMENT } from "../sim/seats/emplacement";
import { seatedIn, seatWeapon } from "../sim/seats/seats";
import type { EmplacementEntity } from "../sim/seats/types";
import type { SimView } from "../sim/view";
import type { SimRules } from "../sim/state";
import { iconOf } from "../client/looks";
import { EMPLACEMENT_LOOKS } from "../client/looks/emplacement-looks";
import { ammoState, type HudModel } from "./format";
import { vehicleHint, vehicleHud } from "./vehicle-hud";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";

/** Progress 0..1 of a mount's reload (its box change), -1 while none is under way. */
export function mountReload(h: Readonly<HandState>, def: ItemDef): number {
  const reload = reloadOf(def);
  if (h.reloadStage === "idle" || reload.kind !== "mag" || reload.time <= 0) return h.reloadStage === "idle" ? -1 : 0;
  let before = 0;
  for (const [stage, share] of reload.stages ?? MAG_STAGES) {
    if (stage === h.reloadStage) break;
    before += share * reload.time;
  }
  const inStage = stageDuration(reload, h.reloadStage) - h.reloadTimer;
  return Math.max(0, Math.min(1, (before + inStage) / reload.time));
}

/** What a round is called on the HUD: its name's first word ("HE", "Smoke", "Illum"). */
const roundName = (ammo: string): string => (AMMO.find(ammo)?.name ?? ammo).split(" ")[0] ?? ammo;

/** The arms block of a soldier manning a gun: the gun's, over `m` (its own); `m` as it is when it mans nothing. */
export function seatedHud(sim: SimView, s: Readonly<OwnSoldier>, m: HudModel, rules: SimRules): HudModel {
  const at = s.alive ? seatWeapon(sim, s) : null;
  // At a vehicle's wheel or in its seats (Phase 8): the vehicle's block (ui/vehicle-hud.ts).
  if (!at) return (s.alive ? vehicleHud(sim, s, m) : null) ?? m;
  const mount = at.e.mounts[at.index]!;
  const def = ITEMS.get(mount.item.def);
  const magSize = def.ammo?.magazine ?? 0;
  const mag = mount.item.mag;
  const reserve = rules.infiniteAmmo ? Infinity : mount.item.reserve;
  const rounds = def.ammo?.types.length ?? 0;
  return {
    ...m,
    weapon: iconOf(def.id),
    weaponName: def.name,
    slot: -1,
    hasAmmo: def.ammo !== undefined,
    regenerating: def.ammo?.regen !== undefined && def.ammo.reload.kind === "none",
    mag,
    magSize,
    reserve,
    ammo: ammoState(mag, magSize, reserve, def.ammo !== undefined),
    reload: mountReload(mount, def),
    strip: [],
    belts: [],
    bar: [],
    throws: false,
    nextKey: null,
    scoped: false,
    heat: def.heat ? mount.item.heat : -1,
    overheated: mount.item.locked,
    spin: def.spin ? mount.item.spin : -1,
    // A mortar's next shell ("HE", "Smoke"); nothing for a gun with one kind of round.
    mode: rounds > 1 ? roundName(mount.item.ammo) : "",
  };
}

/**
 * The hint for what a soldier mans or could man ("" : neither): at a gun, how to leave it (and duck, at one it stands
 * behind; the number keys pick a mortar's shells); near one it may man, `[E]` and what its look calls manning it.
 * `near`: what E would act on now (sim/world/interact.ts).
 */
export function seatHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  const seated = seatedIn(sim, s);
  // In or by a vehicle (Phase 8: ui/vehicle-hud.ts).
  const rides = vehicleHint(sim, s, seated?.e ?? near);
  if (rides) return rides;
  if (seated) {
    const seat = seated.crew.seats[s.seatIndex];
    const at = seatWeapon(sim, s);
    const rounds = at ? (ITEMS.get(at.e.mounts[at.index]!.item.def).ammo?.types.length ?? 0) : 0;
    const keys = rounds > 1 ? ` · [1]–[${rounds}] shell` : "";
    return seat?.stance === "stand" ? `[E] Leave · [C] Duck${keys}` : `[E] Leave${keys}`;
  }
  if (near?.kind !== EMPLACEMENT.id) return "";
  const look = EMPLACEMENT_LOOKS.find((near as Known<EmplacementEntity>).def);
  return `[E] ${look?.man ?? "Man it"}`;
}

/** The spread cone (rad) a manned gun's next round leaves with (the crosshair's), or null: it mans nothing. */
export function seatedCone(sim: SimView, s: Readonly<OwnSoldier>): number | null {
  const at = s.alive ? seatWeapon(sim, s) : null;
  if (!at) return null;
  const mount = at.e.mounts[at.index]!;
  const aimed = aimedOf(ITEMS.get(mount.item.def), mount.item);
  return aimed ? coneOf(mount, aimed, 0, 1, 1, mount.aimDist) : 0;
}
