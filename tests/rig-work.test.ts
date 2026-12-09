/**
 * The body at work on a spot in the world (client/rig/work.ts, rig-manner.ts)
 * and bound (rig/bound.ts; Heist: the thief and the guard as characters):
 * each work in the rig's table brings both hands to its spot — within reach
 * wherever the sim lets it be started from —, on a knee, facing it, the tool
 * shown in the firing hand; it eases in, and out again when it ends or is
 * broken off, with no joint jumping between two frames. A cued reach takes a
 * bag up and puts it down. Bound, a body is on both knees, its wrists behind
 * its back.
 */
import { describe, expect, test } from "bun:test";
import { ITEM_LOOKS } from "../src/client/looks";
import { BEARINGS, type Bearing } from "../src/client/rig/bearing";
import { BODY, clonePose, type RigInput, type RigPose } from "../src/client/rig/body";
import { BOUND_POSE, boundLayer, easeBound, wristsOf } from "../src/client/rig/bound";
import { SoldierRig } from "../src/client/rig/rig";
import { toBody } from "../src/client/rig/space";
import { dist3, toFrame, v3, type V3 } from "../src/client/rig/vec";
import { CUE_BLEND, cueAt, cueState, CUES, stepCue, stepWork, workHands, workReach, WORKS, workState, type CueStyleId, type RigWork } from "../src/client/rig/work";
import { DOOR_REACH } from "../src/sim/doors/door";
import { CUFFS, SAFE as SAFE_DEF } from "../src/sim/content/heist";
import { LOOT_REACH } from "../src/sim/heist/loot";
import { SAFE_REACH } from "../src/sim/heist/safe";
import type { WorkStyleId } from "../src/client/looks";
import { shipped } from "./test-defs";

const DT = 1 / 60;
const ARM = BODY.upperArm + BODY.forearm;
const JOINTS = ["pelvis", "chest", "head", "kneeL", "kneeR", "ankleL", "ankleR", "shoulderL", "shoulderR", "elbowL", "elbowR", "handL", "handR"] as const;
const UPPER = ["pelvis", "chest", "head", "shoulderL", "shoulderR", "handL", "handR"] as const;
/**
 * The sharpest change of pace between two frames (m) that still counts as eased: what the rig's own kneel makes going
 * down and up (its knees: 63 mm) — a pop, a joint set somewhere else in one frame, is a hand's width and more.
 */
const JOLT = 0.065;
/** And for an elbow, which swings about the line from shoulder to hand as the arm folds and unfolds. */
const WHIP = 0.13;

/**
 * A body standing at (5, 5) facing `aim`, driven frame by frame. `jolt`: the sharpest change of pace any joint made
 * between two frames (m) — a pop shows there as its whole length, an eased move, however quick, as very little —;
 * `whip`: the same for the elbows alone (an arm folding to the shoulder swings its elbow fast).
 */
class Body {
  readonly rig: SoldierRig;
  readonly x = 5;
  readonly y = 5;
  t = 0;
  crouch = 0;
  pose!: RigPose;
  jolt = 0;
  whip = 0;
  /** The sharpest change of pace above the legs (the boots re-plant as a knee goes down or comes up: their own, sharper, rule). */
  upper = 0;
  /** The farthest any joint went in one frame (m): a pop is an arm's reach in one. */
  step = 0;
  private readonly pace = new Map<string, V3>();
  constructor(
    readonly bearing: Bearing | undefined,
    readonly aim = 0,
  ) {
    this.rig = new SoldierRig(5, this.x, this.y, aim);
  }
  run(seconds: number, extra: (t: number) => Partial<RigInput> = () => ({}), crouch = 0, each?: (p: RigPose, t: number) => void): RigPose {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      this.t += DT;
      this.crouch += Math.max(-DT / 0.18, Math.min(DT / 0.18, crouch - this.crouch));
      const inp: RigInput = { x: this.x, y: this.y, aim: this.aim, aimX: this.x + Math.cos(this.aim) * 6, aimY: this.y + Math.sin(this.aim) * 6, inHand: null, grenadeHold: 0, time: this.t, dt: DT, crouch: this.crouch, bearing: this.bearing, ...extra(this.t) };
      const p = clonePose(this.rig.update(inp));
      if (this.pose) {
        for (const k of JOINTS) {
          const d = v3(p[k].x - this.pose[k].x, p[k].y - this.pose[k].y, p[k].z - this.pose[k].z);
          const was = this.pace.get(k);
          this.step = Math.max(this.step, Math.hypot(d.x, d.y, d.z));
          if (was && k.startsWith("elbow")) this.whip = Math.max(this.whip, dist3(d, was));
          else if (was) this.jolt = Math.max(this.jolt, dist3(d, was));
          if (was && (UPPER as readonly string[]).includes(k)) this.upper = Math.max(this.upper, dist3(d, was));
          this.pace.set(k, d);
        }
      }
      this.pose = p;
      each?.(p, this.t);
    }
    return this.pose;
  }
  local(p: V3): V3 {
    return toFrame(v3(this.x, this.y, 0), this.aim, p);
  }
}

function whole(p: RigPose): void {
  for (const [a, b, len] of [
    ["shoulderL", "elbowL", BODY.upperArm],
    ["elbowL", "handL", BODY.forearm],
    ["shoulderR", "elbowR", BODY.upperArm],
    ["elbowR", "handR", BODY.forearm],
    ["hipL", "kneeL", BODY.thigh],
    ["kneeL", "ankleL", BODY.shin],
    ["hipR", "kneeR", BODY.thigh],
    ["kneeR", "ankleR", BODY.shin],
  ] as const) {
    expect(dist3(p[a], p[b])).toBeCloseTo(len, 5);
  }
}

/** A spot `d` m (the world's) from the body at angle `a` off its facing, `z` m up — in body space. */
const spot = (d: number, a: number, z: number): { x: number; y: number; z: number } => ({ x: 5 + Math.cos(a) * toBody(d), y: 5 + Math.sin(a) * toBody(d), z });

/** The tip of what the firing hand holds: `len` m ahead of its origin along its yaw. */
const tip = (p: RigPose, len: number): V3 => v3(p.weapon.origin.x + Math.cos(p.weapon.yaw) * len, p.weapon.origin.y + Math.sin(p.weapon.yaw) * len, p.weapon.origin.z);

describe("the rig's works (client/rig/work.ts WORKS)", () => {
  test("every work an item's channel names is in the table, and the heist's tools name theirs", () => {
    for (const look of shipped(ITEM_LOOKS.all)) {
      const style = look.channel?.work;
      if (style !== undefined) expect({ item: look.id, known: WORKS[style] !== undefined }).toEqual({ item: look.id, known: true });
    }
    expect([ITEM_LOOKS.get("lockpick").channel?.work, ITEM_LOOKS.get("cuffs").channel?.work]).toEqual(["pick", "cuff"]);
    for (const def of Object.values(WORKS)) {
      expect(def.kneel > 0 && def.kneel <= 1 && def.easeIn > 0.1 && def.easeOut > 0.1).toBe(true);
      // Its jolts are small and end at rest: the hand is back on its spot when the channel ends.
      expect(def.jolts.at(-1)![1]).toBe(0);
      for (const [, v] of def.jolts) expect(Math.abs(v)).toBeLessThan(0.05);
    }
  });

  /**
   * Where each work can be: the nearest and the farthest spot the sim lets it be started from (the world's metres
   * from the body to the spot) and the heights it is at (body space).
   */
  const SPOTS: Readonly<Record<WorkStyleId, { near: number; far: number; heights: readonly number[]; tool: string; reach: number }>> = {
    // A safe's dial: its face is 0.51 m in front of the safe's middle, the thief at most SAFE_REACH from that middle
    // and no nearer than his own and the safe's radius; a door's lock: under a handle on a face half a tile from
    // the door's middle, the thief within DOOR_REACH of it — a little to one side.
    pick: { near: SAFE_DEF.radius + 0.3 - 0.51, far: Math.hypot(DOOR_REACH - 0.6, 0.35), heights: [0.71, 0.94], tool: "lockpick", reach: 0.1 },
    // Wrists: behind the back of someone at most the cuffs' reach away, and no nearer than two bodies touch.
    cuff: { near: 0.4, far: CUFFS.fire!.kind === "restrain" ? CUFFS.fire.reach : 0, heights: [0.61, 1.0], tool: "cuffs", reach: 0.02 },
  };

  test("its limits are the sim's: a safe's and a door's reach, the cuffs'", () => {
    expect([SAFE_REACH, DOOR_REACH, SPOTS.cuff.far]).toEqual([1.3, 1.7, 1.3]);
    expect(SPOTS.pick.far).toBeGreaterThan(SAFE_REACH - 0.51);
  });

  for (const style of Object.keys(WORKS) as WorkStyleId[]) {
    test(`${style}: both hands on the spot wherever it can be worked from, on a knee and facing it, the tool in the firing hand`, () => {
      const s = SPOTS[style];
      for (const d of [s.near, (s.near + s.far) / 2, s.far])
        for (const a of [0, 1.2, -2.6])
          for (const z of s.heights) {
            const at = spot(d, a, z);
            const body = new Body(BEARINGS.prowler);
            body.run(0.5);
            const stand = body.pose.pelvis.z;
            // Half way through its channel (no jolt under way), well after it eased in.
            const p = body.run(1.2, () => ({ work: { style, ...at, u: 0.3, tool: s.tool } }));
            whole(p);
            const label = { style, d: Math.round(d * 100) / 100, a, z };
            // The tool is shown, its tip on the spot (to the hand's own fidget); the off hand beside it. Reached, not
            // stretched for: both arms short of straight — but at the very limit of the cuffs' reach, where the arm is
            // out straight and the cuffs a hand's width short of the wrists (a guard closes in to cuff).
            const limit = style === "cuff" && d === s.far;
            expect({ ...label, shown: p.weapon.id }).toEqual({ ...label, shown: s.tool });
            expect({ ...label, tip: dist3(tip(p, s.reach), at) < (limit ? 0.15 : 0.03) }).toEqual({ ...label, tip: true });
            const o = WORKS[style].off;
            expect({ ...label, off: Math.abs(dist3(p.handL, at) - Math.hypot(o.x, o.y, o.z)) < (limit ? 0.2 : 0.03) }).toEqual({ ...label, off: true });
            if (!limit) expect({ ...label, arms: dist3(p.shoulderR, p.handR) < ARM - 0.004 && dist3(p.shoulderL, p.handL) < ARM - 0.004 }).toEqual({ ...label, arms: true });
            // On a knee, the body turned to the spot.
            expect({ ...label, down: p.pelvis.z < stand - 0.3 }).toEqual({ ...label, down: true });
            const facing = Math.atan2(at.y - 5, at.x - 5);
            expect({ ...label, faces: Math.abs(Math.atan2(Math.sin(p.aim - facing), Math.cos(p.aim - facing))) < 0.02 }).toEqual({ ...label, faces: true });
            // The spine kept its length as it leaned in.
            expect(dist3(p.pelvis, p.chest)).toBeLessThan(BODY.chestRise + 0.02);
          }
    });

    test(`${style}: it eases in, eases out when it is broken off, and nothing jumps`, () => {
      const s = SPOTS[style];
      const at = spot((s.near + s.far) / 2, 0.9, s.heights[0]!);
      const body = new Body(BEARINGS.prowler);
      const before = body.run(0.6);
      // Half a second into it the channel is broken off: back up, hands down, from wherever they had got to.
      let lowest = 9;
      body.run(0.5, (t) => ({ work: { style, ...at, u: (t - 0.6) / 4, tool: s.tool } }), 0, (p) => (lowest = Math.min(lowest, p.pelvis.z)));
      expect(lowest).toBeLessThan(before.pelvis.z - 0.3);
      const after = body.run(1.5);
      // (The boots shuffle home where they like within a hand's width: the body above them is back as it stood.)
      for (const k of UPPER) expect({ k, back: dist3(after[k], before[k]) < 0.03 }).toEqual({ k, back: true });
      expect(after.weapon.id).toBeNull();
      // Run to its end, it comes out the same way.
      body.run(2.5, (t) => ({ work: { style, ...at, u: Math.min(1, (t - 2.6) / 2.5), tool: s.tool } }));
      const done = body.run(1.5);
      for (const k of UPPER) expect({ k, back: dist3(done[k], before[k]) < 0.03 }).toEqual({ k, back: true });
      // A knee goes down in a third of a second: quick — but eased all the way: no joint changed its pace sharply.
      expect(body.jolt).toBeLessThan(JOLT);
      expect(body.whip).toBeLessThan(WHIP);
    });
  }

  test("a tool that stays on its work (cuffs, locked on) is gone from the hand when the channel has run out; broken off, it comes away with the hand", () => {
    expect([WORKS.cuff.leaves, WORKS.pick.leaves]).toEqual([true, undefined]);
    const at = spot(0.7, 0, 0.61);
    const shownAfter = (style: WorkStyleId, tool: string, until: number): (string | null)[] => {
      const body = new Body(BEARINGS.prowler);
      body.run(0.4);
      const t0 = body.t;
      body.run(1, (t) => ({ work: { style, ...at, u: Math.min(until, t - t0), tool } }));
      expect(body.pose.weapon.id).toBe(tool);
      const shown: (string | null)[] = [];
      body.run(0.15, () => ({}), 0, (p) => {
        if (p.weapon.id !== shown.at(-1)) shown.push(p.weapon.id);
      });
      return shown;
    };
    // Locked on: the hand is empty from the frame the channel ends. Broken off half way: still in the hand as it
    // comes away. A pick is the thief's own either way.
    expect(shownAfter("cuff", "cuffs", 1)).toEqual([null]);
    expect(shownAfter("cuff", "cuffs", 0.5)).toEqual(["cuffs"]);
    expect(shownAfter("pick", "lockpick", 1)).toEqual(["lockpick"]);
  });

  test("the reach for a far spot: the hips go forward first, then the back bends in; none of either within its near range", () => {
    const st = workState();
    const out = { shift: 0, lean: 0 };
    stepWork(st, { style: "pick", x: 5.6, y: 5, z: 0.9, u: 0, tool: null }, DT);
    expect(workReach(st, 5, 5, out)).toEqual({ shift: 0, lean: 0 });
    stepWork(st, { style: "pick", x: 5 + WORKS.pick.near + 0.1, y: 5, z: 0.9, u: 0, tool: null }, DT);
    workReach(st, 5, 5, out);
    expect(out.shift).toBeCloseTo(0.1, 6);
    expect(out.lean).toBe(0);
    stepWork(st, { style: "pick", x: 7, y: 5, z: 0.9, u: 0, tool: null }, DT);
    expect(workReach(st, 5, 5, out)).toEqual({ shift: WORKS.pick.shift, lean: WORKS.pick.lean });
  });

  test("the hands at the spot: the tool's hand short of it by the tool's length, the off hand beside it, both moving a little", () => {
    const st = workState();
    const work: RigWork = { style: "pick", x: 5.6, y: 5, z: 0.9, u: 0.4, tool: "lockpick" };
    for (let i = 0; i < 40; i++) stepWork(st, work, DT);
    expect(st.w).toBe(1);
    const r = { x: 0, y: 0, z: 0 };
    const l = { x: 0, y: 0, z: 0 };
    let moved = 0;
    const first = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 120; i++) {
      workHands(st, 5, 5, i * DT, 0.3, r, l);
      if (i === 0) Object.assign(first, r);
      moved = Math.max(moved, dist3(r, first));
      expect(Math.abs(5.6 - WORKS.pick.short - r.x)).toBeLessThan(0.012);
      expect(dist3(l, work)).toBeLessThan(0.13);
    }
    expect(moved).toBeGreaterThan(0.004);
    expect(moved).toBeLessThan(0.03);
    // Its weight runs out over the style's time once the work is gone, from wherever it stood.
    let frames = 0;
    while (stepWork(st, null, DT) > 0 && frames < 200) frames++;
    expect(frames * DT).toBeCloseTo(WORKS.pick.easeOut, 1);
  });
});

describe("a cued reach (client/rig/work.ts CUES)", () => {
  test("each cue's keys start and end at nothing, and reach their spot in between", () => {
    const now = { reach: 0, kneel: 0, twist: 0 };
    for (const style of Object.keys(CUES) as CueStyleId[]) {
      const def = CUES[style];
      const cue = { style, at: 10, x: 5.4, y: 5.1, z: 0.3 };
      expect(cueAt(cue, 10, now)).toEqual({ reach: 0, kneel: 0, twist: 0 });
      expect(cueAt(cue, 10 + def.time, now)).toEqual({ reach: 0, kneel: 0, twist: 0 });
      expect(cueAt(cue, 9, now)).toEqual({ reach: 0, kneel: 0, twist: 0 });
      let reach = 0;
      let kneel = 0;
      for (let t = 0; t < def.time; t += DT) {
        cueAt(cue, 10 + t, now);
        reach = Math.max(reach, now.reach);
        kneel = Math.max(kneel, now.kneel);
      }
      expect(reach).toBe(1);
      if (style === "stick") expect(kneel).toBeGreaterThan(0);
      else expect(kneel).toBeGreaterThan(0.5);
      // Just before its end it is nearly back at nothing: no step as it stops.
      cueAt(cue, 10 + def.time - DT, now);
      expect(now.reach + now.kneel + now.twist).toBeLessThan(0.05);
    }
    expect(cueAt(null, 3, now)).toEqual({ reach: 0, kneel: 0, twist: 0 });
  });

  test("a bag is taken up: both hands go down to it — anywhere within its reach in front —, the knees dip, the off hand ends on its strap", () => {
    // Its handles, a hand's reach above the floor; as far off as it can be taken from, and nearer.
    for (const d of [0.45, 0.8, LOOT_REACH])
      for (const a of [0, 0.7, -0.7]) {
        const at = spot(d, a, 0.3);
        const body = new Body(BEARINGS.prowler);
        body.run(0.5);
        const stand = body.pose.pelvis.z;
        const cue = { style: "lift" as const, at: body.t, ...at };
        let nearest = 9;
        let lowest = 9;
        body.run(CUES.lift.time, () => ({ cue, burden: 1 }), 0, (p) => {
          nearest = Math.min(nearest, Math.max(dist3(p.handL, at), dist3(p.handR, at)));
          lowest = Math.min(lowest, p.pelvis.z);
          whole(p);
        });
        // Both hands at the bag (either side of its handles) when it lies within the arms' reach of a body bent down
        // to it; one farther off they reach for, as far as they go.
        if (d <= 0.5) expect({ d, a, nearest: nearest < 0.16 }).toEqual({ d, a, nearest: true });
        expect(lowest).toBeLessThan(stand - 0.15);
        const p = body.run(0.8, () => ({ burden: 1 }));
        expect(p.pelvis.z).toBeCloseTo(stand, 1);
        expect(dist3(p.handL, p.shoulderL)).toBeLessThan(0.25);
        expect({ d, a, smooth: body.jolt < JOLT && body.whip < WHIP }).toEqual({ d, a, smooth: true });
      }
  });

  test("and put down: off the shoulder, down to the floor ahead, and up again with empty hands", () => {
    const body = new Body(BEARINGS.prowler);
    body.run(0.5);
    const free = clonePose(body.pose);
    body.run(1, () => ({ burden: 1 }));
    const at = spot(0.45, 0, 0.3);
    const cue = { style: "put" as const, at: body.t, ...at };
    let nearest = 9;
    body.run(CUES.put.time, () => ({ cue }), 0, (p) => (nearest = Math.min(nearest, Math.max(dist3(p.handL, at), dist3(p.handR, at)))));
    expect(nearest).toBeLessThan(0.16);
    const p = body.run(1);
    // (Back where they were, the idle's sway and weight shift aside: rig/breath.ts, a few centimetres at most.)
    expect(dist3(p.handL, free.handL)).toBeLessThan(0.035);
    expect(dist3(p.pelvis, free.pelvis)).toBeLessThan(0.035);
    expect(body.jolt).toBeLessThan(JOLT);
    expect(body.whip).toBeLessThan(WHIP);
  });
});

describe("one cue taking over from another (client/rig/work.ts stepCue)", () => {
  test("the first goes on under the second, fading: what shows neither jumps nor stops dead; a lone cue is its own keys", () => {
    const st = cueState();
    const lift = { style: "lift" as const, at: 10, x: 5.4, y: 5.1, z: 0.3 };
    const now = { reach: 0, kneel: 0, twist: 0 };
    const at = (frame: number): number => 10 + frame * DT;
    // Alone, it is the keys themselves, and its spot.
    for (let f = 0; f < 12; f++) {
      stepCue(st, lift, at(f));
      cueAt(lift, at(f), now);
      expect([st.reach, st.kneel, st.twist, st.x, st.y, st.z]).toEqual([now.reach, now.kneel, now.twist, 5.4, 5.1, 0.3]);
    }
    // Taken over at 0.2 s by a put down somewhere else: that frame what shows is still the lift's own, moved on — it
    // neither jumps to the put's start nor stops —, and its spot has not moved.
    const put = { style: "put" as const, at: at(12), x: 5.5, y: 4.8, z: 0.3 };
    stepCue(st, put, at(12));
    cueAt(lift, at(12), now);
    expect(st.reach).toBeCloseTo(now.reach, 9);
    expect(st.kneel).toBeCloseTo(now.kneel, 9);
    expect(now.reach).toBeGreaterThan(0.8);
    expect([st.x, st.y]).toEqual([5.4, 5.1]);
    // While it fades the values stay between nothing and all of it and move a little a frame, the spot goes over to
    // the put's; then they are the put's own.
    let last = st.reach;
    const done = 12 + Math.ceil(CUE_BLEND / DT) + 1;
    for (let f = 13; f <= done; f++) {
      stepCue(st, put, at(f));
      expect(Math.abs(st.reach - last)).toBeLessThan(0.12);
      expect(st.reach >= 0 && st.reach <= 1 && st.kneel >= 0 && st.kneel <= 1).toBe(true);
      last = st.reach;
    }
    cueAt(put, at(done), now);
    expect([st.reach, st.kneel, st.twist, st.x, st.y]).toEqual([now.reach, now.kneel, now.twist, 5.5, 4.8]);
    // Taken away while it shows: what is left of it fades to nothing, its spot kept meanwhile.
    expect(st.reach).toBeGreaterThan(0.5);
    stepCue(st, null, at(done + 1));
    expect(st.reach).toBeGreaterThan(0.5);
    for (let f = done + 2; f <= done + 2 + Math.ceil(CUE_BLEND / DT); f++) stepCue(st, null, at(f));
    expect([st.reach, st.kneel, st.twist]).toEqual([0, 0, 0]);
    expect([st.x, st.y]).toEqual([5.5, 4.8]);
    // And one that begins when the last has run out is alone again.
    const again = { style: "lift" as const, at: at(200), x: 5.2, y: 5.2, z: 0.3 };
    stepCue(st, again, at(203));
    cueAt(again, at(203), now);
    expect([st.reach, st.x]).toEqual([now.reach, 5.2]);
  });

  test("a bag taken up and put down again at once, or dropped and caught up again: the body goes from one into the other with no jump", () => {
    for (const [first, second, after] of [["lift", "put", 0.1], ["lift", "put", 0.3], ["lift", "put", 0.6], ["put", "lift", 0.2], ["put", "lift", 0.55]] as const) {
      const body = new Body(BEARINGS.prowler);
      body.run(1.2, () => ({ burden: first === "put" ? 1 : 0 }));
      body.jolt = body.whip = body.upper = body.step = 0;
      const a = { style: first, at: body.t, ...spot(0.45, 0.3, 0.3) };
      body.run(after, () => ({ cue: a, burden: first === "lift" ? 1 : 0 }));
      // (Somewhere else: the bag is put down ahead of where he stands now, not where it lay.)
      const b = { style: second, at: body.t, ...spot(0.5, -0.4, 0.3) };
      body.run(CUES[second].time + 0.8, () => ({ cue: b, burden: second === "lift" ? 1 : 0 }), 0, whole);
      const label = { first, second, after };
      // No joint an arm's reach in a frame; above the legs no sharp change of pace; the knees their own (a boot
      // re-planted as the knee comes up again).
      expect({ ...label, pop: body.step > 0.2 }).toEqual({ ...label, pop: false });
      expect({ ...label, smooth: body.upper < JOLT && body.whip < WHIP && body.jolt < 0.11 }).toEqual({ ...label, smooth: true });
    }
    // Its cue taken away under it (its game restarted): up again, eased.
    const body = new Body(BEARINGS.prowler);
    body.run(0.6);
    const cue = { style: "lift" as const, at: body.t, ...spot(0.45, 0, 0.3) };
    const down = body.run(0.3, () => ({ cue })).pelvis.z;
    const up = body.run(1, () => ({ cue: null })).pelvis.z;
    expect(up).toBeGreaterThan(down + 0.2);
    expect(body.upper).toBeLessThan(JOLT);
    expect(body.step).toBeLessThan(0.2);
  });
});

describe("bound (client/rig/bound.ts)", () => {
  /** A thief tased (down on a knee, convulsing), then cuffed over two seconds, then left kneeling. */
  function caught(): { body: Body; stunned: RigPose; bound: RigPose } {
    const body = new Body(BEARINGS.prowler);
    body.run(0.4);
    const stunned = body.run(1, () => ({ shock: 1 }), 1);
    const t0 = body.t;
    body.run(2, (t) => ({ shock: 1, bound: (t - t0) / 2 }), 1);
    const t1 = body.t;
    const bound = body.run(2, (t) => ({ shock: Math.max(0, 1 - (t - t1) * 3), bound: 1 }), 1);
    return { body, stunned, bound };
  }

  test("on both knees, sat back on the heels, the back bowed and the head hung, the wrists together behind the back", () => {
    const { body, stunned, bound: p } = caught();
    whole(p);
    // Both knees on the ground ahead, both boots behind.
    for (const knee of [p.kneeL, p.kneeR]) {
      expect(knee.z).toBeLessThan(0.1);
      expect(knee.z).toBeGreaterThan(0);
      expect(body.local(knee).x).toBeGreaterThan(0);
    }
    expect(body.local(p.ankleL).x).toBeLessThan(-0.25);
    expect(body.local(p.ankleR).x).toBeLessThan(-0.25);
    expect(p.pelvis.z).toBeCloseTo(BOUND_POSE.height, 2);
    // Bowed: the head forward of the chest and far below where a kneeling head is.
    expect(body.local(p.head).x).toBeGreaterThan(body.local(p.chest).x + 0.15);
    expect(p.head.z).toBeLessThan(stunned.head.z - 0.1);
    expect(p.chestForward.z).toBeLessThan(-0.3);
    // The wrists: behind the pelvis, close together, within the arms' reach (the elbows bent, out to the sides).
    const l = body.local(p.handL);
    const r = body.local(p.handR);
    expect(l.x).toBeLessThan(body.local(p.pelvis).x - 0.1);
    expect(r.x).toBeLessThan(body.local(p.pelvis).x - 0.1);
    expect(dist3(p.handL, p.handR)).toBeLessThan(0.15);
    expect(dist3(p.shoulderL, p.handL)).toBeLessThan(ARM - 0.03);
    expect(body.local(p.elbowL).y).toBeLessThan(l.y - 0.1);
    expect(body.local(p.elbowR).y).toBeGreaterThan(r.y + 0.1);
    // The cuffs' place is between them.
    const w = wristsOf(p, { x: 0, y: 0, z: 0 });
    expect(dist3(w, p.handL)).toBeCloseTo(dist3(w, p.handR), 6);
    expect(p.weapon.id).toBeNull();
  });

  test("the arms are drawn back as the cuffs go on: from a kneel to the bound pose with no joint changing its pace sharply", () => {
    // (Without the current's tremor, which is all jolts: the layer's own way from one pose to the other.)
    const body = new Body(BEARINGS.prowler);
    body.run(0.4);
    body.run(1, () => ({}), 1);
    body.jolt = 0;
    const t0 = body.t;
    body.run(2, (t) => ({ bound: (t - t0) / 2 }), 1);
    body.run(1.5, () => ({ bound: 1 }), 1);
    expect(body.jolt).toBeLessThan(JOLT);
    expect(body.whip).toBeLessThan(WHIP);
    // And let go (a restart): back up the same way.
    body.run(2, () => ({}), 0);
    expect(body.jolt).toBeLessThan(JOLT);
    expect(body.whip).toBeLessThan(WHIP);
  });

  test("bound by someone, it is turned until its back is to them — its wrists come round to their hands, wherever they came from — and stays so", () => {
    // Whoever binds it stands `a` round it (0: right in front of it) a metre off; the facing that puts its back to them.
    for (const a of [0, 0.4, 1.6, -2.3, Math.PI]) {
      const from = v3(5 + Math.cos(a), 5 + Math.sin(a), 0);
      const facing = Math.atan2(5 - from.y, 5 - from.x);
      const body = new Body(BEARINGS.prowler);
      body.run(0.4);
      body.run(1, () => ({}), 1);
      body.jolt = body.whip = 0;
      const t0 = body.t;
      // Half way on, it has been turned all the way; the bonds on, it is bound facing so.
      const half = body.run(1.15, (t) => ({ bound: (t - t0) / 2, boundFacing: facing }), 1);
      expect({ a, turned: Math.abs(Math.atan2(Math.sin(half.aim - facing), Math.cos(half.aim - facing))) < 0.05 }).toEqual({ a, turned: true });
      const p = body.run(0.85, (t) => ({ bound: (t - t0) / 2, boundFacing: facing }), 1);
      whole(p);
      // Nobody at it any more (the cuffs are on: the status holds it), its own aim where it was: it stays turned.
      const kept = body.run(1.5, () => ({ bound: 1 }), 1);
      expect({ a, kept: Math.abs(Math.atan2(Math.sin(kept.aim - facing), Math.cos(kept.aim - facing))) < 1e-6 }).toEqual({ a, kept: true });
      // The wrists are on their side of it: nearer them than its hips are, by most of the way they are held back.
      const w = wristsOf(kept, { x: 0, y: 0, z: 0 });
      expect({ a, near: Math.hypot(w.x - from.x, w.y - from.y) < Math.hypot(kept.pelvis.x - from.x, kept.pelvis.y - from.y) - 0.12 }).toEqual({ a, near: true });
      // Turned, not thrown: no joint changed its pace sharply on the way round.
      expect({ a, smooth: body.jolt < JOLT && body.whip < WHIP }).toEqual({ a, smooth: true });
      // Free again (a restart): back to where it aims, the way it went.
      const free = body.run(2, () => ({}), 0);
      expect(free.aim).toBeCloseTo(0, 9);
      expect({ a, smooth: body.jolt < JOLT && body.whip < WHIP }).toEqual({ a, smooth: true });
    }
    // Bound with nobody at it (the status alone): it faces where it aims, as ever.
    const alone = new Body(BEARINGS.prowler, 0.7);
    alone.run(0.4);
    expect(alone.run(2, () => ({ bound: 1 }), 1).aim).toBe(0.7);
    // And a soldier with no bearing is turned alike.
    const soldier = new Body(undefined);
    soldier.run(0.4, () => ({ inHand: "carbine" }));
    expect(soldier.run(2.5, (t) => ({ inHand: "carbine", bound: Math.min(1, (t - 0.4) / 2), boundFacing: 2 }), 1).aim).toBeCloseTo(2, 3);
  });

  test("the layer is the pose itself at nothing, and eases either way", () => {
    const body = new Body(BEARINGS.prowler);
    const p = body.run(0.5);
    expect(boundLayer(p, 0)).toBe(p);
    const half = boundLayer(p, 0.5);
    whole(half);
    expect(half.pelvis.z).toBeLessThan(p.pelvis.z - 0.2);
    expect(half.pelvis.z).toBeGreaterThan(BOUND_POSE.height + 0.2);
    let k = 0;
    for (let i = 0; i < 30; i++) k = easeBound(k, 1, DT);
    expect(k).toBeGreaterThan(0.95);
    for (let i = 0; i < 60; i++) k = easeBound(k, 0, DT);
    expect(k).toBeLessThan(0.05);
  });
});
