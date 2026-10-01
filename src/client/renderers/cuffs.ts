/**
 * The `cuffs` kind's renderer (docs/plan M14; P7c's recipe): cuffs locked on
 * a soldier, drawn where his wrists are held — behind the small of his back,
 * turned with his hips — just after his body, larger than life so the steel
 * reads from the camera's height. He is on his knees under them (the sim's
 * hold; the rig's kneel). Hidden with him by the fog of war.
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
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { EntityRenderer } from "./types";

/** Where the wrists are held (body space, the pelvis's frame): behind it, a little above the belt. */
const WRISTS = { back: -0.2, up: 0.12 } as const;
/** Drawn just after their wearer. */
const AFTER = 0.035;

const place = placeOf();

export function cuffsRenderer(): EntityRenderer<CuffsEntity> {
  return {
    kind: CUFFS.id,
    visible(ctx, e) {
      const s = ctx.sim.soldier(e.on);
      if (!s) return false;
      if (s.id === ctx.localId) return true;
      const me = ctx.sim.soldier(ctx.localId);
      return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
    },
    draw(ctx, _frame, e, _pose, out, cam) {
      const s = ctx.sim.soldier(e.on);
      const rig = s ? livePose(s.id) : undefined;
      const look = lookOf(e.item);
      if (!s || !rig || !look) return;
      const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
      place.x = (rig.pelvis.x + Math.cos(facing) * WRISTS.back) * DRAW_SCALE.xy;
      place.y = (rig.pelvis.y + Math.sin(facing) * WRISTS.back) * DRAW_SCALE.xy;
      place.z = (rig.pelvis.z + WRISTS.up) * DRAW_SCALE.z;
      place.yaw = facing;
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
