/**
 * The `cuffs` kind's renderer (docs/plan M14; P7c's recipe): cuffs locked on
 * a soldier, drawn on his wrists — the rig holds them together behind the
 * small of his back (client/rig/bound.ts), and the cuffs lie between his two
 * hands, across his back — just after his body, larger than life so the
 * steel reads from the camera's height. He is on his knees under them (the
 * sim's hold; the rig's bound pose). Hidden with him by the fog of war.
 */
import { CUFFS } from "../../sim/heist/cuffs";
import type { CuffsEntity } from "../../sim/heist/types";
import { eyeHeight } from "../../sim/stance";
import { friendly } from "../../sim/teams/teams";
import { lookOf } from "../looks";
import { CUFFS_WORN } from "../looks/heist/looks";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { livePose } from "../rig/anchors";
import { wristsOf } from "../rig/bound";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** Drawn just after their wearer; they lie this far over the wrists (body m: on the sleeves, not in them). */
const AFTER = 0.035;
const OVER = 0.03;

const place = placeOf();
const wrists = { x: 0, y: 0, z: 0 };

export function cuffsRenderer(): EntityRenderer<Known<CuffsEntity>> {
  return {
    kind: CUFFS.id,
    visible(ctx, e) {
      const s = ctx.sim.soldier(e.on);
      if (!s) return false;
      if (s.id === ctx.localId) return true;
      const me = ownSoldier(ctx.sim, ctx.localId);
      return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
    },
    draw(ctx, _frame, e, _pose, out, cam) {
      const s = ctx.sim.soldier(e.on);
      const rig = s ? livePose(s.id) : undefined;
      const look = lookOf(e.item);
      if (!s || !rig || !look) return;
      // Between his two hands, a bracelet on each wrist: its length (the model's y) from one hand to the other.
      wristsOf(rig, wrists);
      place.x = wrists.x * DRAW_SCALE.xy;
      place.y = wrists.y * DRAW_SCALE.xy;
      place.z = (wrists.z + OVER) * DRAW_SCALE.z;
      place.yaw = Math.atan2(rig.handR.y - rig.handL.y, rig.handR.x - rig.handL.x) - Math.PI / 2;
      place.pitch = 0;
      place.roll = 0;
      place.scale = CUFFS_WORN.scale;
      place.baseX = s.x;
      place.baseY = s.y;
      place.floor = eyeHeight(s);
      place.shadow = 0;
      drawModel(out, cam, modelRow(look.model), place, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER);
    },
  };
}
