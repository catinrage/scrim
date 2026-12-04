/**
 * Who sees what, in scripted scenes (docs/plan M7.7): what a server sends a player — the state it may have, the
 * events — through smoke, in the dark with and without a lamp, past a shut door, through a scope, from a drone.
 * (The rule itself, piece by piece: tests/sim-perception-player.test.ts; whole matches: tests/interest-matches.test.ts.)
 */
import { describe, expect, test } from "bun:test";
import { ANNEX, TEST_ANNEX } from "../src/maps/test-annex";
import { debugAction } from "../src/sim/debug-ops";
import { doorAt, openDoor } from "../src/sim/doors/door";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { ARCADE, droneSim, launchKit, pilotAt, WALL_X } from "./drone-fixtures";
import { bodyGroups, BY_LIGHT, LIGHT, lightShows } from "../src/sim/interest";
import { Visibility } from "../src/client/visibility";
import { playerView, viewSeesSoldier, WHITEOUT } from "../src/sim/perception/player";
import { EAST, got, inFrame, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { BUTTON } from "../src/sim/command";
import { addAt, arm, cmd, setRules } from "./sim-fixtures";
import { addCloud } from "./world-fixtures";

const yard = (): Sim => new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
/** West of the tall wall, in plain sight of WEST. */
const NEAR_FOE = { x: 21.5, y: 15.5 } as const;

describe("smoke", () => {
  test("an enemy behind a dense cloud is not sent; its shot is heard, not seen; goggles that see heat bring it back", () => {
    const sim = yard();
    const me = addAt(sim, 10.5, 28.5, { team: 0 });
    const foe = addAt(sim, 22.5, 28.5, { team: 1 });
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeDefined();
    addCloud(sim, { x: 16.5, y: 28.5, age: 6, duration: 30, radius: 3.5, carves: [] });
    sim.emit("shot", { soldierId: foe.id, weapon: "carbine", x: 22, y: 28.5, z: 1.2, angle: Math.PI, burst: 0, mag: 20 });
    served.step();
    const f = served.frame(me.id);
    expect(inFrame(f, foe.id)).toBeUndefined();
    expect(got(f, "shot")).toEqual([]);
    expect(got(f, "sound")).toMatchObject([{ of: "shot", by: -1, item: "carbine" }]);
    // The cloud itself is in sight, and in its state: its own fog needs it.
    expect(f.state.entities.some((e) => e.kind === "area")).toBe(true);
    const uid = sim.dispatch(debugAction("kit.stow", me.id, "thermal")) as number;
    me.items.find((it) => it.uid === uid)!.on = true;
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toMatchObject({ x: foe.x, y: foe.y });
  });
});

describe("the dark", () => {
  test("on a dark night an unlit enemy past the dark-sight range is not sent — under a lamp it is, until the lamp goes out", () => {
    const sim = yard();
    setRules(sim, { gloom: 1 });
    const me = addAt(sim, 45.5, 16.5, { team: 0 });
    const dark = addAt(sim, 36.5, 16.5, { team: 1 });
    const pooled = addAt(sim, 45.5, 7.5, { team: 1 });
    const served = serve(sim, [me.id]);
    served.step();
    expect([pooled.lit, dark.lit]).toEqual([true, false]);
    let f = served.frame(me.id);
    expect([!!inFrame(f, pooled.id), !!inFrame(f, dark.id)]).toEqual([true, false]);
    sim.state.lamps[0] = 1;
    served.step();
    served.step();
    f = served.frame(me.id);
    expect([!!inFrame(f, pooled.id), !!inFrame(f, dark.id)]).toEqual([false, false]);
    // The player saw the lamp go out: its state has it dark.
    expect(f.state.lamps[0]).toBe(1);
    // Its own torch on it: lit, and sent.
    dark.flashlight = true;
    served.step();
    expect(inFrame(served.frame(me.id), dark.id)).toBeDefined();
  });
});

describe("light", () => {
  test("an enemy out of sight is known by its torch's light on my screen — the light can be drawn, and nothing it does is seen", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "dm" });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, aim: 0 });
    // Behind the tall wall, ten metres off: on my screen, out of my sight.
    const foe = addAt(sim, EAST.x, EAST.y, { team: 0, aim: Math.PI / 2 });
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
    foe.flashlight = true;
    served.step();
    const view = served.view(me.id);
    expect(viewSeesSoldier(sim, view, foe)).toBe(false);
    expect(lightShows(sim, view, foe)).toBe(true);
    expect(bodyGroups(sim, view, null, foe) & BY_LIGHT).toBe(BY_LIGHT);
    expect(inFrame(served.frame(me.id), foe.id)).toMatchObject({ x: foe.x, y: foe.y, aim: foe.aim, flashlight: true });
    // What it does is not seen with it: out of sight, it is its sound.
    sim.emit("dryfire", { soldierId: foe.id, weapon: "carbine" });
    sim.emit("scope", { soldierId: foe.id, level: 1 });
    served.step();
    expect(got(served.frame(me.id), "dryfire")).toEqual([]);
    expect(got(served.frame(me.id), "scope")).toEqual([]);
    expect(got(served.frame(me.id), "heard")).toMatchObject([{ of: "dryfire", event: { soldierId: foe.id } }]);
    // Its torch off: nothing of it reaches me.
    foe.flashlight = false;
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
  });

  test("off my screen it is known where its beam reaches onto it — and by nothing where it points away, or stops at a wall", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "dm" });
    // In the open south of the walls; my screen ends some nineteen metres east of me.
    const me = addAt(sim, 12.5, 28.5, { team: 0, aim: Math.PI });
    const foe = addAt(sim, 40.5, 28.5, { team: 0, aim: Math.PI });
    foe.flashlight = true;
    const served = serve(sim, [me.id]);
    served.step();
    const screen = served.view(me.id).eyes[0]!.screen;
    expect(foe.x - (screen.x + screen.halfWidth)).toBeGreaterThan(5);
    // Pointing at me: the end of its beam lies on my screen.
    expect(inFrame(served.frame(me.id), foe.id)).toBeDefined();
    // Pointing away: nothing of its light is on my screen.
    foe.aim = 0;
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
    // A flash whole on my screen: no light is before me either.
    foe.aim = Math.PI;
    me.status.push({ id: "blinded", amount: 1, hold: 5, source: "flash", by: -1, pulse: 0, carry: 0 });
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
    expect(LIGHT.through).toBe(false);
  });

  test("a flare burning out of sight is known by the light it throws on my screen; a thing that throws no light is not", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "dm" });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, aim: 0 });
    const served = serve(sim, [me.id]);
    served.step();
    // Both just behind the wall, their own discs hidden by it.
    const flare = addCloud(sim, { def: "flare", x: 26.5, y: 18.5, age: 1, duration: 30 });
    const gas = addCloud(sim, { def: "gas", x: 26.5, y: 14.5, age: 0.05, duration: 30 });
    served.step();
    const things = served.frame(me.id).state.entities.map((e) => e.id);
    expect(things).toContain(flare.id);
    expect(things).not.toContain(gas.id);
  });
});

describe("a flash", () => {
  test("while the whiteout is whole the player is sent nobody its own eyes would see, and no place — it hears; a partial flash hides nothing", () => {
    const sim = yard();
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, aim: 0 });
    const foe = addAt(sim, NEAR_FOE.x, NEAR_FOE.y, { team: 1 });
    // (My friend stands far off, the enemy off its screen: its eyes do not show me the one beside me.)
    const mate = addAt(sim, 45.5, 30.5, { team: 0, aim: 0 });
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeDefined();
    const flash = (amount: number): void => {
      me.status = me.status.filter((st) => st.id !== "blinded");
      me.status.push({ id: "blinded", amount, hold: 5, source: "flash", by: -1, pulse: 0, carry: 0 });
    };
    flash(1);
    expect(playerView(sim, me.id).blind).toBe(true);
    sim.emit("shot", { soldierId: foe.id, weapon: "carbine", x: foe.x - 0.6, y: foe.y, z: 1.2, angle: Math.PI, burst: 0, mag: 20 });
    sim.emit("explode", { grenadeId: 7, ownerId: foe.id, x: foe.x, y: foe.y + 1, z: 0, radius: 6 });
    served.step();
    const f = served.frame(me.id);
    // Its own body and its friend's it always knows; the one in front of its eyes, not now.
    expect(f.state.soldiers.map((s) => s.id)).toEqual([me.id, mate.id]);
    expect(got(f, "shot")).toEqual([]);
    expect(got(f, "explode")).toEqual([]);
    expect(got(f, "sound")).toMatchObject([{ of: "shot", by: -1 }]);
    expect(got(f, "heard")).toMatchObject([{ of: "explode" }]);
    // The client's own fog asks the same rule: nothing shows.
    const fog = new Visibility();
    fog.update(sim, me.id);
    expect([fog.canSeeSoldier(foe.x, foe.y, undefined, foe.id), fog.canSee(foe.x, foe.y, 1)]).toEqual([false, false]);
    // A partial flash — the picture washed, still seen — hides nothing; nor does the whole one once it has thinned.
    flash(0.6);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeDefined();
    fog.update(sim, me.id);
    expect(fog.canSeeSoldier(foe.x, foe.y, undefined, foe.id)).toBe(true);
    expect(WHITEOUT).toBe(0.95);
  });
});

describe("a shut door", () => {
  test("who stands behind it is not sent; opened, they are", () => {
    const sim = new Sim(parseMap(TEST_ANNEX), { seed: 3, rules: { botsAi: false } });
    const me = addAt(sim, ANNEX.porchWood.x, ANNEX.porchWood.y + 1, { team: 0 });
    const inside = addAt(sim, ANNEX.inside.x, ANNEX.inside.y - 1, { team: 1 });
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), inside.id)).toBeUndefined();
    openDoor(sim, inside, doorAt(sim, ANNEX.woodDoor.tx, ANNEX.woodDoor.ty)!);
    served.step();
    const f = served.frame(me.id);
    expect(inFrame(f, inside.id)).toMatchObject({ x: inside.x, y: inside.y });
    // It saw the door open: the door's own word of it, and who opened it.
    expect(got(f, "door")).toMatchObject([{ what: "open", soldierId: inside.id }]);
  });
});

describe("a scope", () => {
  test("pushes what is sent along the aim: a far enemy ahead comes, a near one behind goes", () => {
    // (Each for itself: with a team's shared sight, its soldier's own eyes — the radar's — would still tell of the one behind.)
    const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "dm" });
    const me = addAt(sim, 10.5, 3.5, { team: 0, aim: 0 });
    arm(sim, me, "longshot");
    const ahead = addAt(sim, 40.5, 3.5, { team: 0 });
    const behind = addAt(sim, 2.5, 3.5, { team: 0 });
    const served = serve(sim, [me.id]);
    served.step();
    let f = served.frame(me.id);
    expect([!!inFrame(f, ahead.id), !!inFrame(f, behind.id)]).toEqual([false, true]);
    // Alt, twice: the scope's second level.
    served.run(4, (i) => new Map([[me.id, cmd({ aimAngle: 0, aimDist: 20, buttons: i % 2 === 0 ? BUTTON.Alt : 0 })]]));
    expect(me.scope).toBe(2);
    f = served.frame(me.id);
    expect([!!inFrame(f, ahead.id), !!inFrame(f, behind.id)]).toEqual([true, false]);
    // What it is told of its own scope, it is told; nobody else's eyes are on it.
    expect(got(served.frame(me.id), "scope").length + 1).toBeGreaterThan(0);
  });
});

describe("a drone", () => {
  test("its pilot is sent what its camera sees — not who stands under a roof, nor who stands by the pilot's own body", () => {
    const sim = droneSim({ rules: { botsAi: false }, mode: "dm" });
    // The pilot in the field's north; its drone over the arcade in the south, 36 m off: in its radio's reach, and the
    // pilot's own place off its screen.
    const pilot = pilotAt(sim, WALL_X - 4.5, 6.5);
    const drone = launchKit(sim, pilot);
    Object.assign(drone, { x: ARCADE.x1 + 3.5, y: ARCADE.y0 + 3, z: 10, mode: "fly" });
    const roofed = addAt(sim, ARCADE.x0 + 3.5, ARCADE.y0 + 3, { team: 0 });
    const open = addAt(sim, ARCADE.x1 + 3.5, ARCADE.y0 - 3, { team: 0 });
    // Beside the pilot, where its own eyes would have seen.
    const beside = addAt(sim, WALL_X - 7.5, 6.5, { team: 0 });
    const served = serve(sim, [pilot.id]);
    served.step();
    Object.assign(drone, { x: ARCADE.x1 + 3.5, y: ARCADE.y0 + 3, z: 10, mode: "fly" });
    served.step();
    const f = served.frame(pilot.id);
    expect([!!inFrame(f, open.id), !!inFrame(f, roofed.id), !!inFrame(f, beside.id)]).toEqual([true, false, false]);
    // Its own drone, whole: the battery its pilot reads.
    const mine = f.state.entities.find((e) => e.id === drone.id) as unknown as { battery: number };
    expect(mine.battery).toBe(drone.battery);
  });
});
