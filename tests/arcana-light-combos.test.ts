/**
 * Arcana, batch 4 — light and shadow, against each other (sim/content/arcana/light.ts): the four are one system.
 * Darkness hides, and hides a veil's wearer completely; the two lights — the Sunlance's column and the Will-o'-Wisp's
 * orb — undo both. And what the other tracks built obeys the same rules: a Floodlight Tower's light is swallowed by
 * the darkness as a lamp's is, and a device's eye (a sentry's) sees neither into it nor through a veil.
 */
import { describe, expect, test } from "bun:test";
import { areaExtent } from "../src/sim/areas/area";
import { inDark } from "../src/sim/areas/swallow";
import { visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { DUSK, NIGHTVEIL, SUNBEAM, SUNLANCE, WILL_O_WISP, WISP_GLOW, WISP_HOMING } from "../src/sim/content/arcana/light";
import { statusOf } from "../src/sim/damage/status";
import { canSee } from "../src/sim/perception";
import { viewerSees, type Viewer } from "../src/sim/perception/viewer";
import { homingTarget } from "../src/sim/projectiles/homing";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { teamSees } from "../src/sim/team-sight";
import { DAY, LANTERN, MOONLESS, at, lightYard, throwAt, ticks, wear } from "./arcana-light-fixtures";
import { buildSim, builder, putUp } from "./build-fixtures";
import { addAt, arm, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { addCloud, areas } from "./world-fixtures";

const VEIL = NIGHTVEIL.id;
const LANCE = SUNLANCE.id;
const WISP = WILL_O_WISP.id;
const DARK = DUSK.id;

/** A sphere of darkness put down whole (3 s old). */
const darkAt = (sim: Sim, x: number, y: number) => addCloud(sim, { def: DARK, x, y, age: 3 });

/** `seconds` with the soldiers `crouched` kept down (and soldier `fires` holding Fire at its aim, when given). */
function hold(sim: Sim, seconds: number, crouched: readonly Soldier[], fires?: { s: Soldier; aim: number; dist: number }): Logged[] {
  return runTicks(sim, ticks(seconds), () => {
    const m = new Map(crouched.map((s) => [s.id, cmd({ aimAngle: s.aim, buttons: BUTTON.Crouch })]));
    if (fires) m.set(fires.s.id, cmd({ aimAngle: fires.aim, aimDist: fires.dist, buttons: BUTTON.Fire }));
    return m;
  });
}

const burning = (s: Soldier): boolean => (statusOf(s, "burning")?.amount ?? 0) > 0;
const spotted = (s: Soldier): boolean => (statusOf(s, "spotted")?.amount ?? 0) > 0;
const glows = (s: Soldier): boolean => (statusOf(s, WISP_GLOW.id)?.amount ?? 0) > 0;

describe("the Dusk Lantern hides a Nightveil wearer completely", () => {
  test("in the darkness the veil gathers by day, no light breaks it, and eyes that see heat see the others in it — not the wearer", () => {
    const sim = lightYard(DAY);
    // The darkness lies over the yard's lantern: its pool would break a veil (tests/arcana-nightveil.test.ts).
    darkAt(sim, LANTERN.x, 5);
    const wearer = at(sim, 7.5, 5.6, 0);
    wear(sim, wearer, VEIL);
    const bare = at(sim, 8.7, 5.3, 0);
    // An enemy with a torch on it from 9 m east, and one that sees heat beside it.
    const torch = at(sim, 16.5, 5.6, 1, { aim: Math.PI });
    torch.flashlight = true;
    const thermal = at(sim, 16.5, 4.4, 1, { aim: Math.PI });
    wear(sim, thermal, "thermal");
    const log = hold(sim, 1.6, [wearer]);
    // By day, under a lamp, in a beam: in the darkness its exposure is 0 and its veil whole.
    expect([wearer.lit, wearer.exposure, wearer.veil]).toEqual([false, 0, 1]);
    expect(of(log, "veil").map((e) => [e.soldierId, e.on])).toEqual([[wearer.id, true]]);
    // Nobody outside sees into it; the eyes that see heat see the bare one in it — and not the wearer.
    expect([canSee(sim, torch, wearer), canSee(sim, torch, bare)]).toEqual([false, false]);
    expect([canSee(sim, thermal, bare), canSee(sim, thermal, wearer)]).toEqual([true, false]);
    // In it, at arm's length (1.3 m: inside the veil's own reach): still unseen — the darkness hides what the veil
    // would let be made out; only heat this near finds it.
    const beside = at(sim, 8.6, 6.3, 1, { aim: Math.PI });
    hold(sim, 0.1, [wearer]);
    expect(Math.hypot(beside.x - wearer.x, beside.y - wearer.y)).toBeLessThan(NIGHTVEIL.worn!.passive.veil!.within);
    expect(canSee(sim, beside, wearer)).toBe(false);
    wear(sim, beside, "thermal");
    hold(sim, 0.1, [wearer]);
    expect(canSee(sim, beside, wearer)).toBe(true);
    // The darkness gone, the lamp and the beam find it at once: the veil breaks.
    for (const a of areas(sim)) a.age = a.duration;
    const end = hold(sim, 0.3, [wearer]);
    expect(of(end, "veil").map((e) => [e.on, e.why])).toEqual([[false, "light"]]);
    expect(wearer.veil).toBe(0);
  });
});

describe("the Sunlance undoes both", () => {
  test("the darkness: its column is not swallowed — it burns a hole where it stands, shows what stood hidden there, and ends the sphere", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 14.5, 5.5, 0);
    arm(sim, me, LANCE);
    const dark = darkAt(sim, 27.5, 5.5);
    const hidden = at(sim, 27.9, 5.9, 1);
    const watcher = at(sim, 27.5, 12.2, 0, { aim: -Math.PI / 2 });
    hidden.flashlight = true;
    runTicks(sim, 3);
    // In the darkness, its torch on: unlit, unseen, exposure 0.
    expect([hidden.lit, hidden.exposure, canSee(sim, watcher, hidden)]).toEqual([false, 0, false]);
    const ends: string[] = [];
    sim.events.on("areaEnd", (e) => ends.push(`${e.def} ${e.reason}`));
    const sears: number[] = [];
    sim.events.on("sear", (e) => sears.push(e.areaId));
    // The column called down on its heart.
    hold(sim, 1.1, [], { s: me, aim: 0, dist: 13 });
    expect(sears.length).toBeGreaterThan(1);
    expect(sears.every((id) => id === dark.id)).toBe(true);
    expect(dark.strength).toBeLessThan(0.9);
    // Where it stands the darkness is open: what stood hidden there is in the light — lit, burning, spotted, seen.
    expect(inDark(sim, hidden.x, hidden.y)).toBe(false);
    expect([hidden.lit, hidden.exposure, burning(hidden), spotted(hidden)]).toEqual([true, 1, true, true]);
    expect(teamSees(sim.state, 0, hidden.id)).toBe(true);
    // Held on its heart, it is the end of it within two and a half seconds of the call.
    hold(sim, 1.4, [], { s: me, aim: 0, dist: 13 });
    expect(ends).toEqual([`${DARK} burnt`]);
    expect(areas(sim).map((a) => a.def)).toEqual([SUNBEAM.id]);
  });

  test("the veil: its light falls on the wearer from 5 m off and the veil breaks; dragged onto it, it burns and is spotted", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 14.5, 3.5, 0);
    arm(sim, me, LANCE);
    const wearer = at(sim, 27.5, 8.5, 1);
    wear(sim, wearer, VEIL);
    // A bot of the lance's side 4 m from the wearer, facing it: inside the night's sight, outside the veil's reach.
    const bot = at(sim, 31.5, 8.5, 0, { isBot: true, aim: Math.PI });
    hold(sim, 1.6, [wearer]);
    expect(wearer.veil).toBe(1);
    expect([canSee(sim, bot, wearer), visibleEnemy(sim, bot)]).toEqual([false, null]);
    // The column called down 5 m north of it: a searchlight.
    const log = hold(sim, 1.2, [wearer], { s: me, aim: 0, dist: 13 });
    expect(of(log, "veil").map((e) => [e.soldierId, e.on, e.why])).toEqual([[wearer.id, false, "light"]]);
    expect([wearer.veil, wearer.lit, wearer.exposure]).toEqual([0, true, 1]);
    expect([canSee(sim, bot, wearer), visibleEnemy(sim, bot)?.id]).toEqual([true, wearer.id]);
    expect([burning(wearer), spotted(wearer)]).toEqual([false, false]);
    // Dragged south onto it (2.4 m/s: 5 m in a little over two seconds).
    hold(sim, 2.3, [wearer], { s: me, aim: Math.atan2(5, 13), dist: Math.hypot(5, 13) });
    expect([burning(wearer), spotted(wearer), wearer.veil]).toEqual([true, true, 0]);
  });
});

describe("the Will-o'-Wisp undoes both", () => {
  test("the veil: the orb does not find a veiled body past its reach — but over its head, it is lit, seen, and cannot veil again while it hangs", () => {
    const sim = lightYard(DAY);
    // The wearer crouched under the roofed strip (no light there: its veil gathers by day); the thrower in the open
    // east of it, a bot of its side beside it.
    const wearer = at(sim, 20.5, 10.5, 1);
    wear(sim, wearer, VEIL);
    const me = at(sim, 27.5, 10.5, 0, { aim: Math.PI });
    const bot = at(sim, 27.5, 11.6, 0, { isBot: true, aim: Math.PI });
    hold(sim, 1.6, [wearer]);
    expect(wearer.veil).toBe(1);
    expect([canSee(sim, me, wearer), visibleEnemy(sim, bot)]).toEqual([false, null]);
    const all: Logged[] = [];
    const run = (seconds: number): void => void all.push(...hold(sim, seconds, [wearer]));
    // (The throw, the wearer kept down through it.)
    arm(sim, me, WISP);
    const down = (fire: boolean) => new Map([[wearer.id, cmd({ aimAngle: wearer.aim, buttons: BUTTON.Crouch })], [me.id, cmd({ aimAngle: Math.PI, aimDist: 6, buttons: fire ? BUTTON.Fire : 0 })]]);
    all.push(...runTicks(sim, ticks(0.3), () => down(true)), ...runTicks(sim, 1, () => down(false)));
    const orb = sim.world.all(PROJECTILE)[0]!;
    // Let go 7 m from it: nobody in the orb's sight.
    run(0.5);
    expect(Math.hypot(orb.x - wearer.x, orb.y - wearer.y)).toBeGreaterThan(4);
    expect(homingTarget(sim, orb, WISP_HOMING)).toBeNull();
    expect(wearer.veil).toBe(1);
    // It drifts on west; within the veil's reach of it (and its own light on it) it has it.
    run(2.6);
    expect(of(all, "mark").map((e) => e.targetId)).toEqual([wearer.id]);
    expect(of(all, "veil").filter((e) => !e.on).map((e) => e.why)).toEqual(["light"]);
    expect([glows(wearer), wearer.veil, wearer.exposure]).toEqual([true, 0, 1]);
    // Seen now from where it was hidden — and by the thrower's whole team.
    expect([canSee(sim, me, wearer), visibleEnemy(sim, bot)?.id, teamSees(sim.state, 0, wearer.id)]).toEqual([true, wearer.id, true]);
    // Crouched in the same shade for eight more seconds: no veil while the orb hangs over it.
    let most = 0;
    runTicks(sim, ticks(8), () => {
      most = Math.max(most, wearer.veil);
      return new Map([[wearer.id, cmd({ aimAngle: wearer.aim, buttons: BUTTON.Crouch })]]);
    });
    expect(most).toBe(0);
    // The orb gone (10 s), the veil gathers again.
    hold(sim, 3, [wearer]);
    expect([glows(wearer), wearer.veil]).toEqual([false, 1]);
  });

  test("the darkness: the orb burns its way in, finds whoever stands in it, and its bearer stands in a hole of light", () => {
    const sim = lightYard(MOONLESS);
    const me = at(sim, 19.5, 3.5, 0);
    const dark = darkAt(sim, 27.5, 3.5);
    const hidden = at(sim, 27.5, 3.5, 1);
    runTicks(sim, 3);
    expect([hidden.lit, hidden.exposure, inDark(sim, hidden.x, hidden.y)]).toEqual([false, 0, true]);
    const sears: string[] = [];
    sim.events.on("sear", (e) => sears.push(e.item));
    const log = [...throwAt(sim, me, WISP, 0, 6), ...runTicks(sim, ticks(4))];
    // It went in searing (the orb's own light, then its glow's on its bearer), and found the one at its heart.
    expect(sears.filter((item) => item === WISP).length).toBeGreaterThan(4);
    expect(of(log, "mark").map((e) => e.targetId)).toEqual([hidden.id]);
    // The darkness still stands, worn a little; its bearer is in no darkness: lit, exposed, and its thrower's team sees it.
    const extent = areaExtent(dark);
    expect(dark.dead).toBe(false);
    expect(dark.strength).toBeLessThan(1);
    expect(dark.strength).toBeGreaterThan(0.5);
    expect(extent.radius).toBeGreaterThan(3.5);
    expect([inDark(sim, hidden.x, hidden.y), hidden.lit, hidden.exposure, glows(hidden)]).toEqual([false, true, 1, true]);
    expect(teamSees(sim.state, 0, hidden.id)).toBe(true);
    // A step away from where it stood, the darkness is whole: the hole goes with the orb.
    expect(inDark(sim, hidden.x + 3, hidden.y)).toBe(true);
  });
});

describe("what others built obeys the same rules", () => {
  test("a Floodlight Tower's light is swallowed by the darkness: whoever stands in it, or behind it, is unlit", () => {
    const sim = buildSim({ rules: { gloom: 1 } });
    const s = builder(sim, 6.5, 12.5);
    const inPool = addAt(sim, 16.5, 12.5, { team: 1 });
    const beyond = addAt(sim, 22.6, 12.5, { team: 1 });
    putUp(sim, "floodlight", s, 8.5, 12.5);
    runTicks(sim, ticks(3));
    expect([inPool.lit, beyond.lit]).toEqual([true, true]);
    // A sphere of darkness in its beam: the one in it is unlit, and so is the one 1 m past its far rim.
    addCloud(sim, { def: DARK, x: 16.5, y: 12.5, age: 3 });
    runTicks(sim, 3);
    expect([inPool.lit, inPool.exposure]).toEqual([false, 0]);
    expect(inDark(sim, beyond.x, beyond.y)).toBe(false);
    expect([beyond.lit, beyond.exposure]).toEqual([false, 0]);
    // The darkness gone: lit again.
    for (const a of areas(sim)) a.age = a.duration;
    runTicks(sim, 3);
    expect([inPool.lit, beyond.lit]).toEqual([true, true]);
  });

  test("a device's eye sees neither into the darkness nor a veiled body past its reach", () => {
    const sim = lightYard(DAY);
    const eye: Viewer = { x: 26.5, y: 10.5, z: 1.2, facing: Math.PI, arc: Math.PI, range: 20, owner: -1, team: 0 };
    // A wearer crouched under the roofed strip, 6 m from the eye; a bare soldier beside it.
    const wearer = at(sim, 20.5, 10.5, 1);
    wear(sim, wearer, VEIL);
    const bare = at(sim, 20.5, 9.6, 1);
    hold(sim, 1.6, [wearer]);
    expect(wearer.veil).toBe(1);
    expect([viewerSees(sim, eye, bare), viewerSees(sim, eye, wearer)]).toEqual([true, false]);
    // From 1.5 m it is made out.
    expect(viewerSees(sim, { ...eye, x: 22, y: 10.5 }, wearer)).toBe(true);
    // A sphere of darkness over them: neither, from anywhere outside it.
    darkAt(sim, 20.5, 10.5);
    hold(sim, 0.1, [wearer]);
    expect([viewerSees(sim, eye, bare), viewerSees(sim, eye, wearer)]).toEqual([false, false]);
    // One that sees heat sees the bare one through it — and still not the veiled one.
    expect([viewerSees(sim, { ...eye, thermal: true }, bare), viewerSees(sim, { ...eye, thermal: true }, wearer)]).toEqual([true, false]);
  });
});
