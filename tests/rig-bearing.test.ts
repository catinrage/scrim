/**
 * How a body carries itself (client/rig/bearing.ts, rig-manner.ts; Heist:
 * the thief and the guard as characters): a thief's empty hands — hanging
 * loose, swinging against the legs, low in a sneak, pumping at a run — and a
 * guard's — the sidearm at the belt until he is alarmed, drawn from the
 * holster and put back —, every change eased: no joint jumps between two
 * frames. A bearing may carry a torch in the off hand (none does since the
 * flashlight went to the shoulder: client/looks/equipment/flashlight.ts; the
 * watchman's old one is held here): held out ahead when suspicious, turned
 * onto what the other hand works at. Without a bearing a soldier's pose is
 * what it was.
 */
import { describe, expect, test } from "bun:test";
import { TEAM_LOOKS } from "../src/client/looks/team-looks";
import { BEARINGS, bearingOf, bearingState, BURDEN, freeHands, inFist, raised, stepDraw, toGrip, type Bearing } from "../src/client/rig/bearing";
import { BODY, clonePose, type RigInput, type RigPose } from "../src/client/rig/body";
import { HOLDS } from "../src/client/rig/holds";
import { SoldierRig } from "../src/client/rig/rig";
import { dist3, inFrame, toFrame, v3, type V3 } from "../src/client/rig/vec";
import { shipped } from "./test-defs";

/**
 * A watchman who carries a torch in his off hand while his light is on, as the guards did before the flashlight went
 * to the shoulder: the rig's torch carry (rig/bearing.ts TorchCarry, rig/rig-manner.ts), still there for a bearing that
 * names one.
 */
const TORCH_BEARER: Bearing = {
  ...BEARINGS.watchman,
  torch: { carry: v3(0.24, -0.19, 1.06), raised: v3(0.5, -0.07, 1.47), under: v3(-0.025, -0.07, -0.065), work: v3(0.2, -0.36, 1.2), workElbow: v3(-0.5, -0.8, -0.45) },
};

const DT = 1 / 60;
const ARM = BODY.upperArm + BODY.forearm;
const JOINTS = ["pelvis", "chest", "head", "kneeL", "kneeR", "ankleL", "ankleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR"] as const;

/** A body driven as the sim drives one: it moves at (vx, vy), its crouch runs over 0.18 s; every pose is kept. */
class Body {
  readonly rig: SoldierRig;
  x = 5;
  y = 5;
  t = 0;
  crouch = 0;
  pose!: RigPose;
  /** The farthest any joint went in one frame, over the body's own travel (m). */
  step = 0;
  /** The longest either arm was (shoulder to hand, m). */
  arm = 0;
  constructor(
    readonly bearing: Bearing | undefined,
    readonly aim = 0,
    id = 5,
  ) {
    this.rig = new SoldierRig(id, this.x, this.y, aim);
  }
  run(seconds: number, extra: Partial<RigInput> = {}, v: readonly [number, number] = [0, 0], crouch = 0, each?: (p: RigPose, t: number) => void): RigPose {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      this.x += v[0] * DT;
      this.y += v[1] * DT;
      this.t += DT;
      this.crouch += Math.max(-DT / 0.18, Math.min(DT / 0.18, crouch - this.crouch));
      const inp: RigInput = { x: this.x, y: this.y, aim: this.aim, aimX: this.x + Math.cos(this.aim) * 6, aimY: this.y + Math.sin(this.aim) * 6, inHand: null, grenadeHold: 0, time: this.t, dt: DT, crouch: this.crouch, bearing: this.bearing, ...extra };
      const p = clonePose(this.rig.update(inp));
      if (this.pose) for (const k of JOINTS) this.step = Math.max(this.step, dist3(p[k], this.pose[k]) - Math.hypot(v[0], v[1]) * DT);
      this.arm = Math.max(this.arm, dist3(p.shoulderL, p.handL), dist3(p.shoulderR, p.handR));
      this.pose = p;
      each?.(p, this.t);
    }
    return this.pose;
  }
  /** A point of the pose in the body's own frame (forward, right, up from where it stands). */
  local(p: V3): V3 {
    return toFrame(v3(this.x, this.y, 0), this.aim, p);
  }
}

function whole(p: RigPose): void {
  expect(dist3(p.shoulderL, p.elbowL)).toBeCloseTo(BODY.upperArm, 5);
  expect(dist3(p.elbowL, p.handL)).toBeCloseTo(BODY.forearm, 5);
  expect(dist3(p.shoulderR, p.elbowR)).toBeCloseTo(BODY.upperArm, 5);
  expect(dist3(p.elbowR, p.handR)).toBeCloseTo(BODY.forearm, 5);
  expect(dist3(p.hipL, p.kneeL)).toBeCloseTo(BODY.thigh, 5);
  expect(dist3(p.kneeR, p.ankleR)).toBeCloseTo(BODY.shin, 5);
}

describe("the bearings (client/rig/bearing.ts)", () => {
  test("every bearing a team look names is in the table, and the heist's two sides each have their own", () => {
    for (const look of shipped(TEAM_LOOKS.all)) if (look.bearing !== undefined) expect({ look: look.id, known: bearingOf(look.bearing) !== undefined }).toEqual({ look: look.id, known: true });
    expect([TEAM_LOOKS.get("thieves").bearing, TEAM_LOOKS.get("guards").bearing]).toEqual(["prowler", "watchman"]);
    // The sandbox's sides are soldiers: none.
    expect([TEAM_LOOKS.get("raiders").bearing, TEAM_LOOKS.get("taskforce").bearing, bearingOf(undefined)]).toEqual([undefined, undefined, undefined]);
    // A watchman wears a holster; a prowler does not. Neither carries a torch: their light is on the shoulder.
    expect([BEARINGS.watchman.torch, BEARINGS.watchman.holster !== undefined, BEARINGS.prowler.torch, BEARINGS.prowler.holster]).toEqual([undefined, true, undefined, undefined]);
  });

  test("every spot a bearing puts a free hand at is within an arm's reach of its shoulder, standing, swung, raised or on a strap", () => {
    for (const [id, b] of Object.entries(BEARINGS)) {
      const st = bearingState();
      const left = { x: 0, y: 0, z: 0 };
      const right = { x: 0, y: 0, z: 0 };
      for (const arm of [-1, 0, 1])
        for (const run of [0, 1])
          for (const lit of [false, true])
            for (const alert of [0, 1])
              for (const burden of [0, 1]) {
                st.arm = arm;
                st.alert = alert;
                st.burden = burden;
                freeHands(b, st, { moving: 1, run, crouch: 0, hips: 0, lit }, left, right);
                // Standing: the shoulders at their height either side of the spine.
                for (const [hand, side] of [[left, -1], [right, 1]] as const) {
                  const reach = Math.hypot(hand.x, hand.y - side * BODY.shoulderHalfWidth, hand.z - BODY.shoulderHeight);
                  expect({ id, arm, run, lit, alert, burden, ok: reach < ARM - 0.03 }).toEqual({ id, arm, run, lit, alert, burden, ok: true });
                }
              }
    }
  });
});

describe("a soldier without a bearing", () => {
  test("is posed as it always was, whatever alert, light or load it is told of", () => {
    const a = new Body(undefined);
    const b = new Body(undefined);
    for (const [v, crouch, inHand] of [[[0, 0], 0, "carbine"], [[3, 1], 0, "carbine"], [[1, 0], 1, null], [[0, 0], 0, "taser"]] as const) {
      a.run(0.5, { inHand }, v, crouch);
      b.run(0.5, { inHand, alert: 2, lit: true, burden: 0, bound: 0, work: null, cue: null }, v, crouch);
      expect(b.pose).toEqual(a.pose);
    }
  });
});

describe("a thief's bearing (prowler)", () => {
  test("standing: both hands hang loose at the sides, the shoulders square to the aim; not a thrower's stance", () => {
    const thief = new Body(BEARINGS.prowler);
    const p = thief.run(1);
    whole(p);
    const l = thief.local(p.handL);
    const r = thief.local(p.handR);
    // Low, either side and close in (under the shoulders: a slim outline from above), a little forward: mirror
    // images of each other.
    expect(l.z).toBeLessThan(1.0);
    expect(r.z).toBeLessThan(1.0);
    expect(l.y).toBeLessThan(-0.15);
    expect(r.y).toBeGreaterThan(0.15);
    expect(Math.abs(l.y)).toBeLessThan(BODY.shoulderHalfWidth + 0.03);
    expect(Math.abs(thief.local(p.elbowL).y)).toBeLessThan(BODY.shoulderHalfWidth + 0.12);
    expect(Math.abs(l.x - r.x)).toBeLessThan(0.02);
    expect(Math.abs(l.z - r.z)).toBeLessThan(0.02);
    expect(Math.abs(thief.local(p.shoulderL).x - thief.local(p.shoulderR).x)).toBeLessThan(0.01);
    expect(p.weapon.id).toBeNull();
    // A soldier with nothing in hand holds one hand up before the chest (the grenade hold's free hand).
    const soldier = new Body(undefined);
    const q = soldier.run(1);
    expect(soldier.local(q.handL).z).toBeCloseTo(HOLDS.grenade.freeHand.z, 1);
  });

  test("walking: the arms swing against the legs — the hand opposite the leading foot is the one in front", () => {
    const thief = new Body(BEARINGS.prowler);
    let agree = 0;
    let n = 0;
    let swing = 0;
    thief.run(3, {}, [2.1, 0], 0, (p, t) => {
      if (t < 1) return;
      const feet = thief.local(p.ankleL).x - thief.local(p.ankleR).x;
      const hands = thief.local(p.handR).x - thief.local(p.handL).x;
      swing = Math.max(swing, Math.abs(hands));
      // Counted where the stride is well open (a foot clearly ahead).
      if (Math.abs(feet) < 0.25) return;
      n++;
      if (Math.sign(feet) === Math.sign(hands)) agree++;
    });
    expect(n).toBeGreaterThan(30);
    expect(agree / n).toBeGreaterThan(0.85);
    expect(swing).toBeGreaterThan(0.12);
    expect(thief.arm).toBeLessThan(ARM - 0.02);
    whole(thief.pose);
  });

  test("running: the hands come up and pump, the body leans in; sneaking: they go low and out ahead, the body low", () => {
    const stand = new Body(BEARINGS.prowler);
    stand.run(1);
    const runner = new Body(BEARINGS.prowler);
    let top = 0;
    let reach = 0;
    runner.run(2.5, {}, [4.2, 0], 0, (p, t) => {
      if (t < 1) return;
      top = Math.max(top, runner.local(p.handL).z, runner.local(p.handR).z);
      reach = Math.max(reach, runner.local(p.handR).x - runner.local(p.handL).x);
    });
    expect(top).toBeGreaterThan(stand.local(stand.pose.handL).z + 0.15);
    expect(reach).toBeGreaterThan(0.25);
    expect(runner.local(runner.pose.chest).x).toBeGreaterThan(stand.local(stand.pose.chest).x + 0.03);
    expect(runner.arm).toBeLessThan(ARM - 0.02);
    const sneak = new Body(BEARINGS.prowler);
    const p = sneak.run(2, {}, [1.4, 0], 1);
    whole(p);
    expect(p.pelvis.z).toBeLessThan(0.7);
    expect(p.handL.z).toBeLessThan(0.75);
    expect(sneak.local(p.handL).x).toBeGreaterThan(0.3);
    expect(sneak.local(p.handL).y).toBeLessThan(-0.25);
    expect(sneak.local(p.handR).y).toBeGreaterThan(0.25);
    expect(sneak.arm).toBeLessThan(ARM - 0.02);
  });

  test("under a load the off hand holds the strap at the shoulder and the back bends; it eases on and off", () => {
    const thief = new Body(BEARINGS.prowler);
    const free = thief.run(1);
    const chest = thief.local(free.chest).x;
    const laden = thief.run(1.5, { burden: 1 });
    whole(laden);
    const grip = inFrame(v3(thief.x, thief.y, 0), 0, BURDEN.grip.x, BURDEN.grip.y, BURDEN.grip.z);
    expect(dist3(laden.handL, grip)).toBeLessThan(0.02);
    expect(dist3(laden.handL, laden.shoulderL)).toBeLessThan(0.25);
    expect(thief.local(laden.chest).x).toBeGreaterThan(chest + 0.05);
    const after = thief.run(1.5);
    // (Back where it was, the idle's sway and weight shift aside: rig/breath.ts, a few centimetres at most.)
    expect(dist3(after.handL, free.handL)).toBeLessThan(0.035);
    // Nothing jumped on the way there or back.
    expect(thief.step).toBeLessThan(0.03);
  });
});

describe("a guard's bearing (watchman), carrying a torch (TORCH_BEARER)", () => {
  const GUN = "taser";

  test("calm: the sidearm is at the belt, not in the hand; the off hand carries the torch at the hip while its light is on", () => {
    const guard = new Body(TORCH_BEARER);
    const p = guard.run(1.5, { inHand: GUN, lit: true });
    whole(p);
    expect(p.weapon.id).toBeNull();
    const torch = TORCH_BEARER.torch!;
    expect(dist3(guard.local(p.handL), torch.carry)).toBeLessThan(0.02);
    // The gun hand hangs free, low at the side.
    expect(guard.local(p.handR).z).toBeLessThan(1.0);
    // Its light off: both hands hang.
    const dark = new Body(TORCH_BEARER);
    const q = dark.run(1.5, { inHand: GUN, lit: false });
    expect(dark.local(q.handL).z).toBeLessThan(1.0);
    // Something no holster takes (a rifle) stays in the hands.
    const armed = new Body(TORCH_BEARER);
    expect(armed.run(1, { inHand: "carbine", lit: true }).weapon.id).toBe("carbine");
  });

  test("suspicious: the torch is held out ahead at the height of the eyes, the gun hand goes to the grip in its holster, the head looks from side to side", () => {
    const guard = new Body(TORCH_BEARER);
    guard.run(1, { inHand: GUN, lit: true });
    let left = 0;
    let right = 0;
    const p = guard.run(4, { inHand: GUN, lit: true, alert: 1 }, [0, 0], 0, (q) => {
      left = Math.min(left, q.headYaw);
      right = Math.max(right, q.headYaw);
    });
    whole(p);
    expect(p.weapon.id).toBeNull();
    const torch = TORCH_BEARER.torch!;
    expect(dist3(guard.local(p.handL), torch.raised)).toBeLessThan(0.02);
    expect(p.handL.z).toBeGreaterThan(p.shoulderL.z);
    // Out ahead, a forearm's length past where he carries it calm, and in front of his face: an arm that reads from above.
    expect(torch.raised.x).toBeGreaterThan(torch.carry.x + 0.2);
    expect(Math.abs(torch.raised.y)).toBeLessThan(0.1);
    expect(dist3(p.shoulderL, p.handL)).toBeLessThan(ARM - 0.05);
    const h = BEARINGS.watchman.holster!;
    const grip = inFrame(p.pelvis, p.hipYaw, h.at.x, h.at.y, h.at.z);
    expect(dist3(p.handR, grip)).toBeLessThan(0.06);
    expect(right - left).toBeGreaterThan(0.6);
    // Raised smoothly: no joint jumped.
    expect(guard.step).toBeLessThan(0.05);
  });

  test("alarmed: the hand goes to the holster, the gun comes up from it into its hold, the torch hand under it; calm again, it goes back", () => {
    const guard = new Body(TORCH_BEARER);
    guard.run(1, { inHand: GUN, lit: true });
    const h = BEARINGS.watchman.holster!;
    const shown: (string | null)[] = [];
    let first: RigPose | null = null;
    guard.run(1.2, { inHand: GUN, lit: true, alert: 2 }, [0, 0], 0, (p) => {
      if (p.weapon.id !== shown.at(-1)) shown.push(p.weapon.id);
      if (p.weapon.id && !first) first = p;
    });
    expect(shown).toEqual([null, GUN]);
    // The frame it is taken, the gun is at the holster, muzzle down; the hand that takes it is there.
    const taken = first! as RigPose;
    const grip = inFrame(taken.pelvis, taken.hipYaw, h.at.x, h.at.y, h.at.z);
    expect(dist3(taken.weapon.origin, grip)).toBeLessThan(0.12);
    expect(taken.weapon.pitch).toBeLessThan(-0.8);
    expect(dist3(taken.handR, grip)).toBeLessThan(0.12);
    // Then it is out: level, in its hold along the aim, the gun hand on it and the torch hand under it.
    const out = guard.pose;
    whole(out);
    expect(Math.abs(out.weapon.pitch)).toBeLessThan(0.05);
    expect(guard.local(out.weapon.origin).x).toBeGreaterThan(0.4);
    expect(dist3(out.handR, out.weapon.origin)).toBeLessThan(0.02);
    expect(dist3(out.handL, out.weapon.origin)).toBeLessThan(0.12);
    expect(out.handL.z).toBeLessThan(out.weapon.origin.z);
    // Calm again: it stays out a moment, then goes back to the belt, and the torch to the hip.
    guard.run(h.keep - 0.2, { inHand: GUN, lit: true });
    expect(guard.pose.weapon.id).toBe(GUN);
    const back = guard.run(1.5, { inHand: GUN, lit: true });
    expect(back.weapon.id).toBeNull();
    expect(dist3(guard.local(back.handL), TORCH_BEARER.torch!.carry)).toBeLessThan(0.02);
    // Nothing jumped: the hands at most as fast as a quick draw (a hand's width a frame).
    expect(guard.step).toBeLessThan(0.075);
    expect(guard.arm).toBeLessThan(ARM - 0.02);
  });

  test("at a work: the sidearm goes back first; then the tool's hand is at the spot, the torch held out at the side and turned onto it; the gun comes out again only when the hand is back", () => {
    const h = BEARINGS.watchman.holster!;
    const torch = TORCH_BEARER.torch!;
    const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    // Wrists at the height they are bound at: ahead, round to the right, close by on the left.
    for (const [d, a] of [[0.7, 0], [0.9, 0.8], [0.55, -1.5]] as const) {
      const guard = new Body(TORCH_BEARER);
      const alarmed = guard.run(1.2, { inHand: GUN, lit: true, alert: 2 });
      expect(alarmed.weapon.id).toBe(GUN);
      expect(alarmed.offYaw).toBeUndefined();
      const at = { x: 5 + Math.cos(a) * d, y: 5 + Math.sin(a) * d, z: 0.61 };
      const shown: (string | null)[] = [GUN];
      const p = guard.run(1.5, { inHand: GUN, lit: true, alert: 2, work: { style: "cuff", ...at, u: 0.3, tool: "cuffs" } }, [0, 0], 0, (q) => {
        if (q.weapon.id !== shown.at(-1)) shown.push(q.weapon.id);
      });
      // The gun away, empty hands, then the tool.
      expect({ d, a, shown }).toEqual({ d, a, shown: [GUN, null, "cuffs"] });
      whole(p);
      expect(dist3(p.handR, at)).toBeLessThan(0.06);
      // The torch: out on the off side of the body as it faces the work, the elbow out beyond the shoulder, clear of
      // the work — a forearm's length and more from it.
      const here = v3(guard.x, guard.y, 0);
      const hand = toFrame(here, p.aim, p.handL);
      expect({ d, a, out: hand.y < -0.3 && toFrame(here, p.aim, p.elbowL).y < toFrame(here, p.aim, p.shoulderL).y - 0.1 }).toEqual({ d, a, out: true });
      expect(dist3(p.handL, at)).toBeGreaterThan(BODY.forearm);
      // Held there, not stretched for: both arms short of straight.
      expect({ d, a, arms: dist3(p.shoulderL, p.handL) < ARM - 0.03 && dist3(p.shoulderR, p.handR) < ARM - 0.004 }).toEqual({ d, a, arms: true });
      // Turned onto the work: from the hand it points at the spot — the middle of its beam —, in off the facing.
      const to = Math.atan2(at.y - p.handL.y, at.x - p.handL.x);
      expect(Math.abs(turn(p.offYaw! - to))).toBeLessThan(0.02);
      expect(turn(p.offYaw! - p.aim)).toBeGreaterThan(0.3);
      // The work over (he is still alarmed): the gun comes out again — from its holster, the hand there to take it —,
      // the torch back under it, pointing where he does.
      let first: RigPose | null = null;
      const back = guard.run(1.6, { inHand: GUN, lit: true, alert: 2 }, [0, 0], 0, (q) => {
        if (q.weapon.id === GUN && !first) first = q;
      });
      const taken = first! as RigPose;
      const grip = inFrame(taken.pelvis, taken.hipYaw, h.at.x, h.at.y, h.at.z);
      expect({ d, a, taken: dist3(taken.handR, grip) < 0.12 && dist3(taken.weapon.origin, grip) < 0.12 }).toEqual({ d, a, taken: true });
      expect(back.weapon.id).toBe(GUN);
      expect(back.offYaw).toBeUndefined();
      expect(dist3(back.handL, back.weapon.origin)).toBeLessThan(0.12);
      // Calm, and its light on: at the hip again.
      const calm = guard.run(h.keep + 1.5, { inHand: GUN, lit: true });
      expect(dist3(guard.local(calm.handL), torch.carry)).toBeLessThan(0.02);
      // Nothing jumped on the way down, at the work or back up (a turn to it and a knee down in a third of a second
      // are quick — its fastest joint goes a hand's width a frame; a pop is an arm's reach in one).
      expect({ d, a, smooth: guard.step < 0.12 }).toEqual({ d, a, smooth: true });
    }
    // A torch that is off is no torch in the hand: both hands go to the work.
    const dark = new Body(TORCH_BEARER);
    dark.run(0.6, { inHand: GUN, lit: false });
    const at = { x: 5.7, y: 5, z: 0.61 };
    const q = dark.run(1.5, { inHand: GUN, lit: false, work: { style: "cuff", ...at, u: 0.3, tool: "cuffs" } });
    expect(dist3(q.handL, at)).toBeLessThan(0.2);
    expect(q.offYaw).toBeUndefined();
  });

  test("a sidearm that is not in hand is at the belt: taken in hand again it comes from there, and calm it stays there", () => {
    const h = BEARINGS.watchman.holster!;
    const guard = new Body(TORCH_BEARER);
    expect(guard.run(1.2, { inHand: GUN, lit: true, alert: 2 }).weapon.id).toBe(GUN);
    // His keys in hand while the alarm passes; then the gun again, calm: it never shows in his fist.
    guard.run(h.keep + 1, { inHand: "keys", lit: true });
    const shown: (string | null)[] = [];
    guard.run(1, { inHand: GUN, lit: true }, [0, 0], 0, (p) => {
      if (p.weapon.id !== shown.at(-1)) shown.push(p.weapon.id);
    });
    expect(shown).toEqual([null]);
    // Alarmed with the keys in hand, then the gun: drawn from the holster — the hand there to take it —, not out of the air.
    guard.run(0.8, { inHand: "keys", lit: true, alert: 2 });
    let first: RigPose | null = null;
    guard.run(1, { inHand: GUN, lit: true, alert: 2 }, [0, 0], 0, (p) => {
      if (p.weapon.id === GUN && !first) first = p;
    });
    const taken = first! as RigPose;
    const grip = inFrame(taken.pelvis, taken.hipYaw, h.at.x, h.at.y, h.at.z);
    expect(dist3(taken.handR, grip)).toBeLessThan(0.12);
    expect(dist3(taken.weapon.origin, grip)).toBeLessThan(0.12);
    expect(guard.pose.weapon.id).toBe(GUN);
  });

  test("the draw itself: a reach for the grip, then the raise; a round fired brings it out without an alarm", () => {
    const h = BEARINGS.watchman.holster!;
    const st = bearingState();
    expect(inFist(h, 0)).toBe(false);
    expect([toGrip(h, 0), toGrip(h, h.reach), raised(h, h.reach), raised(h, 1)]).toEqual([0, 1, 0, 1]);
    // Wanted: out in the holster's time; not wanted: it stays out for `keep`, then goes back.
    let t = 0;
    for (; t < h.time + 0.01; t += DT) stepDraw(st, h, true, false, t, DT);
    expect(st.drawn).toBe(1);
    for (let i = 0; i < Math.round((h.keep - 0.1) / DT); i++, t += DT) stepDraw(st, h, false, false, t, DT);
    expect(st.drawn).toBe(1);
    for (let i = 0; i < Math.round((h.time + 0.2) / DT); i++, t += DT) stepDraw(st, h, false, false, t, DT);
    expect(st.drawn).toBe(0);
    // Its hand wanted for something else: back at once, and quicker than it was drawn.
    for (let i = 0; i < 40; i++, t += DT) stepDraw(st, h, true, false, t, DT);
    let frames = 0;
    for (; st.drawn > 0 && frames < 100; frames++, t += DT) stepDraw(st, h, true, true, t, DT);
    expect(frames).toBeLessThan(Math.round(h.time / DT));
    // Through the rig: a shot fired while calm shows the gun.
    const guard = new Body(TORCH_BEARER);
    guard.run(1, { inHand: "taser", lit: true });
    guard.rig.onShot(guard.t, "taser");
    expect(guard.run(0.6, { inHand: "taser", lit: true }).weapon.id).toBe("taser");
  });
});
