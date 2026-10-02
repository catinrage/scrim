/**
 * The `ruin` kind's renderer (Buildings: sim/build/ruin.ts): what a wrecked building leaves — its look's wreck
 * model, charred (the model shader's scorch: soot, rust where paint burnt off, the lamps dead), embers glowing in it
 * while it smoulders; a site's wreck is a smaller heap (as many of the wreck's parts as there was of the building).
 * It fades away over its last seconds. Its smoke is the effects' (client/systems/build/fx.ts). A map structure now:
 * always drawn.
 */
import type { RuinEntity } from "../../sim/build/types";
import { RUIN } from "../../sim/build/ruin";
import { BUILDINGS } from "../../sim/content";
import { BUILDING_LOOKS } from "../looks/buildings";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelAt, modelRow } from "../looks/models";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Its draw order (under the bodies: rubble), and the seconds over which it goes at the end of its life. */
const RUBBLE = { order: 4.4, fade: 4 } as const;

const place = placeOf();

export function ruinRenderer(): EntityRenderer<Known<RuinEntity>> {
  const extras = new Map<number, Float32Array>();
  return {
    kind: RUIN.id,
    visible: () => true,
    draw(_ctx, _frame, e, pose, out, cam) {
      const look = BUILDING_LOOKS.find(e.def);
      if (!look?.wreck) return;
      const def = BUILDINGS.get(e.def);
      let ex = extras.get(e.id);
      if (!ex) {
        ex = new Float32Array(12);
        extras.set(e.id, ex);
      }
      const row = modelRow(look.wreck);
      // Embers through the char while it smoulders, dying down toward the end of it.
      const burning = Math.max(0, 1 - e.age / Math.max(1e-6, def.wreck.burn));
      ex[5] = burning > 0 ? 0.3 + 0.7 * burning : 0;
      // A site's wreck: as much of the heap as there was of the building.
      ex[6] = e.progress >= 1 ? 0 : Math.max(2, Math.ceil((modelAt(row)?.parts.length ?? 2) * e.progress));
      // Going, at the end of its time: seen through more and more.
      const left = def.wreck.life - e.age;
      ex[7] = left < RUBBLE.fade ? Math.min(0.999, Math.max(0.02, left / RUBBLE.fade)) : 0;
      ex[8] = ex[9] = ex[10] = 0.3;
      ex[11] = look.char;
      place.x = pose.x;
      place.y = pose.y;
      place.z = 0;
      place.yaw = pose.angle;
      place.pitch = 0;
      place.roll = 0;
      place.scale = 1;
      place.anim2 = ex;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = 0;
      place.shadow = 0.45;
      drawModel(out, cam, row, place, RUBBLE.order);
    },
    forget(id) {
      extras.delete(id);
    },
    reset() {
      extras.clear();
    },
    held: () => extras.size,
  };
}
