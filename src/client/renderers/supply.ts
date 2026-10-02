/**
 * The `supply` kind's renderer (Phase 6, P7c's recipe): the ammo box's crate
 * where it was put down — open, the lid back on its hinge and the belts of
 * brass inside while it has uses (its look's `crate` model), dark inside with
 * the lid flat beside it once it is empty (`empty`) —, a little larger than
 * life so it reads from the camera's height. Each time a friend takes rounds
 * from it (`supply`), it rocks on the floor for a moment. Its fog of war is
 * the default (a friend's always, an enemy's where the eye sees it).
 */
import { damp } from "../../core/math";
import { SUPPLY, type SupplyEntity } from "../../sim/supply/supply";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** How the crate is drawn (models: client/looks/equipment/models.ts), how large, and at what draw order (a loose weapon's). */
export const CRATE = { full: "ammo-crate", empty: "ammo-crate-empty", scale: 1.25, order: 3, shadow: 0.85 } as const;
/** How a crate rocks as a friend takes rounds from it: its roll (rad) at the start, and how fast it settles (1/s). */
const ROCK = { roll: 0.09, hop: 0.02, settle: 7 };

const place = placeOf();

export function supplyRenderer(): EntityRenderer<Known<SupplyEntity>> {
  /** How much each crate is still rocking (1 just taken from .. 0 still). */
  const rock = new Map<number, number>();
  const offs: (() => void)[] = [];
  return {
    kind: SUPPLY.id,
    attach(ctx) {
      offs.push(ctx.sim.events.on("supply", (e) => rock.set(e.entityId, 1)));
    },
    update(_ctx, frame) {
      for (const [id, k] of rock) {
        const next = damp(k, 0, ROCK.settle, Math.min(frame.dt, 0.1));
        if (next < 0.01) rock.delete(id);
        else rock.set(id, next);
      }
    },
    draw(_ctx, frame, e, pose, out, cam) {
      const k = rock.get(e.id) ?? 0;
      const wobble = k * Math.sin(frame.time * 38);
      place.x = pose.x;
      place.y = pose.y;
      place.z = k * ROCK.hop;
      place.yaw = pose.angle;
      place.pitch = 0;
      place.roll = wobble * ROCK.roll;
      place.scale = CRATE.scale;
      place.baseX = pose.x;
      place.baseY = pose.y;
      place.floor = 0;
      place.shadow = CRATE.shadow;
      drawModel(out, cam, modelRow(e.left > 0 ? CRATE.full : CRATE.empty), place, CRATE.order);
    },
    forget(id) {
      rock.delete(id);
    },
    reset() {
      rock.clear();
    },
    held: () => rock.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
