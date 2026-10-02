/**
 * The `pickup` kind's renderer (P7c): a weapon lying in the world, drawn with
 * its item's model (the `model` shader, client/looks/model-draw.ts drawLying)
 * at the soldiers' scale — on its side as its model's rest pose says, on its
 * lowest point, a soft contact shadow under it.
 *
 *  - Loose (let go of, flung, tossed with G) and at an item spawn: where the
 *    sim has it, tumbling as it falls and slides (interpolated).
 *  - On a rack prop: lying along the rack's planks on its top (the prop's own
 *    shader draws only the trestle), its contact shadow on the planks. An
 *    empty rack shows empty until it refills.
 *
 * A gun a soldier lets go of as it dies waits for its fall to show: the fall
 * waits for the killing tracer (client/tracer.ts; the soldier system shows
 * it), but the sim throws the gun loose at once, so until then it is hidden,
 * and from then on drawn where it was a tracer's flight ago (rig/drop-lag.ts),
 * leaving the falling hands instead of popping out ahead of them.
 */
import { PICKUP, type PickupEntity, type RackEntity } from "../../sim/drops";
import type { SimEventMap } from "../../sim/events";
import { PROP_INFO } from "../../sim/map-types";
import { lookOf } from "../looks";
import { drawLying, MAG_OUT_ANIM2, NO_ANIM2 } from "../looks/model-draw";
import type { ItemInstance } from "../../sim/items/inventory";
import { itemModelRow } from "../looks/model-items";
import { DropLag } from "../rig/drop-lag";
import { ORDER } from "../rig/draw";
import type { ClientContext } from "../system";
import { TracerClock } from "../tracer";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Entity draw order of a racked gun: over its rack (props.ts ORDER.ground 2), under the loose weapons (rig/draw.ts ORDER.drop 3). */
export const RACKED_ORDER = 2.5;

/** How a weapon lies: a launcher that shows its load (its look's `showsLoad`) with its mouth empty when nothing is in it. */
export const lyingAnim2 = (item: Pick<ItemInstance, "def" | "mag">): Float32Array => (item.mag <= 0 && lookOf(item.def)?.showsLoad ? MAG_OUT_ANIM2 : NO_ANIM2);

/** A lagged gun's interpolated pose (scratch). */
const at = { x: 0, y: 0, z: 0, angle: 0 };

export function pickupRenderer(): EntityRenderer<Known<PickupEntity>> {
  /** The fall of each soldier waits for the killing tracer (key `s<id>`), as the soldier system's does. */
  const tracers = new TracerClock();
  const lagged = new DropLag();
  const offs: (() => void)[] = [];

  /** The top of the rack prop a racked gun lies on (-1: loose, or an item spawn's, which lies on the ground). */
  function rackTop(ctx: ClientContext, rack: Known<RackEntity> | undefined): number {
    const prop = rack && rack.prop >= 0 ? ctx.sim.map.data.props[rack.prop] : undefined;
    return prop ? (PROP_INFO[prop.kind].top ?? -1) : -1;
  }

  return {
    kind: PICKUP.id,
    attach(ctx) {
      const ev = ctx.sim.events;
      const on = <K extends keyof SimEventMap>(type: K, fn: (e: SimEventMap[K]) => void) => offs.push(ev.on(type, fn));
      offs.push(tracers.follow(ev));
      on("death", (e) => {
        if (e.victimKind === "dummy") return;
        const flight = tracers.delay(e.killerId, e.source, e.x, e.y);
        tracers.when(`s${e.victimId}`, e.killerId, e.source, e.x, e.y, () => lagged.reveal(e.victimId, flight));
      });
      // The gun a soldier lets go of as it dies waits for its fall to show.
      on("drop", (e) => {
        if (!ctx.sim.soldier(e.soldierId)?.alive && tracers.pending(`s${e.soldierId}`)) lagged.hold(e.dropId, e.soldierId);
      });
      // A respawn shows a fall still waiting first (the soldier system does the same for the body).
      on("spawn", (e) => tracers.flush(`s${e.soldierId}`));
      on("leave", (e) => {
        tracers.cancel(`s${e.soldierId}`);
        lagged.prune(() => true, e.soldierId);
      });
    },
    update(ctx, frame) {
      tracers.advance(frame.dt, frame.time);
      if (lagged.size === 0) return;
      const world = ctx.sim.world;
      lagged.prune((id) => world.get(id)?.kind === PICKUP.id);
      for (const d of world.all(PICKUP)) {
        frame.interp.pose(d.id, d.x, d.y, d.z, d.angle, frame.alpha, at);
        lagged.record(d.id, frame.time, at, Math.hypot(d.vx, d.vy, d.vz) > 1e-3);
      }
    },
    draw(ctx, frame, d, pose, out, cam) {
      // A gun on the floor keeps its mode (a USP-S dropped with its can off lies without it).
      const row = itemModelRow(d.item.def, d.item.mode);
      const rack = d.rack >= 0 ? (ctx.sim.world.get(d.rack) as Known<RackEntity> | undefined) : undefined;
      const top = rackTop(ctx, rack);
      if (rack && top >= 0) {
        // On its top, along its planks (the rack's facing turned a quarter), as the rack's shader laid its gun before.
        drawLying(out, cam, row, rack.x, rack.y, top, rack.angle + Math.PI / 2, RACKED_ORDER, top, -1, undefined, lyingAnim2(d.item));
        return;
      }
      if (!lagged.pose(d.id, frame.time, pose)) return;
      drawLying(out, cam, row, pose.x, pose.y, pose.z, pose.angle, ORDER.drop, ctx.sim.map.groundAt(pose.x, pose.y), -1, undefined, lyingAnim2(d.item));
    },
    reset() {
      lagged.clear();
    },
    held: () => lagged.size,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
