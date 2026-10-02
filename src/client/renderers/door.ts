/**
 * The `door` kind's renderer (sim/doors/door.ts): a door set in its wall, by its definition's look (DOOR_LOOKS).
 *
 * - **Its frame**: two jambs and a head standing proud of the wall's face round the doorway, on each side, and the
 *   threshold in it — there whether the door is open or shut.
 * - **Shut**, its tile is a solid block of the wall (the scene draws it: lit, shadowed and fogged as wall, of the
 *   door's material — what a round striking it meets); its leaf stands in the frame against each face of it — panels,
 *   rails, the handle at the latch edge — and its top lies over the tile — the frame's head, the leaf's line across it
 *   — so from either side and from above it reads as a door, not a block.
 * - **Open**, its tile is floor and its one leaf stands swung in against the jamb, hinged at the front of the doorway
 *   on the side away from its handle. Between the two it swings: the sim's `swing` (0 shut .. 1 open over its
 *   definition's time), followed frame by frame and eased, so it starts gently and settles.
 *
 * A structure of the map: always drawn (the GPU's fog of war dims each part where the eye does not reach: each side
 * of it is judged on the floor in front of that side, as a wall's face is). Its sounds are the audio's (`door`).
 */
import type { CameraView } from "../../render/frame";
import { DOORS } from "../../sim/content";
import { DOOR, isShut } from "../../sim/doors/door";
import type { DoorEntity } from "../../sim/doors/types";
import { TICK_DT } from "../../sim/types";
import type { DrawLists } from "../frame-builder";
import { DOOR_LOOKS } from "../looks/fixture-looks";
import { FRAME, HANDLE, LEAF } from "../looks/fixtures/door-models";
import { drawModel, placeOf } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import type { ClientContext } from "../system";
import { nearView } from "./fog";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Draw orders: with the props on the floor, the leaf over its frame, its top over both. */
export const DOOR_ORDER = { frame: 2.5, leaf: 2.6, top: 2.7 } as const;
/** Where each side of a door is judged by the fog of war: this far out from its tile's centre, this high (m). */
const SEEN = { out: 0.64, z: 1 } as const;
/** The open leaf's contact shadow on the doorway's floor. */
const SHADOW = 0.3;
/** A door farther than this past the view's edge (m) is not drawn. */
const MARGIN = 3;

const place = placeOf();

/** How far the leaf has turned (0 shut .. 1 open) for a swing of `k`: it starts gently and settles into the jamb. */
export const swingEase = (k: number): number => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));

/** Where a door's hinge is (world), on the side `side` of its tile (1: its front, the way it faces; -1: its back). */
export function hingeOf(e: Readonly<Pick<Known<DoorEntity>, "x" | "y" | "angle">>, side: number, out: { x: number; y: number }): { x: number; y: number } {
  const nx = Math.cos(e.angle);
  const ny = Math.sin(e.angle);
  const along = side * (0.5 + LEAF.rail);
  // Along the wall: the model's +y at the door's facing is (−ny, nx); the hinge is on its −y side.
  out.x = e.x + nx * along + ny * FRAME.opening;
  out.y = e.y + ny * along - nx * FRAME.opening;
  return out;
}

const hinge = { x: 0, y: 0 };

/**
 * Where a shut door's handle is (world, into `out`; its lock is under it), on the side `side` of its tile (1: its
 * front, -1: its back): along the leaf from that side's hinge, standing off the leaf's face.
 */
export function handleOf(e: Readonly<Pick<Known<DoorEntity>, "x" | "y" | "angle">>, side: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  hingeOf(e, side, hinge);
  const nx = Math.cos(e.angle);
  const ny = Math.sin(e.angle);
  const off = side * (LEAF.rail + HANDLE.proud);
  // The leaf runs along the wall from its hinge (the model's +x at yaw + 90°: (−ny, nx)).
  out.x = hinge.x - ny * HANDLE.along + nx * off;
  out.y = hinge.y + nx * HANDLE.along + ny * off;
  out.z = HANDLE.z;
  return out;
}

export function doorRenderer(): EntityRenderer<Known<DoorEntity>> {
  /** How far each door's leaf is shown swung (the sim's `swing`, followed between ticks). */
  const shown = new Map<number, number>();

  const model = (out: DrawLists, cam: CameraView, row: number, x: number, y: number, yaw: number, baseX: number, baseY: number, floor: number, shadow: number, order: number): void => {
    place.x = x;
    place.y = y;
    place.z = 0;
    place.yaw = yaw;
    place.pitch = 0;
    place.roll = 0;
    place.scale = 1;
    place.baseX = baseX;
    place.baseY = baseY;
    place.floor = floor;
    place.shadow = shadow;
    drawModel(out, cam, row, place, order);
  };

  return {
    kind: DOOR.id,
    update(ctx, frame) {
      // Each leaf toward where the sim has it, at its own pace, never more than a tick from the sim's.
      for (const d of ctx.sim.world.all(DOOR)) {
        const pace = Math.max(DOORS.get(d.def).swing, TICK_DT);
        const was = shown.get(d.id) ?? d.swing;
        const step = Math.max(0, frame.dt) / pace;
        const tick = TICK_DT / pace;
        const next = d.open ? was + step : was - step;
        shown.set(d.id, Math.min(d.swing + tick, Math.max(d.swing - tick, Math.min(1, Math.max(0, next)))));
      }
    },
    draw(ctx: ClientContext, _frame, e, _pose, out, cam) {
      const look = DOOR_LOOKS.find(e.def);
      if (!look) return;
      if (!nearView(ctx, cam, e.x, e.y, MARGIN)) return;
      const nx = Math.cos(e.angle);
      const ny = Math.sin(e.angle);
      const frontX = e.x + nx * SEEN.out;
      const frontY = e.y + ny * SEEN.out;
      const backX = e.x - nx * SEEN.out;
      const backY = e.y - ny * SEEN.out;
      // The frame, one side each way.
      const frame = modelRow(look.frame);
      model(out, cam, frame, e.x, e.y, e.angle, frontX, frontY, SEEN.z, 0, DOOR_ORDER.frame);
      model(out, cam, frame, e.x, e.y, e.angle + Math.PI, backX, backY, SEEN.z, 0, DOOR_ORDER.frame);
      const leaf = modelRow(look.leaf);
      const shut = isShut(e);
      const turn = shut ? 0 : swingEase(shown.get(e.id) ?? e.swing) * (Math.PI / 2);
      // The leaf at the front of the doorway: across it while shut, swung in to the jamb as it opens.
      hingeOf(e, 1, hinge);
      if (shut) model(out, cam, leaf, hinge.x, hinge.y, e.angle + Math.PI / 2, frontX, frontY, SEEN.z, 0, DOOR_ORDER.leaf);
      else model(out, cam, leaf, hinge.x, hinge.y, e.angle + Math.PI / 2 + turn, e.x, e.y, 0, SHADOW * (turn / (Math.PI / 2)), DOOR_ORDER.leaf);
      if (!shut) return;
      // Shut, its other face: the leaf against the back of its tile. And its top over the tile: seen as a wall's top is.
      hingeOf(e, -1, hinge);
      model(out, cam, leaf, hinge.x, hinge.y, e.angle + Math.PI / 2, backX, backY, SEEN.z, 0, DOOR_ORDER.leaf);
      model(out, cam, modelRow(look.top), e.x, e.y, e.angle, e.x, e.y, FRAME.top, 0, DOOR_ORDER.top);
    },
    forget(id) {
      shown.delete(id);
    },
    reset() {
      shown.clear();
    },
    held: () => shown.size,
  };
}
