/**
 * The vehicles as their loops hear them (audio/vehicle-loops.ts `VehicleSound`), read from the replica each frame:
 * where each is, how fast and how hard driven, its horn and its engine as switched. Nothing allocated once warm.
 * (Out of audio/director.ts, which keeps it.)
 */
import type { ClientContext } from "../client/system";
import { VEHICLE_LOOKS } from "../client/looks/vehicle-looks";
import type { VehicleLook } from "../client/looks/vehicles/looks";
import { VEHICLES } from "../sim/content";
import type { Known } from "../sim/known";
import type { Surface } from "../sim/map-types";
import { forwardSpeed } from "../sim/vehicles/drive";
import type { VehicleEntity } from "../sim/vehicles/types";
import { VEHICLE } from "../sim/vehicles/vehicle";
import type { VehicleSound } from "./vehicle-loops";

export class VehicleSounds {
  readonly list: VehicleSound[] = [];
  private readonly pool: VehicleSound[] = [];
  private readonly defs = new Map<number, string>();

  /** The look of vehicle `id`, as last read. */
  readonly lookOf = (id: number): VehicleLook | undefined => VEHICLE_LOOKS.find(this.defs.get(id) ?? "");

  /** Read every vehicle of `game`'s world (`floor`: the surface under a point); paused, every engine and horn is still. */
  read(game: ClientContext, floor: (x: number, y: number) => Surface): readonly VehicleSound[] {
    const list = game.sim.world.all(VEHICLE);
    const sounds = this.list;
    sounds.length = 0;
    this.defs.clear();
    for (let i = 0; i < list.length; i++) {
      const e = list[i] as Known<VehicleEntity>;
      const pool = this.pool;
      const s = pool[i] ?? (pool[i] = { id: 0, x: 0, y: 0, speed: 0, throttle: 0, slip: 0, horn: false, running: false, top: 1 });
      s.id = e.id;
      s.x = e.x;
      s.y = e.y;
      s.speed = forwardSpeed(e);
      s.throttle = e.throttle;
      s.slip = e.slip;
      s.horn = e.horn;
      s.running = e.engine; // (as switched: sim/vehicles/switches.ts — off, it is silent)
      s.top = VEHICLES.get(e.def).drive.top;
      s.surface = floor(e.x, e.y);
      sounds.push(s);
      this.defs.set(e.id, e.def);
    }
    if (game.paused) for (const s of sounds) s.running = s.horn = false;
    return sounds;
  }
}
