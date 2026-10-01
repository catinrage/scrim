/**
 * The `loot` kind's renderer (docs/plan M14; P7c's recipe): the bag of loot.
 *
 *  - Lying on the floor, it is its look's model where it was put, a little
 *    larger than life so it reads from the camera's height, a soft contact
 *    shadow under it.
 *  - On its safe's shelf (the sim's `inSafe`), it lies along the safe's
 *    depth at the shelf's height, drawn before the safe: the safe's body
 *    covers what is inside it, and the end in its open mouth shows.
 *  - Carried, it rides across its carrier's back: slung behind the chest of
 *    the rig's live pose, turned with the shoulders, drawn just after the
 *    body (it covers the shoulders from above) — and lower as he crouches,
 *    since the chest is. Its carrier hidden by the fog of war hides it too.
 */
import { inSafe, LOOT } from "../../sim/heist/loot";
import type { LootEntity } from "../../sim/heist/types";
import { eyeHeight } from "../../sim/stance";
import type { Soldier } from "../../sim/state";
import { friendly } from "../../sim/teams/teams";
import { LOOT_LOOKS } from "../looks/heist/looks";
import { BAG } from "../looks/heist/models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { livePose } from "../rig/anchors";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { ClientContext } from "../system";
import { seenByEye } from "./fog";
import { SAFE_ORDER } from "./safe";
import type { EntityRenderer } from "./types";

/** Where a carried bag rides (body space, the chest's frame): behind the chest and a little under the shoulders, its length across the back. */
export const SLUNG = { back: -0.2, down: -0.16 } as const;
/** Drawn just after its carrier. */
const AFTER = 0.03;
/** On its safe's shelf it is drawn this much before the safe (the safe's body lays over what is inside it). */
const BEFORE_SAFE = 0.05;

const place = placeOf();

/** The soldiers system's fog of war: the local player and its friends always, anyone else eye to eye (and lit, in the dark). */
function carrierSeen(ctx: ClientContext, s: Soldier): boolean {
  if (s.id === ctx.localId) return true;
  const me = ctx.sim.soldier(ctx.localId);
  return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s), s.id);
}

export function lootRenderer(): EntityRenderer<LootEntity> {
  return {
    kind: LOOT.id,
    visible(ctx, e, pose) {
      const s = e.carrier >= 0 ? ctx.sim.soldier(e.carrier) : undefined;
      // Carried: as its carrier is seen (friends always, anyone else eye to eye); lying: the entities' own rule.
      return s ? carrierSeen(ctx, s) : seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z + BAG.z);
    },
    draw(ctx, _frame, e, pose, out, cam) {
      const look = LOOT_LOOKS[e.def];
      if (!look) return;
      const row = modelRow(look.model);
      const s = e.carrier >= 0 ? ctx.sim.soldier(e.carrier) : undefined;
      const rig = s ? livePose(s.id) : undefined;
      place.pitch = 0;
      place.roll = 0;
      if (s && rig) {
        // Across the back: the bag's length along the shoulders, its middle behind the chest.
        const facing = Math.atan2(rig.chestForward.y, rig.chestForward.x);
        place.x = (rig.chest.x + Math.cos(facing) * SLUNG.back) * DRAW_SCALE.xy;
        place.y = (rig.chest.y + Math.sin(facing) * SLUNG.back) * DRAW_SCALE.xy;
        place.z = (rig.chest.z + SLUNG.down) * DRAW_SCALE.z;
        place.yaw = facing + Math.PI / 2;
        place.scale = -1;
        place.baseX = s.x;
        place.baseY = s.y;
        place.floor = eyeHeight(s);
        place.shadow = 0;
        drawModel(out, cam, row, place, (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER);
        return;
      }
      if (s) return;
      const shelved = inSafe(e);
      place.x = pose.x;
      place.y = pose.y;
      place.z = pose.z;
      place.yaw = pose.angle + (shelved ? 0 : look.lie);
      place.scale = look.scale;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = pose.z;
      place.shadow = shelved ? 0 : look.shadow;
      drawModel(out, cam, row, place, shelved ? SAFE_ORDER - BEFORE_SAFE : ORDER.drop);
    },
  };
}
