/**
 * The `switch` kind's renderer (sim/lamps/switch.ts): a switch's box on its wall, by its definition's look
 * (SWITCH_LOOKS) — its toggle up and its pilot lamp green while its lamps burn, down and red when they are off (a
 * fuse box: its throw lever, its power). The pilot lamp glows whatever the hour, so it is found in the dark. A
 * structure of the map: always drawn, judged by the fog of war on the floor in front of it.
 */
import { SWITCH, switchOn } from "../../sim/lamps/switch";
import type { SwitchEntity } from "../../sim/lamps/types";
import { SWITCH_LOOKS } from "../looks/fixture-looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { nearView } from "./fog";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Draw order: with what hangs on walls (a tripwire's box). */
export const SWITCH_ORDER = 3;
/** Where it is judged by the fog of war: this far out from its wall (m). */
const SEEN_OUT = 0.3;
/** One farther than this past the view's edge (m) is not drawn. */
const MARGIN = 2;

const place = placeOf();

export function switchRenderer(): EntityRenderer<Known<SwitchEntity>> {
  return {
    kind: SWITCH.id,
    draw(ctx, _frame, e, _pose, out, cam) {
      const look = SWITCH_LOOKS.find(e.def);
      if (!look) return;
      if (!nearView(ctx, cam, e.x, e.y, MARGIN)) return;
      place.x = e.x;
      place.y = e.y;
      place.z = e.z;
      place.yaw = e.angle;
      place.pitch = 0;
      place.roll = 0;
      place.scale = look.scale;
      place.baseX = e.x + Math.cos(e.angle) * SEEN_OUT;
      place.baseY = e.y + Math.sin(e.angle) * SEEN_OUT;
      place.floor = e.z;
      place.shadow = 0;
      drawModel(out, cam, modelRow(switchOn(ctx.sim, e) ? look.on : look.off), place, SWITCH_ORDER);
    },
  };
}
