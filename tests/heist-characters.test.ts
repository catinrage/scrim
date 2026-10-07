/**
 * Heist's characters on the client (the thief and the guard): what each side
 * wears and carries besides what its hands hold (a team look's `wears`:
 * client/worn.ts, systems/worn-kit.ts), where its flashlight shines from (a
 * guard's torch, a thief's head torch), where hands work a safe and a door
 * (renderers/work-points.ts), what the soldiers system tells the rigs
 * (systems/body-state.ts) — and the whole of it through the real Game: a
 * safe picked on a knee, the bag swung up onto the back, a thief tased and
 * cuffed.
 */
import { describe, expect, test } from "bun:test";
import { ITEM_LOOKS, lookOf, type WornLook } from "../src/client/looks";
import { SUITS } from "../src/client/looks/armour/suits";
import { LOOT_LOOKS, SAFE_LOOKS } from "../src/client/looks/heist/looks";
import { TORCH_LENS } from "../src/client/looks/heist/kit-models";
import { MATERIALS, modelRow, MODELS } from "../src/client/looks/models";
import { STATUS_LOOKS } from "../src/client/looks/status-looks";
import { ACTOR_LOOKS } from "../src/client/looks/actor-looks";
import { paletteBase, paletteRows, TEAM_LOOKS } from "../src/client/looks/team-looks";
import { handleOf } from "../src/client/renderers/door";
import { workPoint } from "../src/client/renderers/work-points";
import { livePose } from "../src/client/rig/anchors";
import { BEARINGS } from "../src/client/rig/bearing";
import { BOUND_POSE } from "../src/client/rig/bound";
import { cueOf } from "../src/client/rig/cues";
import { CAMO, HEAD, PACK, TORSO } from "../src/client/rig/skins";
import { DRAW_SCALE } from "../src/client/rig/space";
import { CUES, WORKS } from "../src/client/rig/work";
import { bodyState, boundOf, burdenOf, restraints, stepBodyState } from "../src/client/systems/body-state";
import { optionsFromQuery } from "../src/client/url-options";
import { wornNow } from "../src/client/worn";
import { HEIST_SPOTS } from "../src/maps/heist-test";
import type { EntityDraw } from "../src/render/frame";
import { ITEM_PARTS } from "../src/render/model-atlas";
import { BUTTON } from "../src/sim/command";
import { ITEMS, TEAMS } from "../src/sim/content";
import { applyStatus } from "../src/sim/damage/status";
import { ALERT } from "../src/sim/guards/alert";
import { LOOT } from "../src/sim/heist/loot";
import { SAFE } from "../src/sim/heist/safe";
import { HEIST_SIDE } from "../src/sim/heist/types";
import type { ItemInstance } from "../src/sim/items/inventory";
import type { Soldier } from "../src/sim/state";
import { headlessGame } from "./game-fixtures";
import { shipped } from "./test-defs";

const THIEVES = TEAM_LOOKS.get("thieves");
const GUARDS = TEAM_LOOKS.get("guards");
const dist = (a: { x: number; y: number; z?: number }, b: { x: number; y: number; z?: number }): number => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

describe("the heist's two characters as data", () => {
  test("a thief is dark and slim — a balaclava, a close knit, soft shoes, no pack, no vest, no patch —, a guard a watchman: a peaked cap, a jacket", () => {
    expect(THIEVES.skins).toHaveLength(TEAMS.get("thieves").skins);
    expect(GUARDS.skins).toHaveLength(TEAMS.get("guards").skins);
    for (const s of THIEVES.skins) {
      expect({ id: s.id, head: s.head, torso: s.torso, pack: s.pack, camo: s.camo, knees: s.knees, soft: s.soft, patch: s.patch }).toEqual({ id: s.id, head: HEAD.Balaclava, torso: TORSO.Sneak, pack: PACK.None, camo: CAMO.None, knees: false, soft: true, patch: 0 });
      // Dark from head to foot: every cloth of it well under a soldier's fatigues.
      for (const c of [s.cloth, s.pants, s.boot, s.face]) expect(Math.max(...c)).toBeLessThan(0.06);
      // Slimmer than a soldier's classic torso.
      expect(s.torsoSize[0]).toBeLessThan(0.17);
      expect(s.torsoSize[1]).toBeLessThan(0.26);
    }
    for (const s of GUARDS.skins) expect({ id: s.id, head: s.head, torso: s.torso, pack: s.pack, patch: s.patch, soft: s.soft }).toEqual({ id: s.id, head: HEAD.Peak, torso: TORSO.Jacket, pack: PACK.None, patch: 0, soft: undefined });
    // The palette's rows stay where they were (appended looks: no row of another team moved; the actors' own looks
    // come after every team's).
    // (Nightfall's two looks came after them: six rows more; the armours' suits after the actors'.)
    expect([paletteBase(THIEVES), paletteBase(GUARDS), paletteRows().length]).toEqual([20, 22, 24 + 6 + ACTOR_LOOKS.all.length + SUITS.all.length]);
    // Nobody else wears these parts, patches or shoes: every other team's row is as it was.
    for (const { look, skin } of paletteRows().slice(0, 24)) {
      if (look === THIEVES || look === GUARDS) continue;
      expect({ id: skin.id, own: skin.head < HEAD.Balaclava && skin.torso < TORSO.Sneak && skin.patch === undefined && skin.soft === undefined }).toEqual({ id: skin.id, own: true });
      expect({ id: look.id, plain: look.bearing === undefined && look.wears === undefined && look.rim === undefined }).toEqual({ id: look.id, plain: true });
    }
  });

  test("everything a look wears is there to draw: an item's model by its tag, or its own model; one light a look; every part of a known material", () => {
    for (const look of shipped(TEAM_LOOKS.all)) {
      const wears: readonly WornLook[] = look.wears ?? [];
      expect(wears.filter((w) => w.light).length).toBeLessThanOrEqual(look.id === "guards" || look.id === "thieves" ? 1 : 0);
      for (const w of wears) {
        if (w.tag !== undefined) {
          // Some item carries the tag, has a look, and its model is in the atlas.
          const items = shipped(ITEMS.all).filter((d) => d.tags.includes(w.tag!));
          expect({ look: look.id, tag: w.tag, items: items.length > 0 }).toEqual({ look: look.id, tag: w.tag, items: true });
          for (const d of items) expect({ item: d.id, model: MODELS.has(lookOf(d.id)?.model ?? "") }).toEqual({ item: d.id, model: true });
        } else if (w.model !== undefined) expect({ look: look.id, model: w.model, known: MODELS.has(w.model) }).toEqual({ look: look.id, model: w.model, known: true });
        else expect(w.light).toBe(true);
      }
    }
    // The torch: an item's worth of parts (it is held in a hand), every one of a material in the registry.
    const torch = MODELS.get("torch");
    expect(torch.parts.length).toBeLessThanOrEqual(ITEM_PARTS);
    for (const p of torch.parts) expect({ mat: p.mat, known: MATERIALS.has(p.mat) }).toEqual({ mat: p.mat, known: true });
    expect(torch.anchors?.muzzle).toBe(TORCH_LENS);
    // Its lens is lit by the draw's light channel.
    expect(torch.parts.some((p) => p.anim === "light" && p.mat === "light")).toBe(true);
    // The heist's tools: each has its look, its icon, its model; the two that are worked name how.
    for (const id of ["lockpick", "keys", "cuffs", "noise-maker"]) expect({ id, model: MODELS.has(ITEM_LOOKS.get(id).model), icon: ITEM_LOOKS.get(id).icon }).toEqual({ id, model: true, icon: id });
    expect(Object.keys(WORKS).sort()).toEqual(["cuff", "pick"]);
    // The statuses that pose the body.
    expect([STATUS_LOOKS.get("laden").body, STATUS_LOOKS.get("cuffed").body]).toEqual([
      { kind: "burden", weight: 1 },
      { kind: "bound", amount: 1 },
    ]);
  });

  test("what shows now: a sidearm at the belt unless it is in the hand, the torch in the hand while lit, a tin fewer for each one gone", () => {
    const item = (def: string, count = 1): ItemInstance => ({ uid: 1, def, count, mag: 0, reserve: 0, ammo: "", mode: 0, heat: 0, spin: 0, on: false, locked: false, regen: 0 });
    const guard = { items: [item("taser"), item("keys"), item("cuffs")], flashlight: true };
    const holster = GUARDS.wears!.find((w) => w.tag === "pistol")!;
    expect(wornNow(holster, guard, null)).toBe("taser");
    expect(wornNow(holster, guard, "taser")).toBeNull();
    expect(wornNow(holster, { ...guard, items: [item("keys")] }, null)).toBeNull();
    const [inHand, onBelt] = GUARDS.wears!.filter((w) => w.model === "torch");
    expect([wornNow(inHand!, guard, null), wornNow(onBelt!, guard, null)]).toEqual(["torch", null]);
    expect([wornNow(inHand!, { ...guard, flashlight: false }, null), wornNow(onBelt!, { ...guard, flashlight: false }, null)]).toEqual([null, "torch"]);
    expect([inHand!.on, inHand!.light, onBelt!.on]).toEqual(["handL", true, "belt"]);
    // Cuffs in the hand (the cuffing) are not at the belt too; keys always are.
    const cuffs = GUARDS.wears!.find((w) => w.tag === "cuffs")!;
    expect([wornNow(cuffs, guard, null), wornNow(cuffs, guard, "cuffs"), wornNow(GUARDS.wears!.find((w) => w.tag === "keys")!, guard, "cuffs")]).toEqual(["cuffs", null, "keys"]);
    // A thief's noise makers: three on the belt; two with one in the hand, or one thrown; none once they are gone.
    const tins = THIEVES.wears!.filter((w) => w.tag === "noise");
    expect(tins.map((w) => w.nth)).toEqual([1, 2, 3]);
    const shown = (count: number, hand: string | null): number => tins.filter((w) => wornNow(w, { items: [item("noise-maker", count)], flashlight: false }, hand) !== null).length;
    expect([shown(3, null), shown(3, "noise-maker"), shown(2, null), shown(1, "noise-maker"), shown(0, null)]).toEqual([3, 2, 2, 0, 0]);
    // His light is the head torch the body's shader draws: a place on the head, no model.
    const lamp = THIEVES.wears!.find((w) => w.light)!;
    expect([lamp.on, lamp.model, lamp.tag]).toEqual(["head", undefined, undefined]);
  });
});

describe("where hands work (client/renderers/work-points.ts)", () => {
  test("a safe's dial: on the face of its door, at the height it is drawn; a door's lock: under its handle, on the worker's side", () => {
    const out = { x: 0, y: 0, z: 0 };
    const look = SAFE_LOOKS.safe!;
    // A safe at (10, 10) facing west: its dial is west of it, past its door, a little to one side.
    const safe = { id: 7, kind: SAFE.id, x: 10, y: 10, z: 0, vx: 0, vy: 0, vz: 0, angle: Math.PI, owner: -1, team: -1, def: "safe", open: false, by: -1, openedAt: -1 };
    expect(workPoint(safe as never, 8.9, 10, out)).toBe(true);
    expect(out.x).toBeCloseTo(10 - look.dial.x * look.scale, 9);
    expect(out.y).toBeCloseTo(10 - look.dial.y * look.scale, 9);
    expect(out.z).toBeCloseTo(look.dial.z * look.scale, 9);
    expect(out.x).toBeLessThan(10 - 0.45);
    // A door at (5.5, 5.5) facing east: from the east its lock is on its east face, from the west on its west face.
    const door = { id: 8, kind: "door", x: 5.5, y: 5.5, angle: 0 };
    expect(workPoint(door as never, 6.6, 5.5, out)).toBe(true);
    const east = { ...out };
    expect(east.x).toBeGreaterThan(6);
    expect(east.z).toBeCloseTo(1, 9);
    workPoint(door as never, 4.4, 5.5, out);
    expect(out.x).toBeLessThan(5);
    expect(out.y).toBeCloseTo(east.y, 9);
    // The same spot the renderer hangs the handle at.
    expect(handleOf(door, 1, { x: 0, y: 0, z: 0 })).toEqual(east);
    // A kind with no spot of its own.
    expect(workPoint({ ...door, kind: "pickup" } as never, 0, 0, out)).toBe(false);
  });
});

/** A heist on its test map through the real Game: the thief (the player), a guard beside whom the test puts things. */
function heist() {
  const opts = optionsFromQuery(new URLSearchParams("mode=heist&map=test-heist"));
  const made = headlessGame({ ...opts, settings: { ...opts.settings, botsAi: false, fogOfWar: false } });
  // (The scene is set by hand: in the sim that is stepped, the server's — `game.sim` is the game's replica of it.)
  const sim = made.game.authority;
  const me = sim.soldier(made.game.localId)!;
  const guard = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Guards)!;
  const run = (seconds: number, forced: { buttons?: number; moveX?: number; moveY?: number } | null = null): void => {
    made.game.forced = forced;
    for (let i = 0; i < Math.round(seconds * 60); i++) made.game.advance(1 / 60, false);
    made.game.forced = null;
  };
  const frame = (): { draws: EntityDraw[]; lights: readonly { x: number; y: number; z: number }[] } => {
    made.game.advance(1 / 60);
    const view = made.renderer.frames.at(-1)!;
    return { draws: [...view.entities], lights: view.lights };
  };
  const drawsOf = (list: readonly EntityDraw[], model: string): EntityDraw[] => list.filter((d) => d.params[4] === modelRow(model));
  const put = (s: Soldier, x: number, y: number, aim: number): void => {
    made.game.teleport(x, y, s.id);
    s.aim = aim;
  };
  return { ...made, sim, me, guard, run, frame, drawsOf, put };
}

/** A body-space point of a pose in the world. */
const world = (p: { x: number; y: number; z: number }): { x: number; y: number; z: number } => ({ x: p.x * DRAW_SCALE.xy, y: p.y * DRAW_SCALE.xy, z: p.z * DRAW_SCALE.z });

describe("the heist's characters through the real Game", () => {
  test("a calm guard: his sidearm at the belt, his torch in the off hand, and the beam's origin on its lens", () => {
    const h = heist();
    h.put(h.guard, h.me.x + 2, h.me.y, 0);
    h.run(1.5);
    expect(h.guard.flashlight).toBe(true);
    const pose = livePose(h.guard.id)!;
    expect(pose.weapon.id).toBeNull();
    const { draws, lights } = h.frame();
    // His kit: the torch in the hand, the taser holstered, the keys, the cuffs — and the thief's three tins.
    const near = (d: EntityDraw, s: Soldier): boolean => Math.hypot(d.params[0]! - s.x, d.params[1]! - s.y) < 0.6;
    expect(["torch", "taser", "keys", "cuffs"].map((m) => h.drawsOf(draws, m).filter((d) => near(d, h.guard)).length)).toEqual([1, 1, 1, 1]);
    expect(h.drawsOf(draws, "noise-maker").filter((d) => near(d, h.me)).length).toBe(3);
    // The torch is at his off hand, pointing where he faces, its lens lit (the model's light channel).
    const torch = h.drawsOf(draws, "torch")[0]!;
    const hand = world(pose.handL);
    expect(Math.hypot(torch.params[0]! - hand.x, torch.params[1]! - hand.y)).toBeLessThan(0.05);
    expect(torch.params[3]).toBeCloseTo(pose.aim, 5);
    expect(torch.params[9]).toBe(1);
    // The light: at the lens — the torch's place, its length ahead along its facing —, not out where a gun's muzzle would be.
    const scale = torch.params[7]!;
    const lens = { x: torch.params[0]! + Math.cos(pose.aim) * TORCH_LENS * scale, y: torch.params[1]! + Math.sin(pose.aim) * TORCH_LENS * scale, z: torch.params[2]! };
    const beam = lights.reduce((best, l) => (dist(l, lens) < dist(best, lens) ? l : best));
    expect(dist(beam, lens)).toBeLessThan(0.02);
    // Alarmed: the taser comes out of the holster into his hand; nothing is left at the belt but the keys and the cuffs.
    h.guard.alert = ALERT.Alarmed;
    h.run(1);
    expect(livePose(h.guard.id)!.weapon.id).toBe("taser");
    const out = h.frame().draws;
    expect(["torch", "taser", "keys", "cuffs"].map((m) => h.drawsOf(out, m).filter((d) => near(d, h.guard)).length)).toEqual([1, 0, 1, 1]);
  }, 20_000);

  test("a thief's light is his head torch: the beam starts at his brow and goes where his head looks", () => {
    const h = heist();
    h.put(h.guard, 30, 20, 0);
    h.run(0.1, { buttons: BUTTON.Flashlight });
    h.run(0.4);
    expect(h.me.flashlight).toBe(true);
    const pose = livePose(h.me.id)!;
    const head = world(pose.head);
    const { lights } = h.frame();
    const beam = lights.reduce((best, l) => (dist(l, head) < dist(best, head) ? l : best));
    // At the brow: a hand's width ahead of the head's middle, at its height.
    expect(Math.hypot(beam.x - head.x, beam.y - head.y)).toBeLessThan(0.2);
    expect(Math.abs(beam.z - head.z)).toBeLessThan(0.1);
    expect((beam.x - head.x) * Math.cos(pose.headYaw) + (beam.y - head.y) * Math.sin(pose.headYaw)).toBeGreaterThan(0.1);
  }, 20_000);

  test("the safe picked on a knee, the pick's tip on its dial; the bag swung up onto the back, the off hand on its strap; put down again", () => {
    const h = heist();
    h.put(h.guard, 5, 20, 0);
    h.put(h.me, HEIST_SPOTS.atSafe.x, HEIST_SPOTS.atSafe.y, 0.6);
    // The player aims past the safe, off to its side (the cursor's point).
    h.game.aimOverride = { x: HEIST_SPOTS.atSafe.x + 4, y: HEIST_SPOTS.atSafe.y + 2.7 };
    h.run(0.4);
    const standing = livePose(h.me.id)!.pelvis.z;
    h.run(1.5, { buttons: BUTTON.Use });
    const safe = h.sim.world.all(SAFE)[0]!;
    const dial = { x: 0, y: 0, z: 0 };
    workPoint(safe, h.me.x, h.me.y, dial);
    // What the soldiers system tells his rig, and what the rig makes of it.
    const st = stepBodyState(h.sim, h.me, bodyState(), undefined);
    expect(st.bearing).toBe(BEARINGS.prowler);
    expect(st.work).toMatchObject({ style: "pick", tool: "lockpick" });
    expect(dist(world(st.work!), dial)).toBeLessThan(1e-6);
    h.game.forced = { buttons: BUTTON.Use };
    h.game.advance(1 / 60, false);
    const pose = livePose(h.me.id)!;
    expect(pose.weapon.id).toBe("lockpick");
    expect(pose.pelvis.z).toBeLessThan(standing - 0.35);
    const reach = ITEM_LOOKS.get("lockpick").model === "lockpick" ? MODELS.get("lockpick").anchors!.muzzle : 0;
    const tip = world({ x: pose.weapon.origin.x + Math.cos(pose.weapon.yaw) * reach, y: pose.weapon.origin.y + Math.sin(pose.weapon.yaw) * reach, z: pose.weapon.origin.z });
    expect(dist(tip, dial)).toBeLessThan(0.04);
    // The body faces the dial; the head still looks a way toward where the player aims.
    expect(Math.abs(pose.aim - Math.atan2(dial.y - h.me.y, dial.x - h.me.x))).toBeLessThan(0.03);
    expect(pose.headYaw).toBeGreaterThan(pose.aim + 0.1);
    // The lock gives; the bag is in its mouth; E takes it up.
    h.run(7, { buttons: BUTTON.Use });
    expect(safe.open).toBe(true);
    h.run(1.2);
    expect(livePose(h.me.id)!.pelvis.z).toBeCloseTo(standing, 1);
    const bag = h.sim.world.all(LOOT)[0]!;
    const lay = { x: bag.x, y: bag.y, z: bag.z };
    h.run(1 / 60, { buttons: BUTTON.Use });
    expect(bag.carrier).toBe(h.me.id);
    // His rig is cued with where it lay; the bag leaves its place on a swing — rising, then on the back.
    h.run(2 / 60);
    const cue = cueOf(h.me.id)!;
    expect(cue.style).toBe("lift");
    expect(Math.hypot(cue.x * DRAW_SCALE.xy - lay.x, cue.y * DRAW_SCALE.xy - lay.y)).toBeLessThan(1e-6);
    const heights: number[] = [];
    for (let i = 0; i < Math.round((CUES.lift.time + 0.2) * 60); i++) heights.push(h.drawsOf(h.frame().draws, "loot-bag")[0]!.params[2]!);
    expect(heights[0]).toBeLessThan(0.3);
    expect(Math.max(...heights)).toBeGreaterThan(1);
    for (let i = 1; i < heights.length; i++) expect(Math.abs(heights[i]! - heights[i - 1]!)).toBeLessThan(0.12);
    const laden = livePose(h.me.id)!;
    expect(burdenOf(h.me)).toBe(1);
    expect(dist(laden.handL, laden.shoulderL)).toBeLessThan(0.26);
    expect(LOOT_LOOKS["loot-bag"]).toBeDefined();
    // Put down (G): it swings off the back to the floor ahead; his hands go down with it, and come back empty.
    h.run(1 / 60, { buttons: BUTTON.Drop });
    h.run(2 / 60);
    expect(bag.carrier).toBe(-1);
    expect(cueOf(h.me.id)!.style).toBe("put");
    h.run(CUES.put.time + 0.6);
    expect(h.drawsOf(h.frame().draws, "loot-bag")[0]!.params[2]).toBe(0);
    expect(burdenOf(h.me)).toBe(0);
    expect(livePose(h.me.id)!.handL.z).toBeLessThan(1);
    // Taken up and dropped again before it is on his back, then caught up again before it lies: the bag goes on from
    // where it is each time, and so does he — neither jumps.
    const path: { bag: number; head: { x: number; y: number; z: number } }[] = [];
    const watch = (frames: number): void => {
      for (let i = 0; i < frames; i++) {
        const draws = h.frame().draws;
        const head = livePose(h.me.id)!.head;
        path.push({ bag: h.drawsOf(draws, "loot-bag")[0]!.params[2]!, head: { x: head.x, y: head.y, z: head.z } });
      }
    };
    watch(4);
    h.run(1 / 60, { buttons: BUTTON.Use });
    watch(22);
    expect(bag.carrier).toBe(h.me.id);
    h.run(1 / 60, { buttons: BUTTON.Drop });
    watch(14);
    expect(bag.carrier).toBe(-1);
    h.run(1 / 60, { buttons: BUTTON.Use });
    watch(70);
    expect(bag.carrier).toBe(h.me.id);
    for (let i = 1; i < path.length; i++) {
      expect({ i, bag: Math.abs(path[i]!.bag - path[i - 1]!.bag) < 0.14 }).toEqual({ i, bag: true });
      expect({ i, head: dist(path[i]!.head, path[i - 1]!.head) < 0.14 }).toEqual({ i, head: true });
    }
    expect(Math.max(...path.map((p) => p.bag))).toBeGreaterThan(1);
  }, 20_000);

  test("tased and cuffed: the thief turned his back to the guard, who is down at the wrists he cuffs; the arms drawn back as the cuffs go on, then bound — the cuffs between the hands", () => {
    const h = heist();
    h.put(h.me, 12.5, 14.5, 0);
    h.run(0.3);
    applyStatus(h.sim, h.me, "stunned", 1, { source: "taser", by: h.guard.id, hold: 3 });
    // The guard comes at him from the front, a little to his left: the worst side to cuff a man from.
    h.put(h.guard, 13.5, 14.2, Math.PI - 0.3);
    h.run(0.4);
    expect(boundOf(h.me)).toBe(0);
    const facedAsHeAims = livePose(h.me.id)!.aim;
    h.game.puppets.set(h.guard.id, { buttons: BUTTON.Use });
    h.run(1.2);
    expect(h.guard.busy?.what).toBe("restrain");
    // Who is being bound, how far, and from which side: the sim's own query of whom the cuffs are going on.
    const bound = restraints(h.sim, new Map());
    expect([...bound.keys()]).toEqual([h.me.id]);
    expect(bound.get(h.me.id)!.progress).toBeGreaterThan(0.4);
    const away = Math.atan2(h.me.y - h.guard.y, h.me.x - h.guard.x);
    expect(bound.get(h.me.id)!.facing).toBeCloseTo(away, 9);
    // He has been turned round: his back is to the guard now, though he aims where he did.
    const off = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    expect(off(livePose(h.me.id)!.aim, away)).toBeLessThan(0.05);
    expect(off(facedAsHeAims, away)).toBeGreaterThan(2.5);
    expect(off(h.me.aim, facedAsHeAims)).toBeLessThan(1e-9);
    const g = stepBodyState(h.sim, h.guard, bodyState(), undefined);
    expect(g.work).toMatchObject({ style: "cuff", tool: "cuffs" });
    const guard = livePose(h.guard.id)!;
    const thief = livePose(h.me.id)!;
    const wrists = { x: (thief.handL.x + thief.handR.x) / 2, y: (thief.handL.y + thief.handR.y) / 2, z: (thief.handL.z + thief.handR.z) / 2 };
    // The guard: on a knee, the cuffs in his hand at the wrists (his taser back at the belt meanwhile).
    expect(guard.weapon.id).toBe("cuffs");
    expect(guard.pelvis.z).toBeLessThan(0.7);
    expect(dist(guard.handR, wrists)).toBeLessThan(0.08);
    // The thief's arms are on their way behind him.
    const behind = (p: { x: number; y: number }): number => (p.x - thief.pelvis.x) * Math.cos(thief.aim) + (p.y - thief.pelvis.y) * Math.sin(thief.aim);
    expect(behind(wrists)).toBeLessThan(0.1);
    // His torch is not in the way of the work: held out to the side, turned onto the wrists — they are in the middle
    // of its beam, which still starts at its lens.
    const working = h.frame();
    const torch = h.drawsOf(working.draws, "torch").filter((d) => Math.hypot(d.params[0]! - h.guard.x, d.params[1]! - h.guard.y) < 0.8)[0]!;
    const at = world(wrists);
    expect(Math.hypot(torch.params[0]! - at.x, torch.params[1]! - at.y)).toBeGreaterThan(0.3);
    const onto = Math.atan2(at.y - torch.params[1]!, at.x - torch.params[0]!);
    expect(Math.abs(Math.atan2(Math.sin(torch.params[3]! - onto), Math.cos(torch.params[3]! - onto)))).toBeLessThan(0.1);
    const lens = { x: torch.params[0]! + Math.cos(torch.params[3]!) * TORCH_LENS * torch.params[7]!, y: torch.params[1]! + Math.sin(torch.params[3]!) * TORCH_LENS * torch.params[7]!, z: torch.params[2]! };
    expect(dist(working.lights.reduce((best, l) => (dist(l, lens) < dist(best, lens) ? l : best)), lens)).toBeLessThan(0.02);
    h.run(1.2);
    h.game.puppets.delete(h.guard.id);
    expect(boundOf(h.me)).toBe(1);
    // Locked on: the cuffs are on the wrists and no longer in the guard's hand — one pair is drawn there, not two.
    expect(livePose(h.guard.id)!.weapon.id).not.toBe("cuffs");
    h.run(1.5);
    const caught = livePose(h.me.id)!;
    expect(caught.pelvis.z).toBeCloseTo(BOUND_POSE.height, 1);
    expect(caught.kneeL.z).toBeLessThan(0.12);
    expect(caught.kneeR.z).toBeLessThan(0.12);
    expect((caught.handL.x - caught.pelvis.x) * Math.cos(caught.aim) + (caught.handL.y - caught.pelvis.y) * Math.sin(caught.aim)).toBeLessThan(-0.1);
    // The cuffs are drawn between his two hands, across his back.
    const cuffs = h.drawsOf(h.frame().draws, "cuffs").filter((d) => Math.hypot(d.params[0]! - h.me.x, d.params[1]! - h.me.y) < 0.5);
    expect(cuffs).toHaveLength(1);
    const now = livePose(h.me.id)!;
    const mid = world({ x: (now.handL.x + now.handR.x) / 2, y: (now.handL.y + now.handR.y) / 2, z: (now.handL.z + now.handR.z) / 2 });
    expect(Math.hypot(cuffs[0]!.params[0]! - mid.x, cuffs[0]!.params[1]! - mid.y)).toBeLessThan(0.02);
  }, 20_000);
});
