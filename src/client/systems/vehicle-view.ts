/**
 * The camera in a vehicle (docs/tracks/vehicles.md "The camera"): while the local player rides one, the view widens to
 * its look's (a little: a car covers ground fast) and leads the way it goes — the camera eased ahead along its
 * velocity, `lead` seconds of travel, capped — leaning less toward the aim for the driver (the road matters, not the
 * cursor); the gunner keeps the aim's lean to fight. Leaving, it eases back to the settings' view.
 */
import { VEHICLES } from "../../sim/content";
import { applyDamage } from "../../sim/damage/damage";
import { registerDebug } from "../debug-ext";
import type { VehicleEntity } from "../../sim/vehicles/types";
import { VEHICLE } from "../../sim/vehicles/vehicle";
import { LOOK_AHEAD, LOOK_AHEAD_MAX } from "../camera";
import { VEHICLE_LOOKS } from "../looks/vehicle-looks";
import type { ClientContext, ClientSystem } from "../system";

/** How much the driver's view leans toward the cursor (the foot soldier's LOOK_AHEAD is 0.3). */
const DRIVER_LEAN = 0.12;

/** The vehicle the local player rides and its seat, or null. */
export function riding(ctx: Pick<ClientContext, "sim" | "localId">): { e: VehicleEntity; seat: number } | null {
  const me = ctx.sim.soldier(ctx.localId);
  if (!me?.alive || me.seat < 0) return null;
  const e = ctx.sim.world.get(me.seat);
  return e?.kind === VEHICLE.id ? { e: e as VehicleEntity, seat: me.seatIndex } : null;
}

export function vehicleViewSystem(): ClientSystem {
  let inside = false;
  return {
    name: "vehicle-view",
    attach(ctx) {
      // `__scrim.ext.vehicles`: every vehicle (id, definition, where, hit points, who is aboard), what the local player
      // rides, and a blow of `damage` straight onto one (a `crush`: no armour, no scale — the shot scenarios' way to
      // show its damage states).
      registerDebug("vehicles", {
        list: () => ctx.sim.world.all(VEHICLE).map((e) => ({ id: e.id, def: e.def, x: e.x, y: e.y, angle: e.angle, hp: e.hp, state: e.state, seats: [...e.seats] })),
        riding: () => {
          const r = riding(ctx);
          return r ? { id: r.e.id, def: r.e.def, seat: r.seat } : null;
        },
        hurt: (id: number, damage: number) => {
          const e = ctx.sim.world.get(id);
          if (e?.kind !== VEHICLE.id) return 0;
          return applyDamage(ctx.sim, id, { attackerId: -1, source: "world", damage, angle: 0, x: e.x, y: e.y, z: 1, type: "crush", penetration: 1, byId: -1, fromAbove: false });
        },
      });
    },
    update(ctx) {
      const cam = ctx.camera;
      const s = ctx.settings;
      const ride = riding(ctx);
      const look = ride ? VEHICLE_LOOKS.find(ride.e.def) : undefined;
      if (ride && look) {
        const view = look.view;
        cam.baseViewHeight = view.height;
        cam.baseHeight = s.cameraHeight * (view.height / s.viewHeight);
        const driving = VEHICLES.get(ride.e.def).seats[ride.seat]?.control === "drive";
        cam.lookAhead = driving ? DRIVER_LEAN : LOOK_AHEAD;
        cam.lookAheadMax = LOOK_AHEAD_MAX;
        // Lead the way it goes: `lead` s of travel, capped.
        let lx = ride.e.vx * view.lead;
        let ly = ride.e.vy * view.lead;
        const len = Math.hypot(lx, ly);
        if (len > view.leadMax) {
          lx *= view.leadMax / len;
          ly *= view.leadMax / len;
        }
        cam.leadX = lx;
        cam.leadY = ly;
        inside = true;
      } else if (inside) {
        cam.baseViewHeight = s.viewHeight;
        cam.baseHeight = s.cameraHeight;
        cam.lookAhead = LOOK_AHEAD;
        cam.lookAheadMax = LOOK_AHEAD_MAX;
        cam.leadX = 0;
        cam.leadY = 0;
        inside = false;
      }
    },
  };
}
