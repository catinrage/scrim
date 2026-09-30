/**
 * What a soldier wears on its back for what it carries (a minigun's ammo pack, the flamethrower's tanks) is drawn by
 * the soldier shader on the soldier's quad: the quad must cover it in every frame of a walk. It covered only the
 * joints, so its back edge followed the rear foot and the tanks showed one step and were cut off the next.
 */
import { describe, expect, test } from "bun:test";
import type { DrawLists } from "../src/client/frame-builder";
import { boundsOf } from "../src/client/looks/model-draw";
import { modelRow } from "../src/client/looks/models";
import { drawSoldier, bodyBuffers, NO_PAINT, ORDER, type SoldierLook } from "../src/client/rig/draw";
import { packCorners, PACK_HANG } from "../src/client/rig/pack";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { DRAW_SCALE } from "../src/client/rig/space";
import type { CameraView } from "../src/render/frame";
import { SOLDIER_KIT } from "../src/render/glsl/entity-soldier-kit";
import type { WeaponId } from "../src/sim/types";

const DT = 1 / 64;
const CAM_H = 20;

interface Quad {
  cx: number;
  cy: number;
  rot: number;
  hw: number;
  hh: number;
}

/** The soldier entity's quad drawSoldier adds for `look` (no shadow). */
function soldierQuad(rig: SoldierRig, inp: RigInput, look: SoldierLook, cam: CameraView): Quad {
  let quad: Quad | null = null;
  const out = {
    entities: {
      add: (_kind: string, cx: number, cy: number, _z: number, rot: number, hw: number, hh: number) => {
        quad = { cx, cy, rot, hw, hh };
        return {};
      },
    },
  } as unknown as DrawLists;
  drawSoldier(out, cam, rig.update(inp), look, bodyBuffers(), inp.time, ORDER.soldier, false);
  return quad!;
}

/** Is the world point (x, y, z) inside `q` as a camera at `cam` sees it (QuadCover's projection)? */
function inside(q: Quad, cam: CameraView, x: number, y: number, z: number): boolean {
  const k = CAM_H / (CAM_H - z);
  const px = cam.x + (x - cam.x) * k - q.cx;
  const py = cam.y + (y - cam.y) * k - q.cy;
  const c = Math.cos(q.rot);
  const s = Math.sin(q.rot);
  return Math.abs(c * px + s * py) <= q.hw + 1e-6 && Math.abs(-s * px + c * py) <= q.hh + 1e-6;
}

describe("a worn pack stays on the soldier's quad", () => {
  test("PACK_HANG is where the soldier shader hangs it", () => {
    expect(SOLDIER_KIT).toContain(`vec3 po = chest - F * ${PACK_HANG.back} - U * ${PACK_HANG.down};`);
  });

  for (const [gun, pack] of [
    ["flamethrower", "flamethrower-tanks"],
    ["m134", "m134-pack"],
  ] as const) {
    test(`${pack}: every corner of it, in every frame of a walk and a turn`, () => {
      const worn = modelRow(pack);
      const b = boundsOf(worn)!;
      const look: SoldierLook = { row: 0, ring: NO_PAINT, local: false, seed: 0, alpha: 1, rim: 0, flashlight: false, lie: null, held: 0, crouch: 0, spin: 0, heat: 0, worn, kit: null };
      const rig = new SoldierRig(3, 10, 10, 0);
      const corners = new Array<number>(24).fill(0);
      let x = 10;
      let y = 10;
      let missed = 0;
      for (let i = 0; i < 256; i++) {
        const aim = i < 128 ? 0 : Math.PI * 0.6;
        x += Math.cos(aim) * 4 * DT;
        y += Math.sin(aim) * 4 * DT;
        const inp: RigInput = { x, y, aim, aimX: x + Math.cos(aim) * 6, aimY: y + Math.sin(aim) * 6, inHand: gun as WeaponId, grenadeHold: 0, time: i * DT, dt: DT };
        // The camera off to one side: higher points lean away from it.
        const cam = { x: x * DRAW_SCALE.xy + 3, y: y * DRAW_SCALE.xy - 2, height: CAM_H } as CameraView;
        const q = soldierQuad(rig, inp, look, cam);
        packCorners(rig.pose, b, corners);
        for (let k = 0; k < 8; k++) {
          if (!inside(q, cam, corners[k * 3]! * DRAW_SCALE.xy, corners[k * 3 + 1]! * DRAW_SCALE.xy, corners[k * 3 + 2]! * DRAW_SCALE.z)) missed++;
        }
      }
      expect(missed).toBe(0);
    });
  }
});
