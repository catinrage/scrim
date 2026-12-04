/**
 * Regression tests for `drawArmour` draw-call reduction (Track 3C):
 *  - Cuts per-soldier draw calls substantially on bulky multi-piece armours (`juggernaut`, `ghillie-suit`, `riot-gear`, `heavy-armour`)
 *  - Skips all pieces cleanly when off-screen or cloaked invisible (`shown < 0.02`)
 *  - Preserves every piece when fallen, semi-transparent, or un-occluded (`exo-suit`)
 *  - Preserves conditional pieces (`blast-vest` idle vs armed)
 */
import { describe, expect, test } from "bun:test";
import type { DrawLists } from "../src/client/frame-builder";
import { lookOf } from "../src/client/looks";
import { modelRow } from "../src/client/looks/models";
import { armourBuffers, drawArmour, type ArmourShown } from "../src/client/rig/armour-draw";
import { restPose, type RigPose } from "../src/client/rig/body";
import { SoldierRig } from "../src/client/rig/rig";
import { DRAW_SCALE } from "../src/client/rig/space";
import type { CameraView } from "../src/render/frame";

function makeShown(id: string, overrides: Partial<ArmourShown> = {}): ArmourShown {
  return {
    look: lookOf(id)!.armour!,
    team: [0.8, 0.2, 0.2],
    ground: [0.5, 0.45, 0.35],
    scorch: 0,
    embers: 0,
    led: 0,
    armed: false,
    cloak: 0,
    cloakOwn: false,
    swayPitch: 0,
    swayRoll: 0,
    suitRow: 0,
    ...overrides,
  };
}

function drawCount(id: string, pose: RigPose, cam: CameraView, x = 0, y = 0, alpha = 1, overrides: Partial<ArmourShown> = {}): number {
  let added = 0;
  const out = {
    entities: {
      add: () => {
        added++;
        return { depth: false, aloft: false };
      },
    },
  } as unknown as DrawLists;
  const n = drawArmour(out, cam, pose, makeShown(id, overrides), armourBuffers(), x, y, 0, alpha, 1);
  expect(n).toBe(added);
  return n;
}

describe("drawArmour draw-call reduction", () => {
  const centerCam: CameraView = { x: 0, y: 0, viewHeight: 15, height: 17 };
  const midCam: CameraView = { x: 3, y: 2, viewHeight: 15, height: 17 };
  const pose = restPose(0, 0, 0);

  test("juggernaut and ghillie-suit cut occluded overhead draw calls substantially", () => {
    const juggTotal = lookOf("juggernaut")!.armour!.pieces.length;
    const ghillieTotal = lookOf("ghillie-suit")!.armour!.pieces.length;
    expect(juggTotal).toBe(13);
    expect(ghillieTotal).toBe(13);

    // Center overhead: juggernaut drops from 13 to <= 6; ghillie-suit drops from 13 to <= 9.
    expect(drawCount("juggernaut", pose, centerCam)).toBeLessThanOrEqual(6);
    expect(drawCount("ghillie-suit", pose, centerCam)).toBeLessThanOrEqual(9);
    // Mid-screen perspective: juggernaut still drops strictly below 13.
    expect(drawCount("juggernaut", pose, midCam)).toBeLessThan(juggTotal);
    // Heavy armour and riot gear also cull occluded lower pieces.
    expect(drawCount("heavy-armour", pose, centerCam)).toBeLessThan(lookOf("heavy-armour")!.armour!.pieces.length);
    expect(drawCount("riot-gear", pose, centerCam)).toBeLessThan(lookOf("riot-gear")!.armour!.pieces.length);
  });

  test("off-screen and fully cloaked soldiers emit zero armour draws", () => {
    const farCam: CameraView = { x: 100, y: 100, viewHeight: 15, height: 17 };
    expect(drawCount("juggernaut", pose, farCam, 0, 0)).toBe(0);
    expect(drawCount("ghillie-suit", pose, farCam, 0, 0)).toBe(0);
    // Fully cloaked enemy (cloak = 1, cloakOwn = false -> shown = 0): zero draws.
    expect(drawCount("stealth-suit", pose, centerCam, 0, 0, 1, { cloak: 1, cloakOwn: false })).toBe(0);
    // Same cloak seen by wearer (cloakOwn = true -> shown >= CLOAK_OWN.keep): still drawn!
    expect(drawCount("stealth-suit", pose, centerCam, 0, 0, 1, { cloak: 1, cloakOwn: true })).toBe(lookOf("stealth-suit")!.armour!.pieces.length);
  });

  test("preserves all pieces when fallen, semi-transparent, or un-occluded (exo-suit), and respects armed conditionals", () => {
    // Fallen body lies sideways: never culls any piece.
    const fallenPose: RigPose = { ...pose, fallen: 1 };
    expect(drawCount("juggernaut", fallenPose, centerCam)).toBe(13);
    expect(drawCount("ghillie-suit", fallenPose, centerCam)).toBe(13);

    // Semi-transparent body: lower pieces show through, so never culls.
    expect(drawCount("juggernaut", pose, centerCam, 0, 0, 0.5)).toBe(13);

    // Exo-suit has an open frame with no opaque torso cover: zero false culls.
    expect(drawCount("exo-suit", pose, centerCam)).toBe(lookOf("exo-suit")!.armour!.pieces.length);

    // Walking rig with rifle stays valid and emits a positive subset of pieces.
    const rig = new SoldierRig(1, 0, 0, 0);
    let walkPose = pose;
    for (let i = 0; i < 60; i++) {
      walkPose = rig.update({ x: 3 * (i / 60), y: 0, aim: 0, aimX: 3 * (i / 60) + 5, aimY: 0, inHand: "carbine", grenadeHold: 0, time: i / 60, dt: 1 / 60 });
    }
    const wx = walkPose.pelvis.x * DRAW_SCALE.xy;
    const wy = walkPose.pelvis.y * DRAW_SCALE.xy;
    const walkDraws = drawCount("juggernaut", walkPose, { x: wx, y: wy, viewHeight: 15, height: 17 }, wx, wy);
    expect(walkDraws).toBeGreaterThanOrEqual(4);
    expect(walkDraws).toBeLessThan(13);

    // Blast vest keeps exact idle vs armed conditional pieces (clipped trigger on chest vs held trigger in raised left hand).
    const rowsFor = (armed: boolean): number[] => {
      const rows: number[] = [];
      const out = {
        entities: {
          add: (_s: string, _x: number, _y: number, _z: number, _r: number, _hw: number, _hh: number, _o: number, _p0: number[], p1: number[]) => {
            rows.push(p1[0]!);
            return { depth: false, aloft: false };
          },
        },
      } as unknown as DrawLists;
      // Raise the left hand forward as when arming the vest.
      const raised: RigPose = { ...pose, handL: { x: pose.chest.x + 0.45, y: pose.chest.y - 0.2, z: pose.chest.z + 0.1 } };
      drawArmour(out, centerCam, raised, makeShown("blast-vest", { armed }), armourBuffers(), 0, 0, 0, 1, 1);
      return rows;
    };
    const idleRows = rowsFor(false);
    const armedRows = rowsFor(true);
    expect(idleRows).toContain(modelRow("armour-blast-trigger-clip"));
    expect(idleRows).not.toContain(modelRow("armour-blast-trigger"));
    expect(armedRows).toContain(modelRow("armour-blast-trigger"));
    expect(armedRows).not.toContain(modelRow("armour-blast-trigger-clip"));
  });
});
