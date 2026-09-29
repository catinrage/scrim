/**
 * The heavy guns' looks and models (client/looks/arsenal/heavy*.ts): each
 * drawn with its own model within an item's part budget, lying on its side,
 * its anchors where its parts are; the machine guns' feed covers rise in a
 * reload (anim "lid") and their boxes hide while off; the minigun's barrels
 * spin (and glow), its gunner wears the ammo pack and the feed chute runs
 * between the two models' hoses; their holds, reloads, fire styles, voices
 * and icons; the barrels as shown (client/barrels.ts): a machine gun's glow
 * built shot by shot and cooling, the minigun's the sim's heat, its barrels
 * turning at most a safe step a frame; and what they sound like (the
 * minigun has no shot of its own, a stream's strikes heard one in so many,
 * an overheat's steam).
 */
import { describe, expect, test } from "bun:test";
import { Barrels, MAX_STEP, SPIN_RATE } from "../src/client/barrels";
import { FIRE_STYLES, ICONS, lookOf, type ShotVoice } from "../src/client/looks";
import { HEAVY_MODELS } from "../src/client/looks/arsenal/heavy-models";
import { itemModelRow } from "../src/client/looks/model-items";
import { MATERIALS, MODELS, modelRow } from "../src/client/looks/models";
import { HOLDS } from "../src/client/rig/holds";
import { magReload } from "../src/client/rig/reloads";
import { MAG_STATE } from "../src/client/rig/body";
import { cuesOf, type Cue, type CueWorld } from "../src/audio/cues";
import { ITEMS } from "../src/sim/content";
import { HEAVY } from "../src/sim/content/arsenal/heavy";
import { held } from "../src/sim/items/inventory";
import { ITEM_PARTS, modelBounds, packAtlas } from "../src/render/model-atlas";
import { BUTTON } from "../src/sim/command";
import { addAt, arm, cmd, hold, rangeSim } from "./sim-fixtures";

const model = (id: string) => MODELS.get(id);
const GUNS = HEAVY.map((d) => d.id);

describe("the heavies' models", () => {
  test("each is drawn with its own model, in the atlas, within an item's part budget; the minigun's pack beside them", () => {
    expect(HEAVY_MODELS.map((m) => m.id).sort()).toEqual([...GUNS, "m134-pack"].sort());
    for (const id of GUNS) {
      expect({ id, model: lookOf(id)!.model, row: itemModelRow(id) }).toEqual({ id, model: id, row: modelRow(id) });
      expect(model(id).parts.length).toBeLessThanOrEqual(ITEM_PARTS);
      for (const p of model(id).parts) expect({ id, mat: MATERIALS.has(p.mat) }).toEqual({ id, mat: true });
      expect(model(id).rest!.roll).toBe(Math.PI / 2);
    }
    expect(() => packAtlas(HEAVY_MODELS, MATERIALS.all)).not.toThrow();
  });

  test("their anchors are where their parts are: the butt and the muzzle within 1.5 cm, the grips and the well inside", () => {
    for (const id of GUNS) {
      const m = model(id);
      const g = m.anchors!;
      const rest = m.parts.filter((p) => p.anim !== "action" && p.anim !== "lid");
      const front = Math.max(...rest.map((p) => p.at.x + p.len));
      const back = Math.min(...rest.map((p) => p.at.x - p.len));
      expect({ id, muzzle: Math.abs(front - g.muzzle) < 0.015, butt: Math.abs(back - g.butt) < 0.015 }).toEqual({ id, muzzle: true, butt: true });
      const b = modelBounds(m);
      for (const p of [g.support!, g.port, g.magWell, g.handle]) expect({ id, inside: p.x > b.min[0] && p.x < b.max[0] && p.z > b.min[2] - 0.01 && p.z < b.max[2] + 0.01 }).toEqual({ id, inside: true });
    }
    // The minigun's bore is its barrels' axis, over the grip; the machine guns' a rifle's 5 cm.
    expect([model("m249").anchors!.bore, model("negev").anchors!.bore]).toEqual([0.05, 0.05]);
    expect(model("m134").anchors!.bore).toBeGreaterThan(0.06);
  });

  test("the machine guns: a feed cover that rises (a lid on its hinge), a box and its belt hidden while off, a barrel that glows", () => {
    for (const id of ["m249", "negev"]) {
      const parts = model(id).parts;
      const lids = parts.filter((p) => p.anim === "lid");
      expect(lids.length).toBeGreaterThanOrEqual(2);
      // One hinge for all of the cover: the same front end, the same foot, no turn of their own.
      expect(new Set(lids.map((p) => (p.at.x + p.len).toFixed(4))).size).toBe(1);
      expect(new Set(lids.map((p) => (p.at.z - Math.max(p.h0, p.h1)).toFixed(4))).size).toBe(1);
      for (const p of lids) expect({ id, turn: p.turn ?? null, travel: p.travel! > 0.8 }).toEqual({ id, turn: null, travel: true });
      expect(parts.filter((p) => p.anim === "mag").length).toBeGreaterThanOrEqual(3);
      expect(parts.some((p) => p.anim === "mag" && p.mat === "brass")).toBe(true);
      expect(parts.some((p) => p.anim === "heat")).toBe(true);
      // The box hangs off the left side: from above it shows left of the receiver.
      const box = parts.filter((p) => p.anim === "mag" && p.mat !== "brass")[0]!;
      expect(box.at.y).toBeLessThan(-0.03);
    }
    // The Negev: the longer gun, the bigger box.
    const size = (id: string) => Math.max(...model(id).parts.filter((p) => p.anim === "mag").map((p) => p.len * p.w0 * p.h0));
    expect(model("negev").anchors!.muzzle).toBeGreaterThan(model("m249").anchors!.muzzle);
    expect(size("negev")).toBeGreaterThan(size("m249"));
  });

  test("the minigun: six barrels that spin (and its clamps with them), a hose where the chute from its pack meets it", () => {
    const parts = model("m134").parts;
    const barrels = parts.find((p) => p.shape === "cluster")!;
    expect({ n: barrels.n, anim: barrels.anim, long: barrels.len * 2 > 0.5 }).toEqual({ n: 6, anim: "spin", long: true });
    expect(parts.filter((p) => p.anim === "spin").length).toBeGreaterThanOrEqual(3);
    const gun = model("m134").hose!;
    const pack = model("m134-pack").hose!;
    // The gun's feed is at its back on the right (the chute runs along the gunner's right side); the pack's outlet on its right.
    expect(gun.x).toBeLessThan(0);
    expect(gun.y).toBeGreaterThan(0.05);
    expect(pack.y).toBeGreaterThan(0.15);
    expect(lookOf("m134")!.pack).toBe("m134-pack");
    // Nothing else is worn for what it carries.
    for (const id of ["m249", "negev", "ak47", "carbine"]) expect(lookOf(id)!.pack).toBeUndefined();
  });
});

describe("the heavies' looks", () => {
  test("held low (the machine guns on the sling, the minigun at the hip), a belt reload each", () => {
    expect(GUNS.map((id) => [lookOf(id)!.hold, lookOf(id)!.reload])).toEqual([
      ["lmg", "belt-box"],
      ["lmg", "belt-box"],
      ["hip", "belt-box"],
    ]);
    expect(HOLDS.lmg.up).toBeLessThan(HOLDS.rifle.up);
    expect(HOLDS.hip.up).toBeLessThan(HOLDS.lmg.up - 0.15);
  });

  test("the belt reload raises the cover, takes the box off, brings a full one and shuts the cover by the end", () => {
    const look = lookOf("m249")!;
    const at = (u: number) => magReload(look, u)!;
    expect(at(0).action).toBe(0);
    expect(at(0.3).action).toBeCloseTo(1, 5);
    expect(at(0.3).mag).toBe(MAG_STATE.Out);
    expect(at(0.42).mag).toBe(MAG_STATE.InHand);
    expect(at(0.7).mag).toBe(MAG_STATE.In);
    expect(at(0.85).action).toBe(0);
    expect(at(1).left).not.toBeNull();
  });

  test("fire styles: the machine guns as guns, the minigun a stream (its light, brass, smoke and strikes rate-limited)", () => {
    expect(GUNS.map((id) => lookOf(id)!.fire)).toEqual(["gun", "gun", "minigun"]);
    const every = FIRE_STYLES.minigun.every!;
    expect(every.light).toBeGreaterThan(1);
    expect(every.casing).toBeGreaterThan(1);
    expect(every.sound).toBeGreaterThan(1);
    // Belts throw links; the minigun's gun look has no box to drop.
    for (const id of GUNS) expect(lookOf(id)!.gun!.links).toBeDefined();
    expect(lookOf("m134")!.gun!.mag).toBeNull();
    // The machine guns' barrels glow by their shots; the minigun's by the sim's heat.
    expect(lookOf("m249")!.gun!.glow).toBeDefined();
    expect(lookOf("m134")!.gun!.glow).toBeUndefined();
  });

  test("voices: the M249's rattle and the Negev's heavier chug differ; the minigun speaks through its loops", () => {
    const loud = (v: ShotVoice) => v.crack.gain + v.body.gain + v.thump.gain + v.tail.gain;
    const m249 = lookOf("m249")!.sound.shot!;
    const negev = lookOf("negev")!.sound.shot!;
    expect(negev.body.freq).toBeLessThan(m249.body.freq);
    expect(negev.thump.gain).toBeGreaterThan(m249.thump.gain);
    expect(loud(negev)).toBeGreaterThan(loud(m249));
    expect(JSON.stringify(m249)).not.toEqual(JSON.stringify(lookOf("carbine")!.sound.shot));
    const m134 = lookOf("m134")!.sound;
    expect(m134.shot).toBeUndefined();
    // Its roar buzzes at its rate of fire: a round every tick.
    expect(m134.spin!.roar.rate).toBe(64);
    expect(m134.spin!.whine.to).toBeGreaterThan(m134.spin!.whine.from * 5);
    expect(m134.overheat).toBe("steam");
    for (const id of GUNS) expect(lookOf(id)!.sound.reload!.bolt).toBe("cover");
  });

  test("each has its own icon", () => {
    const paths = GUNS.map((id) => ICONS.get(lookOf(id)!.icon).path);
    expect(new Set(paths).size).toBe(3);
    for (const p of paths) expect(p.length).toBeGreaterThan(80);
  });
});

describe("the barrels as shown", () => {
  test("a machine gun's barrel heats shot by shot and cools off; the gun keeps its heat put away and drawn again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5, { aim: -Math.PI / 2 });
    arm(sim, s, "m249");
    const barrels = new Barrels();
    sim.events.on("shot", (e) => barrels.onShot(e, sim.soldier(e.soldierId)));
    hold(sim, s.id, cmd({ aimAngle: -Math.PI / 2, buttons: BUTTON.Fire }), 4);
    barrels.update(sim.state.soldiers, 0);
    const hot = barrels.of(s.id)!.heat;
    // Fifty rounds: 0.6 of heat (a dull red), less what it cooled meanwhile (the test cools only below).
    expect(hot).toBeGreaterThan(0.5);
    barrels.update(sim.state.soldiers, 4);
    expect(barrels.of(s.id)!.heat).toBeCloseTo(hot - 4 * lookOf("m249")!.gun!.glow!.cool, 5);
    const uid = held(s)!.uid;
    // The sidearm raised (the machine gun carried): its barrel shows nothing; the machine gun again: still warm.
    s.hand = s.items.find((it) => it.def === "sidearm")!.uid;
    barrels.update(sim.state.soldiers, 0);
    expect(barrels.of(s.id)!.heat).toBe(0);
    s.hand = uid;
    barrels.update(sim.state.soldiers, 0);
    expect(barrels.of(s.id)!.heat).toBeGreaterThan(0.2);
  });

  test("the minigun shows the sim's heat and spin; its barrels turn with the spin, never more than a safe step a frame", () => {
    const sim = rangeSim();
    const s = addAt(sim, 5.5, 4.5);
    arm(sim, s, "m134");
    const barrels = new Barrels();
    hold(sim, s.id, cmd({ buttons: BUTTON.Alt }), 1);
    const it = held(s)!;
    it.heat = 0.8;
    barrels.update(sim.state.soldiers, 1 / 60);
    const b = barrels.of(s.id)!;
    expect([b.heat, b.spin]).toEqual([0.8, 1]);
    expect(b.angle).toBeCloseTo(SPIN_RATE / 60, 5);
    const before = b.angle;
    // A long frame (a hitch): the barrels turn a safe step, not a jump that would read as turning backwards.
    barrels.update(sim.state.soldiers, 0.2);
    expect(b.angle - before).toBeCloseTo(MAX_STEP, 6);
    expect(MAX_STEP).toBeLessThan(Math.PI / 6);
    // Still: no turn.
    it.spin = 0;
    const still = b.angle;
    barrels.update(sim.state.soldiers, 0.1);
    expect(b.angle).toBe(still);
  });
});

describe("what they sound like", () => {
  const world = (rand: () => number): CueWorld => ({ localId: -1, floorSurface: () => "sand", soldierAt: () => ({ x: 0, y: 0 }), dummyAt: () => null, random: rand });
  const shot = (weapon: string) => ({ soldierId: 3, weapon, x: 1, y: 1, z: 1.2, angle: 0, burst: 0, mag: 10 });

  test("the machine guns' shots are voices; the minigun's are its loops — no voice a round", () => {
    for (const id of ["m249", "negev"]) {
      const out: Cue[] = [];
      cuesOf("shot", shot(id), world(Math.random), out);
      expect(out.map((c) => c.name)).toContain("shot");
    }
    const out: Cue[] = [];
    cuesOf("shot", shot("m134"), world(Math.random), out);
    expect(out).toEqual([]);
  });

  test("a stream's strikes are heard one in three; every other gun's each", () => {
    const impact = (weapon: string) => ({ soldierId: 3, weapon, x: 5, y: 1, z: 1, nx: -1, ny: 0, nz: 0, surface: "stone" as const, ricochet: false });
    let k = 0;
    const cycle = () => [0.1, 0.5, 0.9][k++ % 3]!;
    const heard = (weapon: string) => {
      k = 0;
      let n = 0;
      for (let i = 0; i < 30; i++) {
        const out: Cue[] = [];
        cuesOf("impact", impact(weapon), world(cycle), out);
        n += out.filter((c) => c.name === "impact").length;
      }
      return n;
    };
    expect(heard("m134")).toBe(10);
    expect(heard("m249")).toBe(30);
  });

  test("an overheat hisses as it locks and clicks as it frees; an item with no overheat sound is silent", () => {
    const out: Cue[] = [];
    cuesOf("overheat", { soldierId: 3, item: "m134", locked: true }, world(Math.random), out);
    cuesOf("overheat", { soldierId: 3, item: "m134", locked: false }, world(Math.random), out);
    expect(out.map((c) => [c.name, c.variant])).toEqual([
      ["overheat", "lock"],
      ["overheat", "free"],
    ]);
    const none: Cue[] = [];
    cuesOf("overheat", { soldierId: 3, item: "carbine", locked: true }, world(Math.random), none);
    expect(none).toEqual([]);
  });
});

test("every heavy has its definition", () => {
  for (const id of GUNS) expect(ITEMS.find(id)).toBeDefined();
});
