/**
 * The HUD's hint line for the drone (docs/tracks/drone.md): flying one, how to hand control back; by a station's
 * table, how to fly its drone — or exactly why it can't launch yet (its drone out, a new one on its way, the battery
 * charging); by a drone lying switched off where it landed, how to pick it up. (The kit's refusals — under a roof, no
 * room — are the deploy hint's: ui/deploy-hint.ts.)
 */
import { DRONES } from "../sim/content";
import { DRONE } from "../sim/drone/drone";
import { DRONE_STATION, MIN_CHARGE } from "../sim/drone/station";
import type { DroneEntity, StationEntity } from "../sim/drone/types";
import type { SimView } from "../sim/view";
import type { Known, KnownEntity, OwnSoldier } from "../sim/known";

/** The hint for `s` (near: what E acts on, if anything), or "" when the drone has nothing to say. */
export function droneHint(sim: SimView, s: Readonly<OwnSoldier>, near: KnownEntity | null): string {
  if (s.seat >= 0) {
    const e = sim.world.get(s.seat);
    return e?.kind === DRONE.id ? "[E] Back to soldier · the drone flies home" : "";
  }
  if (near?.kind === DRONE.id) return (near as Known<DroneEntity>).mode === "idle" ? "[E] Pick up the drone" : "";
  // A station's table in reach whose drone is not ready (E would do nothing): why.
  const station = near?.kind === DRONE_STATION.id ? (near as Known<StationEntity>) : nearestStation(sim, s);
  if (!station) return "";
  if (station.docked && station.battery >= MIN_CHARGE) return near === station ? "[E] Fly the drone" : "";
  if (Math.hypot(station.x - s.x, station.y - s.y) > 2) return "";
  if (!station.docked) return station.drone >= 0 ? "Can't launch: its drone is out" : `Can't launch: a new drone in ${Math.ceil(station.restock)} s`;
  return `Can't launch: battery charging · ${Math.round((station.battery / DRONES.get(station.def).battery) * 100)} %`;
}

function nearestStation(sim: SimView, s: Readonly<OwnSoldier>): Known<StationEntity> | null {
  let best: Known<StationEntity> | null = null;
  let d = 2;
  for (const st of sim.world.all(DRONE_STATION)) {
    const k = Math.hypot(st.x - s.x, st.y - s.y);
    if (k < d) {
      d = k;
      best = st;
    }
  }
  return best;
}
