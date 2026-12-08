/**
 * The camera of a manned emplacement (docs/tracks/emplacements.md): while the local player mans one, the view is its
 * look's (client/looks/emplacements/looks.ts `view`) — a little wider behind an MG; the mortar's targeting view pulls
 * well up and leans far toward the aim, so a point a hundred and more metres off can be picked with the mouse — and it
 * eases back to the settings' view when the player leaves. The camera's height rises with the view, so the world keeps
 * its perspective — but the eye does not see farther for it: a player's screen is the match's rule
 * (sim/perception/screen.ts: an MG nest's is a little taller, a mortar's stays its crew's own), so the targeting view
 * shows only what the crew sees in play, and the team's marks. Registers `__scrim.ext.seats` (`seated()`: what the
 * local player mans).
 */
import { seatWeapon } from "../../sim/seats/seats";
import type { EmplacementEntity } from "../../sim/seats/types";
import { LOOK_AHEAD, LOOK_AHEAD_MAX } from "../camera";
import { footViewHeight } from "../view-box";
import { registerDebug } from "../debug-ext";
import { EMPLACEMENT_LOOKS, type EmplacementLook } from "../looks/emplacement-looks";
import type { ClientContext, ClientSystem } from "../system";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** How far a targeting view leans toward the aim (a share of the way, capped at `max` m): the edge of the screen reaches ~150 m. */
export const TARGETING_LEAN = { share: 0.62, max: 115 } as const;

/** The look of what the local player mans (undefined: nothing). */
export function mannedLook(ctx: Pick<ClientContext, "sim" | "localId">): { look: EmplacementLook; e: Known<EmplacementEntity>; index: number } | undefined {
  const me = ownSoldier(ctx.sim, ctx.localId);
  const at = me?.alive ? seatWeapon(ctx.sim, me) : null;
  const e = at?.e as Known<EmplacementEntity> | undefined;
  const look = e ? EMPLACEMENT_LOOKS.find(e.def) : undefined;
  return look && e && at ? { look, e, index: at.index } : undefined;
}

export function seatsSystem(): ClientSystem {
  let seated = false;
  return {
    name: "seats",
    attach(ctx) {
      registerDebug("seats", {
        seated: () => {
          const m = mannedLook(ctx);
          return m ? { entityId: m.e.id, def: m.e.def, mount: m.index, view: m.look.view } : null;
        },
      });
    },
    update(ctx) {
      const cam = ctx.camera;
      const s = ctx.settings;
      const manned = mannedLook(ctx);
      const footH = footViewHeight(s.viewHeight, ctx.sim.state, ctx.visibility.enabled);
      if (manned) {
        const view = manned.look.view;
        cam.baseViewHeight = view.height;
        cam.baseHeight = s.cameraHeight * (view.height / footH);
        cam.lookAhead = view.targeting ? TARGETING_LEAN.share : LOOK_AHEAD;
        cam.lookAheadMax = view.targeting ? TARGETING_LEAN.max : LOOK_AHEAD_MAX;
        seated = true;
      } else if (seated) {
        cam.baseViewHeight = footH;
        cam.baseHeight = s.cameraHeight;
        cam.lookAhead = LOOK_AHEAD;
        cam.lookAheadMax = LOOK_AHEAD_MAX;
        seated = false;
      }
    },
  };
}
