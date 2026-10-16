/**
 * Hands up on the rig (client/rig/hands-up.ts): both hands above the head and out either side of it, the arms their
 * lengths, the elbows out — eased in, standing and walking; and the dial a soldier sees while cuffs go on it
 * (ui/channel-bar.ts `seizedOf`), and the hint when its hands are not empty (ui/hands-up-hint.ts).
 */
import { describe, expect, test } from "bun:test";
import { BODY, clonePose, type RigInput, type RigPose } from "../src/client/rig/body";
import { easeHandsUp, handsUpLayer } from "../src/client/rig/hands-up";
import { SoldierRig } from "../src/client/rig/rig";
import { dist3, toFrame, v3 } from "../src/client/rig/vec";
import type { OwnSoldier } from "../src/sim/known";
import { channelOf, seizedOf, SEIZED_LABEL } from "../src/ui/channel-bar";
import { HandsUpHint, HOLSTER_FIRST } from "../src/ui/hands-up-hint";

const DT = 1 / 60;

/** A rig at (5, 5) facing east, `seconds` of frames, its hands up as `up` says, walking east at `speed` m/s. */
function run(seconds: number, up: number, speed = 0): RigPose {
  const rig = new SoldierRig(5, 5, 5, 0);
  let pose!: RigPose;
  for (let i = 0, x = 5; i < Math.round(seconds / DT); i++, x += speed * DT) {
    const t = i * DT;
    const inp: RigInput = { x, y: 5, aim: 0, aimX: x + 6, aimY: 5, inHand: null, grenadeHold: 0, time: t, dt: DT, crouch: 0, handsUp: up };
    pose = clonePose(rig.update(inp));
  }
  return pose;
}

const local = (p: RigPose, j: { x: number; y: number; z: number }) => toFrame(v3(p.x, p.y, 0), 0, j);

describe("hands up, drawn", () => {
  for (const [name, speed] of [["standing", 0], ["walking", 2.2]] as const) {
    test(`${name}: both hands above the head, either side of it, the arms their lengths and the elbows out`, () => {
      const p = run(1, 1, speed);
      for (const [hand, elbow, shoulder, side] of [[p.handL, p.elbowL, p.shoulderL, -1], [p.handR, p.elbowR, p.shoulderR, 1]] as const) {
        expect(hand.z).toBeGreaterThan(BODY.headHeight + 0.15);
        const h = local(p, hand);
        const e = local(p, elbow);
        // Out to its own side, the elbow further out than the hand (a goal post, not a V over the head).
        expect(Math.sign(h.y)).toBe(side);
        expect(Math.abs(e.y)).toBeGreaterThan(Math.abs(h.y) - 0.02);
        expect(dist3(shoulder, elbow)).toBeCloseTo(BODY.upperArm, 3);
        expect(dist3(elbow, hand)).toBeCloseTo(BODY.forearm, 3);
      }
      expect(p.weapon.id).toBeNull();
    });
  }

  test("down, the layer is nothing; it eases in and out", () => {
    const rest = run(0.5, 0);
    expect(handsUpLayer(rest, 0)).toBe(rest);
    expect(rest.handL.z).toBeLessThan(BODY.shoulderHeight);
    let k = 0;
    for (let i = 0; i < 12; i++) k = easeHandsUp(k, 1, DT);
    expect(k).toBeGreaterThan(0.85);
    for (let i = 0; i < 30; i++) k = easeHandsUp(k, 0, DT);
    expect(k).toBeLessThan(0.05);
  });
});

describe("the HUD", () => {
  const me = (status: OwnSoldier["status"], extra: Partial<OwnSoldier> = {}): OwnSoldier => ({ alive: true, busy: null, status, items: [], hand: -1, handsUp: false, ...extra }) as unknown as OwnSoldier;

  test("cuffs going on: the dial says 'Being cuffed', filling as the hands get on", () => {
    const seized = me([{ id: "seized", amount: 0.5, hold: 0.05, source: "cuffs", by: 2, pulse: 0, carry: 0 }]);
    expect(seizedOf(seized)).toMatchObject({ label: SEIZED_LABEL, progress: 0.5, left: 1 });
    expect(channelOf(seized)?.label).toBe(SEIZED_LABEL);
    expect(channelOf(me([]))).toBeNull();
  });

  test("its key with something in hand: 'Holster first (0)' a moment; with empty hands, nothing", () => {
    const hint = new HandsUpHint();
    const armed = me([], { items: [{ uid: 7, def: "pistol", count: 1 }] as OwnSoldier["items"], hand: 7 });
    hint.update(armed, true, DT);
    expect(hint.text).toBe(HOLSTER_FIRST);
    hint.update(armed, false, 2);
    expect(hint.text).toBe("");
    hint.update(me([]), true, DT);
    expect(hint.text).toBe("");
  });
});
