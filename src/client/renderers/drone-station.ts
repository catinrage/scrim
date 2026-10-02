/**
 * The `drone-station` kind's renderer (docs/tracks/drone.md): a station's field table where the map put it — its
 * olive top on steel legs, the charging pad and its landing mark, the laptop open on it, a spare battery, the antenna
 * mast (client/looks/drone/models.ts `drone-table`) — and, while one is docked, its quadcopter sitting on the pad with
 * its rotors still and its grenades in the clamp. The pad's light says how it is: amber pulsing while it charges, green
 * when it is ready, red blinking while a lost drone's replacement is on its way. A structure of the map: always drawn.
 */
import { DRONES } from "../../sim/content";
import { LEG } from "../../sim/drone/drone";
import { DRONE_STATION, padOf, TABLE } from "../../sim/drone/station";
import type { StationEntity } from "../../sim/drone/types";
import { DRONE_LOOKS } from "../looks/drone-looks";
import { CLAMP } from "../looks/drone/models";
import { NO_ANIM2, drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { darkness } from "../sky";
import { inFrame } from "../../sim/seats/mount";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Draw orders: the table among the props on the floor, its drone on it. */
export const STATION_ORDER = { table: 2.4, drone: 2.6, light: 6.5 } as const;
/** The pad's light (the table's frame) and its colours: charging, ready, restocking. */
const LIGHT = { x: -0.035, y: 0.33, z: 0.8 } as const;
const AMBER = [2.6, 1.3, 0.2] as const;
const GREEN = [0.3, 2.6, 0.55] as const;
const RED = [3.2, 0.25, 0.12] as const;

const place = placeOf();
const anim: [number, number, number, number] = [0, 0, 0, 0];
place.anim = anim;
const at = { x: 0, y: 0 };
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];

export function stationRenderer(): EntityRenderer<Known<StationEntity>> {
  return {
    kind: DRONE_STATION.id,
    visible: () => true,
    draw(ctx, f, st, _pose, out, cam) {
      const look = DRONE_LOOKS.get(st.def);
      const def = DRONES.get(st.def);
      const charge = st.battery / def.battery;
      // The pad's light: amber pulsing while it charges, green when ready, red blinking while a new drone comes.
      const pulse = 0.5 + 0.5 * Math.sin(f.time * 3.4);
      const light = st.docked ? (charge >= 0.98 ? 1 : pulse) : (f.time % 1) < 0.5 ? 1 : 0;
      place.x = st.x;
      place.y = st.y;
      place.z = 0;
      place.yaw = st.angle;
      place.pitch = 0;
      place.roll = 0;
      place.scale = 1;
      anim[0] = 0;
      anim[1] = st.docked && charge < 0.98 ? light : 0;
      anim[2] = 0;
      anim[3] = 0;
      place.anim2 = NO_ANIM2;
      place.baseX = st.x;
      place.baseY = st.y;
      place.floor = 0;
      place.shadow = 0.28;
      drawModel(out, cam, modelRow(look.table), place, STATION_ORDER.table);
      // The light's glow, its colour by its state.
      inFrame(st.x, st.y, st.angle, LIGHT, at);
      const col = !st.docked ? RED : charge >= 0.98 ? GREEN : AMBER;
      const night = darkness(ctx.settings.timeOfDay);
      if (light > 0.02) glow(out, at.x, at.y, LIGHT.z + 0.03, col, 0.09 + 0.08 * night, light * (0.4 + 0.6 * night));
      if (!st.docked) return;
      // Its drone on the pad, rotors still, its grenades in the clamp.
      const pad = padOf(st, at);
      place.x = pad.x;
      place.y = pad.y;
      place.z = TABLE.pad.z + LEG;
      place.yaw = st.angle;
      place.scale = look.scale;
      anim[1] = 0;
      place.baseX = pad.x;
      place.baseY = pad.y;
      place.floor = TABLE.pad.z;
      place.shadow = 0.3;
      drawModel(out, cam, modelRow(look.still), place, STATION_ORDER.drone);
      const c = Math.cos(st.angle);
      const s = Math.sin(st.angle);
      for (let i = 0; i < Math.min(2, st.bombs); i++) {
        const lx = CLAMP.x * look.scale;
        const ly = (i === 0 ? -1 : 1) * CLAMP.y * look.scale;
        place.x = pad.x + c * lx - s * ly;
        place.y = pad.y + s * lx + c * ly;
        place.z = TABLE.pad.z + LEG + CLAMP.z * look.scale;
        place.shadow = 0;
        drawModel(out, cam, modelRow(look.grenade), place, STATION_ORDER.drone - 0.01);
      }
    },
  };
}

/** A light's halo (the drone shader's glow mode), additive. */
function glow(out: Parameters<EntityRenderer["draw"]>[4], x: number, y: number, z: number, col: readonly [number, number, number], r: number, strength: number): void {
  P0[0] = x;
  P0[1] = y;
  P0[2] = z;
  P0[3] = 0;
  P1[0] = 1;
  P1[1] = 0;
  P1[2] = 0;
  P1[3] = strength;
  P2[0] = col[0];
  P2[1] = col[1];
  P2[2] = col[2];
  P2[3] = 1.5;
  out.entities.add("drone", x, y, z, 0, r, r, STATION_ORDER.light, P0, P1, P2, undefined, undefined, true);
}
