/**
 * The `decoy` kind's renderer (sound: sim/decoys/decoy.ts; P7c's recipe): what left the decoy lies where it came to
 * rest — its item's model at its thrown scale (its look's `grenade.scale`), flat on what it lies on, turned as the
 * sim turned it. That is all of it that anyone sees who is not of its owner's side: what it is doing is drawn for
 * them alone (client/systems/arcana/decoy-fx.ts, on the sim's `decoy` events). Hidden by the fog of war as every
 * entity is (renderers/fog.ts: its owner's side always sees it).
 */
import { DECOY_KIND, type DecoyEntity } from "../../sim/decoys/decoy";
import { lookOf } from "../looks";
import { itemModelRow } from "../looks/model-items";
import { fromTurn, quat } from "./orient";
import { drawThrown } from "./thrown";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

const lying = quat();

export function decoyRenderer(): EntityRenderer<Known<DecoyEntity>> {
  return {
    kind: DECOY_KIND.id,
    draw(ctx, _frame, e, pose, out, cam) {
      const row = itemModelRow(e.item);
      if (row === 0) return;
      fromTurn(pose.angle, 0, 0, lying);
      drawThrown(out, cam, row, lying, lookOf(e.item)?.grenade?.scale ?? 1, pose.x, pose.y, pose.z, Math.min(pose.z, ctx.sim.map.groundAt(pose.x, pose.y)));
    },
  };
}
