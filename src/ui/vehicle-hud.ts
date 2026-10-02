/**
 * The HUD's words for the vehicles (docs/tracks/vehicles.md): by one, what E does (`[E] Drive the pickup`, `[E] Get
 * in the Humvee` when the wheel is taken); in one, how to drive it, get out and change seats — the hint line under
 * the arms block (ui/seat-hud.ts `seatHint` asks here first).
 */
import { VEHICLES } from "../sim/content";
import { ownThing, type SimView } from "../sim/view";
import type { VehicleEntity } from "../sim/vehicles/types";
import { boardingSeat, VEHICLE } from "../sim/vehicles/vehicle";
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import { iconOf } from "../client/looks";
import { forwardSpeed } from "../sim/vehicles/drive";
import { VEHICLE_STATE } from "../sim/vehicles/types";
import type { HudModel } from "./format";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";

/** The hint for a vehicle `s` rides in or could get into (`e`: what it sits in, else what E would act on); "" none. */
export function vehicleHint(_sim: SimView, s: Readonly<OwnSoldier>, e: KnownEntity | null): string {
  if (e?.kind !== VEHICLE.id) return "";
  const v = e as Known<VehicleEntity>;
  const def = VEHICLES.get(v.def);
  const seats = def.seats.length > 1 ? ` · [1]–[${def.seats.length}] Seat` : "";
  if (s.seat === v.id) {
    const seat = def.seats[s.seatIndex];
    if (seat?.control === "drive") return `[W][S] Drive · [A][D] Steer · [Space] Brake · [H] Horn · [E] Get out${seats}`;
    if (seat?.control === "aim") return `[E] Get out · [C] Duck${seats}`;
    return `[E] Get out${seats}`;
  }
  const look = VEHICLE_LOOKS.find(v.def);
  const wheel = def.seats[boardingSeat(v, s)]?.control === "drive";
  return wheel ? `[E] ${look?.enter ?? `Drive the ${def.name}`}` : `[E] Get in the ${def.name}`;
}

/**
 * The arms block of a soldier in a vehicle's seat with no gun (its wheel, a passenger's): the vehicle — its icon and
 * name, its speed (km/h) where a gun's mode goes, and its hull's damage as the heat bar (burning red once it is on
 * fire). Null when `s` rides nothing.
 */
export function vehicleHud(sim: SimView, s: Readonly<OwnSoldier>, m: HudModel): HudModel | null {
  const e = s.seat >= 0 ? sim.world.get(s.seat) : undefined;
  // (The hull it sits in: its crew knows its hit points.)
  const v = e?.kind === VEHICLE.id ? ownThing<VehicleEntity>(e as Known<VehicleEntity>, s.id) : undefined;
  if (!v) return null;
  const def = VEHICLES.get(v.def);
  const kmh = Math.round(Math.abs(forwardSpeed(v)) * 3.6);
  return {
    ...m,
    weapon: iconOf(v.def),
    weaponName: def.name,
    slot: -1,
    hasAmmo: false,
    reload: -1,
    strip: [],
    belts: [],
    throws: false,
    nextKey: null,
    scoped: false,
    heat: 1 - v.hp / def.hp,
    overheated: v.state === VEHICLE_STATE.Burning,
    mode: `${kmh} km/h`,
  };
}
