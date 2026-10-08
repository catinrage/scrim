/**
 * The armours' looks (client/looks/armour/, client/rig/armour-*.ts, client/armour-wear.ts): every piece has a body's
 * look whose models are in the atlas, dressed, each a page at most and its left side the right's mirror; a piece rides
 * its joint's frame (the torso's is the soldier shader's own); a turn the model shader reads is the one meant; the
 * heavy gaits stand wider and drop the body at each footfall; a stealth suit is see-through to an enemy alone, as the
 * sim says, and shows it no ring; a ghillie takes the colours of the ground under it, easing to new ground; a blast
 * vest's lamp quickens as it arms; and what the soldier shader is told of an armour (its suit, its hood, its cloak).
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { ARMOUR_ITEMS } from "../src/sim/content/armour";
import { parseMap } from "../src/sim/map-parser";
import { GameMap } from "../src/sim/game-map";
import { FLOOR } from "../src/sim/map-types";
import { lookOf } from "../src/client/looks";
import { MODELS } from "../src/client/looks/models";
import { ITEM_PARTS, PAGE_PARTS } from "../src/render/model-atlas";
import { frameOf, jointFrame, placeOn, turnAxes, turnOf } from "../src/client/rig/armour-frames";
import { DRAW_SCALE } from "../src/client/rig/space";
import { lampLens, wornMount, wornPlace } from "../src/client/worn";
import { lampLight0, lampLightOf } from "../src/client/rig/lamp-light";
import { restPose } from "../src/client/rig/body";
import { SoldierRig, type RigInput } from "../src/client/rig/rig";
import { GAIT_STYLES } from "../src/client/rig/gait-styles";
import { ArmourWear, armingOf, cloakToLocal, cloakViewOf } from "../src/client/armour-wear";
import type { DeadWatch } from "../src/client/dead-watch";
import { FLOOR_TINT, groundAt } from "../src/client/looks/armour/ground";
import { CLOAK_FLOAT, cloakShown, GROUND_FLOATS, HOOD, hidesOf, packArmour, SUIT_FLOAT } from "../src/client/rig/armour-draw";
import { CLOAK_OWN } from "../src/render/glsl/entity-soldier-common";
import { suitRow } from "../src/client/looks/team-looks";
import type { KnownSoldier } from "../src/sim/known";
import { addAt, rangeSim } from "./sim-fixtures";

const WORLD = { map: new GameMap(parseMap({ id: "test-ground", name: "Test Ground", map: ["HHHHHHHH", "HA.....H", "H...::BH", "HHHHHHHH"] })), rules: { windX: 0, windY: 0 } };

/** A soldier as the wear reads one: carrying `item`, at rest. */
function body(item: string | null, o: Partial<KnownSoldier> = {}): KnownSoldier {
  return { id: 3, items: item ? [{ uid: 1, def: item, on: true, mode: 0, heat: 0, spin: 0 }] : [], status: [], vx: 0, vy: 0, stealth: 0, arming: -1, ...o } as unknown as KnownSoldier;
}

describe("each piece's look", () => {
  test("every armour has a body's look: its models are in the atlas, dressed, a page at most; what it lies as is an item's", () => {
    expect(ARMOUR_ITEMS.length).toBe(11);
    for (const def of ARMOUR_ITEMS) {
      const look = lookOf(def.id);
      expect({ id: def.id, body: look?.armour?.id }).toEqual({ id: def.id, body: def.id });
      for (const piece of look!.armour!.pieces) {
        const m = MODELS.get(piece.model);
        expect({ id: m.id, dressed: m.dressed === true, paged: m.parts.length > PAGE_PARTS }).toEqual({ id: m.id, dressed: true, paged: false });
      }
      const lying = MODELS.get(look!.model);
      expect({ id: lying.id, anchors: lying.anchors !== undefined, small: lying.parts.length <= ITEM_PARTS, dressed: lying.dressed === true }).toEqual({ id: lying.id, anchors: true, small: true, dressed: false });
    }
  });

  test("a left piece is its right one mirrored: its parts' y the other way", () => {
    for (const m of MODELS.all) {
      if (!m.id.startsWith("armour-") || !m.id.endsWith("-l")) continue;
      const right = MODELS.get(`${m.id.slice(0, -2)}-r`);
      expect(m.parts.length).toBe(right.parts.length);
      m.parts.forEach((p, i) => expect([p.at.x, p.at.y, p.at.z]).toEqual([right.parts[i]!.at.x, -right.parts[i]!.at.y, right.parts[i]!.at.z]));
    }
  });

  test("a suit is a palette row after the teams' and the actors'; the hood and the back go to the shader's floats", () => {
    const eod = lookOf("eod-suit")!.armour!;
    expect(suitRow(eod.suit)).toBeGreaterThan(0);
    expect(suitRow(undefined)).toBe(0);
    expect(hidesOf(null)).toBe(0);
    const wear = new ArmourWear();
    wear.follow(WORLD, body("eod-suit"), 2.5, 1.5, 0, [1, 0, 0], 0, 1 / 60);
    expect(hidesOf(wear.shown)).toBe(HOOD * 3);
    const pose = new Float32Array(64);
    packArmour(wear.shown, pose);
    expect([pose[SUIT_FLOAT], pose[CLOAK_FLOAT]]).toEqual([suitRow(eod.suit), 0]);
  });
});

describe("where a piece rides", () => {
  const pose = restPose(2, 3, 0.7);

  test("the torso's frame is the soldier shader's: up the spine, out of the chest, right = up × forward", () => {
    const f = frameOf(pose, "chest", jointFrame());
    expect(f.u.z).toBeCloseTo(1, 6);
    expect(f.f.x).toBeCloseTo(Math.cos(0.7), 6);
    expect(f.f.y).toBeCloseTo(Math.sin(0.7), 6);
    expect(f.r.x).toBeCloseTo(-Math.sin(0.7), 6);
    expect(f.r.y).toBeCloseTo(Math.cos(0.7), 6);
  });

  test("a limb's frame runs down its bone, its up its outer face (an arm's out, a leg's forward)", () => {
    const arm = frameOf(pose, "upperArmR", jointFrame());
    const along = { x: pose.elbowR.x - pose.shoulderR.x, y: pose.elbowR.y - pose.shoulderR.y, z: pose.elbowR.z - pose.shoulderR.z };
    const l = Math.hypot(along.x, along.y, along.z);
    expect(arm.f.x * along.x + arm.f.y * along.y + arm.f.z * along.z).toBeCloseTo(l, 6);
    // Out: toward the right of the body for the right arm.
    expect(arm.u.x * -Math.sin(0.7) + arm.u.y * Math.cos(0.7)).toBeGreaterThan(0.5);
    const thigh = frameOf(pose, "thighL", jointFrame());
    expect(thigh.u.x * Math.cos(0.7) + thigh.u.y * Math.sin(0.7)).toBeGreaterThan(0.9);
    expect(thigh.f.z).toBeLessThan(-0.9);
  });

  test("a piece placed on a frame comes out where it was meant, turned as the model shader turns it", () => {
    const out = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    const f = frameOf(pose, "chest", jointFrame());
    placeOn(f, { x: 0.2, y: 0, z: 0 }, undefined, out);
    expect(out.yaw).toBeCloseTo(0.7, 6);
    expect(Math.abs(out.pitch) + Math.abs(out.roll)).toBeLessThan(1e-6);
    // A turn and back: the axes are the same.
    const axes = turnAxes(0.4, -0.3, 1.1, new Array<number>(9).fill(0));
    const t = { yaw: 0, pitch: 0, roll: 0 };
    turnOf(axes, t);
    const again = turnAxes(t.yaw, t.pitch, t.roll, new Array<number>(9).fill(0));
    axes.forEach((v, i) => expect(again[i]!).toBeCloseTo(v, 9));
  });
});

describe("the heavy gaits", () => {
  /** Walk a rig `seconds` along +x at `speed` m/s (body space) in `gait`: the feet's widest gap across, the pelvis's mean height. */
  function walk(gait: RigInput["gait"], speed = 3, seconds = 3): { wide: number; mean: number; steps: number } {
    const rig = new SoldierRig(1, 0, 0, 0);
    let wide = 0;
    let sum = 0;
    let n = 0;
    const dt = 1 / 60;
    for (let i = 0; i < seconds / dt; i++) {
      const t = i * dt;
      const p = rig.update({ x: speed * t, y: 0, aim: 0, aimX: speed * t + 5, aimY: 0, inHand: null, grenadeHold: 0, time: t, dt, gait });
      if (t > 1) {
        wide = Math.max(wide, Math.abs(p.ankleL.y - p.ankleR.y));
        sum += p.pelvis.z;
        n++;
      }
    }
    return { wide, mean: sum / n, steps: (rig as unknown as { gait: { steps: number } }).gait.steps };
  }

  test("a juggernaut stands wider and comes down harder than a soldier; a bomb suit waddles wider still", () => {
    const soldier = walk(undefined);
    const stomp = walk(GAIT_STYLES.stomp);
    const waddle = walk(GAIT_STYLES.waddle);
    expect(stomp.wide).toBeGreaterThan(soldier.wide * 1.2);
    expect(waddle.wide).toBeGreaterThan(soldier.wide * 1.2);
    // Each footfall jolts the body down: on the whole it rides lower than the same stride without the jolt.
    expect(stomp.mean).toBeLessThan(walk({ ...GAIT_STYLES.stomp, dip: 0 }).mean - 0.003);
    // No more steps than a soldier's over the same walk (its boots land with the sim's footsteps).
    expect(stomp.steps).toBeLessThanOrEqual(soldier.steps + 1);
  });
});

describe("what the wear shows", () => {
  test("a stealth suit is see-through to an enemy and to its wearer, as the sim says, eased; its friends see it whole", () => {
    const enemy = new ArmourWear();
    const friend = new ArmourWear();
    const own = new ArmourWear();
    const s = body("stealth-suit", { stealth: 0.8 });
    for (let i = 0; i < 120; i++) {
      enemy.follow(WORLD, s, 2.5, 1.5, 0, [0, 0, 1], i / 60, 1 / 60, 0, "enemy");
      friend.follow(WORLD, s, 2.5, 1.5, 0, [0, 0, 1], i / 60, 1 / 60, 0, "none");
      own.follow(WORLD, s, 2.5, 1.5, 0, [0, 0, 1], i / 60, 1 / 60, 0, "own");
    }
    expect(enemy.cloak).toBeCloseTo(0.8, 3);
    expect(friend.cloak).toBe(0);
    expect([own.cloak, own.cloakOwn, enemy.cloakOwn]).toEqual([enemy.cloak, true, false]);
    // Cloaked, its skin shows the ground under it (the sand here); whole, the shader is told no ground.
    const pose = new Float32Array(64);
    packArmour(enemy.shown, pose);
    GROUND_FLOATS.forEach((f, c) => expect(pose[f]!).toBeCloseTo(FLOOR_TINT[FLOOR.sand]![c]!, 3));
    expect(pose[CLOAK_FLOAT]).toBeCloseTo(0.8, 3);
    packArmour(friend.shown, pose);
    expect(GROUND_FLOATS.map((f) => pose[f])).toEqual([0, 0, 0]);
    expect(pose[CLOAK_FLOAT]).toBe(0);
    // Its wearer's: the same ground, the cloak told to the shader as its wearer's (negative: gCloakOwn).
    packArmour(own.shown, pose);
    GROUND_FLOATS.forEach((f, c) => expect(pose[f]!).toBeCloseTo(FLOOR_TINT[FLOOR.sand]![c]!, 3));
    expect(pose[CLOAK_FLOAT]).toBeCloseTo(-0.8, 3);
    // A plain piece hides nothing whatever the sim says.
    const vest = new ArmourWear();
    vest.follow(WORLD, body("vest-light", { stealth: 0.8 }), 2.5, 1.5, 0, [0, 0, 1], 0, 1 / 60, 0, "enemy");
    expect(vest.cloak).toBe(0);
  });

  test("to its wearer a cloak leaves a little more of the body to see — a third or so, still or moving —, to an enemy a trace", () => {
    // Still (the sim's 0.8) and on the move (0.6): an enemy sees a twenty-fifth and a sixth of its pieces, shadow and outline …
    expect([cloakShown(0.8), cloakShown(0.6)].map((v) => Math.round(v * 100) / 100)).toEqual([0.04, 0.16]);
    // … its wearer about a third, the shader's own floor (render/glsl/entity-soldier-common.ts CLOAK_OWN).
    for (const c of [0.6, 0.8, 1]) expect(cloakShown(c, true)).toBe(CLOAK_OWN.keep);
    expect(CLOAK_OWN.keep).toBeGreaterThanOrEqual(0.3);
    expect(CLOAK_OWN.keep).toBeLessThanOrEqual(0.4);
    // Uncloaked (stood up, a shot just fired), whole either way; a faint cloak shows as much to both.
    expect([cloakShown(0, true), cloakShown(0), cloakShown(0.1, true)]).toEqual([1, 1, cloakShown(0.1)]);
  });

  test("who sees a cloak how: the wearer and whoever watches through its eyes its own way, an enemy hidden, a friend whole", () => {
    const sim = rangeSim();
    const me = addAt(sim, 3.5, 3.5, { team: 0 });
    const mate = addAt(sim, 4.5, 3.5, { team: 0 });
    const foe = addAt(sim, 6.5, 3.5, { team: 1 });
    for (const s of [me, mate, foe]) s.stealth = 0.8;
    const ctx = (localId: number, follow = -1) => ({ sim, localId, deadWatch: { now: { follow, free: false } } as DeadWatch });
    // The player's own body; a team mate's; an enemy's.
    expect([me, mate, foe].map((s) => cloakViewOf(ctx(me.id), s))).toEqual(["own", "none", "enemy"]);
    expect([me, mate, foe].map((s) => cloakToLocal(ctx(me.id), s))).toEqual([0.8, 0, 0.8]);
    // Down, following its team mate: the one it watches through the eyes of is seen as its wearer sees itself.
    me.alive = false;
    expect([mate, foe].map((s) => cloakViewOf(ctx(me.id, mate.id), s))).toEqual(["own", "enemy"]);
    // A replay's viewer following the enemy (localId is whom it follows): its own way; the rest as that one's side sees them.
    expect([foe, mate].map((s) => cloakViewOf(ctx(foe.id), s))).toEqual(["own", "enemy"]);
    // A watcher with no soldier, its free camera: nobody's eyes — everyone whole.
    expect([mate, foe].map((s) => cloakViewOf(ctx(-1), s))).toEqual(["none", "none"]);
    // Not hiding (stood up, moving, a shot fired), or dead: no cloak to see.
    foe.stealth = 0;
    mate.alive = false;
    expect([foe, mate].map((s) => cloakViewOf(ctx(foe.id), s))).toEqual(["none", "none"]);
  });

  test("a ghillie takes the ground's colours under it, easing to new ground as it moves", () => {
    const sand = groundAt(WORLD, 2.5, 1.5, 0, [0, 0, 0]);
    FLOOR_TINT[FLOOR.sand]!.forEach((v, i) => expect(sand[i]!).toBeCloseTo(v, 6));
    const stone = groundAt(WORLD, 5.5, 2.5, 0, [0, 0, 0]);
    expect(stone[0]).toBeLessThan(sand[0]);
    const wear = new ArmourWear();
    const s = body("ghillie-suit");
    wear.follow(WORLD, s, 2.5, 1.5, 0, [0, 0, 1], 0, 1 / 60);
    const shade = lookOf("ghillie-suit")!.armour!.ghillie!.shade;
    expect(wear.ground[0]).toBeCloseTo(sand[0] * shade, 6);
    wear.follow(WORLD, s, 5.5, 2.5, 0, [0, 0, 1], 1 / 60, 1 / 60);
    // A frame on stone: on its way, not there.
    expect(wear.ground[0]).toBeLessThan(sand[0] * shade);
    expect(wear.ground[0]).toBeGreaterThan(stone[0] * shade);
    for (let i = 0; i < 400; i++) wear.follow(WORLD, s, 5.5, 2.5, 0, [0, 0, 1], i / 60, 1 / 60);
    expect(wear.ground[0]).toBeCloseTo(stone[0] * shade, 3);
    // Snow over open ground whitens it.
    expect(groundAt(WORLD, 2.5, 1.5, 1, [0, 0, 0])[2]).toBeGreaterThan(0.8);
  });

  test("a blast vest's lamp blinks slowly worn and quickly armed; its trigger is up only while it arms", () => {
    const blinks = (arming: number): number => {
      const wear = new ArmourWear();
      let n = 0;
      let was = 0;
      for (let i = 0; i < 120; i++) {
        wear.follow(WORLD, body("blast-vest"), 2.5, 1.5, 0, [0, 0, 1], i / 120, 1 / 120, 0, "none", arming);
        if (wear.led > was) n++;
        was = wear.led;
      }
      return n;
    };
    expect(blinks(0.9)).toBeGreaterThan(blinks(-1) * 4);
    const hold = ITEMS.get("blast-vest").armour!.detonate!.hold;
    expect(armingOf(body("blast-vest", { arming: 100 }), 100 + Math.round(hold * 32))).toBeCloseTo(0.5, 1);
    expect(armingOf(body("blast-vest"), 100)).toBe(-1);
  });
});

describe("the shoulder lamp on each armour", () => {
  /** The highest point of armour `id`'s pieces (head aside) within 2 cm across of the lamp's axis, less the lamp's top (m; < 0: under it). */
  function cover(id: string): number {
    const pose = restPose(0, 0, 0);
    const lamp = lookOf("flashlight")!.worn!;
    const where = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    wornPlace(lamp, pose, where, wornMount(lamp, body(id)));
    const ls = (lamp.scale ?? 1) * DRAW_SCALE.xy;
    const axis: [number, number, number][] = [];
    for (let t = -0.045; t <= 0.05; t += 0.01) axis.push([where.x + Math.cos(where.yaw) * t * ls, where.y + Math.sin(where.yaw) * t * ls, where.z + Math.sin(where.pitch) * t * ls]);
    const top = Math.max(...axis.map((p) => p[2])) + 0.02 * ls;
    const fr = jointFrame();
    const at = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
    const A = new Array<number>(9).fill(0);
    const T = new Array<number>(9).fill(0);
    let high = -Infinity;
    for (const piece of lookOf(id)!.armour!.pieces) {
      if (piece.on === "head") continue;
      frameOf(pose, piece.on, fr);
      placeOn(fr, piece.at, piece.turn, at);
      turnAxes(at.yaw, at.pitch, at.roll, A);
      for (const part of MODELS.get(piece.model).parts) {
        if (part.shape !== "ball" && part.shape !== "box" && part.shape !== "disc") continue;
        const r = part.shape === "disc" ? [part.w0, part.w0, part.h0 || 0.003] : [part.len, Math.max(part.w0, part.w1), Math.max(part.h0, part.h1, 0.003)];
        turnAxes(part.turn?.yaw ?? 0, part.turn?.pitch ?? 0, part.turn?.roll ?? 0, T);
        for (let i = 0; i <= 12; i++)
          for (let j = 0; j < 24; j++) {
            const th = -Math.PI / 2 + (i / 12) * Math.PI;
            const ph = (j / 24) * Math.PI * 2;
            const u = [r[0]! * Math.cos(th) * Math.cos(ph), r[1]! * Math.cos(th) * Math.sin(ph), r[2]! * Math.sin(th)];
            const lx = part.at.x + T[0]! * u[0]! + T[3]! * u[1]! + T[6]! * u[2]!;
            const ly = part.at.y + T[1]! * u[0]! + T[4]! * u[1]! + T[7]! * u[2]!;
            const lz = part.at.z + T[2]! * u[0]! + T[5]! * u[1]! + T[8]! * u[2]!;
            const wx = at.x + (A[0]! * lx + A[3]! * ly + A[6]! * lz) * DRAW_SCALE.xy;
            const wy = at.y + (A[1]! * lx + A[4]! * ly + A[7]! * lz) * DRAW_SCALE.xy;
            const wz = at.z + (A[2]! * lx + A[5]! * ly + A[8]! * lz) * DRAW_SCALE.z;
            if (axis.some((p) => Math.hypot(wx - p[0], wy - p[1]) < 0.02)) high = Math.max(high, wz);
          }
      }
    }
    return high - top;
  }

  test("it rides on top of every armour (a pauldron, the strips, the padding), seated as on a bare shoulder", () => {
    for (const def of ARMOUR_ITEMS) {
      const c = cover(def.id);
      // Nothing of the armour over it; and where something is under it, it sits on it, not floating off it.
      expect({ id: def.id, clear: c < -0.03 }).toEqual({ id: def.id, clear: true });
      if (Number.isFinite(c)) expect({ id: def.id, seated: c > -0.075 }).toEqual({ id: def.id, seated: true });
    }
  });

  test("its lens and its light come from where it is drawn: raised with its mount", () => {
    const pose = restPose(0, 0, 0);
    const bare = { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
    const jugg = { ...bare };
    const lamp = { uid: 9, def: "flashlight", on: true, mode: 0, heat: 0, spin: 0 };
    // (Its items in their categories' order, as a soldier's are: the lamp's equipment before the armour.)
    const wearer = (item: string | null) => ({ ...body(item), items: [lamp, ...body(item).items], flashlight: true, alive: true, x: 0, y: 0, aim: 0, crouch: 0, lift: 0 }) as unknown as KnownSoldier;
    expect(lampLens(wearer(null), pose, bare)).toBe(true);
    expect(lampLens(wearer("juggernaut"), pose, jugg)).toBe(true);
    const mount = lookOf("juggernaut")!.armour!.lamp!;
    expect(jugg.z - bare.z).toBeCloseTo(mount.z * DRAW_SCALE.z, 6);
    const light = lampLight0();
    const lightBare = lampLight0();
    expect(lampLightOf(wearer("juggernaut"), pose, light)).toBe(true);
    expect(lampLightOf(wearer(null), pose, lightBare)).toBe(true);
    expect(light.z - lightBare.z).toBeCloseTo(mount.z, 6);
    expect([light.x, light.y]).toEqual([jugg.x, jugg.y]);
  });
});
