/**
 * The `safe` kind's renderer (docs/plan M14; P7c's recipe): the safe where
 * the map put it, its door toward its facing — shut, or swung out on its
 * hinge once its lock has given: the door eases open over its look's time
 * from the moment the sim opened it (`openedAt`), and stays so. A structure
 * of the map: always drawn (the GPU's fog dims it where the eye does not
 * reach).
 */
import { clamp01 } from "../../core/math";
import { SAFE } from "../../sim/heist/safe";
import type { SafeEntity } from "../../sim/heist/types";
import { SAFE_LOOKS } from "../looks/heist/looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Its draw order: among the props on the floor, under the dropped weapons and the bodies. */
export const SAFE_ORDER = 2.4;

/** How far open a door is `t` of the way through its swing (0..1): quick off the bolts, settling against its stop. */
export const swingEase = (t: number): number => 1 - (1 - t) * (1 - t) * (1 - t);

const place = placeOf();
const anim2 = new Float32Array(4);
place.anim2 = anim2;

export function safeRenderer(): EntityRenderer<Known<SafeEntity>> {
  return {
    kind: SAFE.id,
    visible: () => true,
    draw(_ctx, frame, e, _pose, out, cam) {
      const look = SAFE_LOOKS[e.def];
      if (!look) return;
      const open = e.open ? swingEase(clamp01((frame.time - e.openedAt) / look.time)) : 0;
      // The door's turn about its hinge (the model's turret yaw): out toward the front, away from the frame.
      anim2[1] = -look.swing * open;
      place.x = e.x;
      place.y = e.y;
      place.z = 0;
      place.yaw = e.angle;
      place.pitch = 0;
      place.roll = 0;
      place.scale = look.scale;
      place.baseX = e.x;
      place.baseY = e.y;
      place.floor = 0;
      place.shadow = look.shadow;
      drawModel(out, cam, modelRow(look.model), place, SAFE_ORDER);
    },
  };
}
