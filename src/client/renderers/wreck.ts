/**
 * The `wreck` kind's renderer (docs/tracks/vehicles.md "The wreck"): the burnt-out hull a vehicle leaves — its own
 * body and wheels (client/looks/vehicles/) drawn scorched (the model shader's scorch: soot over everything, rust where
 * the paint burnt off, the glass and the lamps dead, the tyres gone), sat down on its rims, settled a little askew;
 * while it burns, embers glow through the char. Its fire and its column of black smoke are the effects'
 * (client/systems/vehicle-fx.ts). A map structure now: always drawn.
 */
import { VEHICLES } from "../../sim/content";
import type { WreckEntity } from "../../sim/vehicles/types";
import { WRECK } from "../../sim/vehicles/wreck";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { VEHICLE_LOOKS } from "../looks/vehicle-looks";
import { drawShadow, NO_PAINT, RING } from "../rig/draw";
import type { EntityRenderer } from "./types";
import { VEHICLE_ORDER } from "./vehicle";
import type { Known } from "../../sim/known";

/** Its rims are this share of its wheels' radius: it sits that much lower with the tyres burnt off. */
const RIM = 0.62;

interface Kept {
  readonly extra: Float32Array;
  readonly shadow: Float32Array;
  /** Its settle: a little roll and pitch (rad), from its id. */
  readonly roll: number;
  readonly pitch: number;
}

const body = placeOf();
const wheels = placeOf();

export function wreckRenderer(): EntityRenderer<Known<WreckEntity>> {
  const kept = new Map<number, Kept>();
  const keptOf = (e: Known<WreckEntity>): Kept => {
    let k = kept.get(e.id);
    if (!k) {
      const h = (Math.imul(e.id, 2654435761) >>> 0) / 4294967296;
      k = { extra: new Float32Array(12), shadow: new Float32Array(64), roll: (h - 0.5) * 0.07, pitch: (((h * 7.31) % 1) - 0.5) * 0.04 };
      kept.set(e.id, k);
    }
    return k;
  };
  return {
    kind: WRECK.id,
    visible: () => true,
    draw(_ctx, _f, e, pose, out, cam) {
      const look = VEHICLE_LOOKS.find(e.def);
      if (!look) return;
      const def = VEHICLES.get(e.def);
      const k = keptOf(e);
      const drop = look.wheelRadius * (1 - RIM);
      // Embers through the char while it burns, dying down toward its end.
      const burning = Math.max(0, 1 - e.age / def.wreck.burn);
      const ex = k.extra;
      ex[3] = 0;
      ex[4] = 0;
      ex[5] = burning > 0 ? 0.35 + 0.65 * burning : 0;
      ex[8] = 1;
      ex[9] = 1;
      ex[10] = 1;
      ex[11] = 1;
      // Its shadow, as the hull's.
      const c = Math.cos(pose.angle);
      const n = Math.sin(pose.angle);
      let j = 0;
      for (const cap of look.shadow) {
        k.shadow.set([pose.x + c * cap.a.x - n * cap.a.y, pose.y + n * cap.a.x + c * cap.a.y, cap.a.z - drop, cap.r, pose.x + c * cap.b.x - n * cap.b.y, pose.y + n * cap.b.x + c * cap.b.y, cap.b.z - drop, 0], j);
        j += 8;
      }
      drawShadow(out, cam, k.shadow, look.shadow.length, pose.x, pose.y, 0, 1, RING.None, NO_PAINT);
      for (const [p, model, order, z, shadow] of [
        [wheels, look.wheels, VEHICLE_ORDER.wheels, -drop, 0.7],
        [body, look.body, VEHICLE_ORDER.body, -drop, 0],
        [body, look.trim, VEHICLE_ORDER.trim, -drop, 0],
      ] as const) {
        p.x = pose.x;
        p.y = pose.y;
        p.z = z;
        p.yaw = pose.angle;
        p.pitch = k.pitch;
        p.roll = k.roll;
        p.scale = 1;
        p.anim2 = ex;
        p.baseX = pose.x;
        p.baseY = pose.y;
        p.floor = 0;
        p.shadow = shadow;
        drawModel(out, cam, modelRow(model), p, order);
      }
    },
    forget(id) {
      kept.delete(id);
    },
    reset() {
      kept.clear();
    },
    held: () => kept.size,
  };
}
