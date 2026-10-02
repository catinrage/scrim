/**
 * The walls-and-ground buildings heard (Buildings, batch 3: audio/cues-build.ts, build-sounds.ts; the repeat gate's
 * `byVariant`: audio/timing.ts; what each sound is made of: tests/audio-ground-sounds.test.ts). Nobody listens in a
 * test, so this asks whether each is heard at all, and where: the cues each event makes; what the sim's own events
 * come to once the director's repeat gate has had its say — a line staked at once, a pad's send-off and its arrival,
 * the round that brings a tile down and the tile coming down —; that a wall's sounds are not shut inside the wall's
 * own tile, by the director's own wall test and through the director itself on a fake engine (tests/audio-fake.ts);
 * and a ladder's rungs for as long as the hands climb.
 */
import { describe, expect, test } from "bun:test";
import { BuildSounds, RUNG } from "../src/audio/build-sounds";
import { CUE_INFO, cuesFor, makeCue, type Cue, type CueName, type CueWorld } from "../src/audio/cues";
import { buildingSurface, soundHeight } from "../src/audio/cues-build";
import { AudioDirector } from "../src/audio/director";
import { WALL_CUTOFF } from "../src/audio/spatial";
import { RepeatGate } from "../src/audio/timing";
import { BUILDING_LOOKS } from "../src/client/looks/buildings";
import type { ClientContext } from "../src/client/system";
import type { BuildingEntity, GateWork, PadWork, PlatformWork } from "../src/sim/build/types";
import { CLIMB } from "../src/sim/build/work-platform";
import { BUTTON, type Command } from "../src/sim/command";
import { BARBED_WIRE, BLAST_WALL, PAD_ENTRANCE, SANDBAGS, TEAM_GATE, WATCHTOWER } from "../src/sim/content/buildings/ground";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { TILES_ONLY } from "../src/sim/hitscan";
import { clearLine } from "../src/sim/los";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { EYE_HEIGHT, TICK_DT } from "../src/sim/types";
import { fakeCore, type FakeNode } from "./audio-fake";
import { buildSim, builder, built, planOf, putUp, ticks } from "./build-fixtures";
import { addAt, cmd, letGo } from "./sim-fixtures";

const ME = 1;
const FOE = 2;
const GATE = TEAM_GATE.works.find((w): w is GateWork => w.kind === "gate")!;
const DECK = WATCHTOWER.works.find((w): w is PlatformWork => w.kind === "platform")!;
const PAD = PAD_ENTRANCE.works.find((w): w is PadWork => w.kind === "pad")!;

function world(over: Partial<CueWorld> = {}): CueWorld {
  return { localId: ME, floorSurface: (x) => (x < 10 ? "sand" : "stone"), soldierAt: (id) => (id === ME ? { x: 5, y: 5 } : id === FOE ? { x: 20.25, y: 9.5 } : null), dummyAt: () => null, random: () => 0, ...over };
}

function cues(e: SimEvent, w = world()): Cue[] {
  const out: Cue[] = [];
  cuesFor(e, w, out);
  return out;
}

const said = (what: string, def: string, by = ME, x = 12.5, y = 6.5): SimEvent => ({ type: "building", entityId: 9, def, what, by, x, y, angle: 0, value: 1 });
const hit = (patch: Partial<SimEventMap["buildingHit"]> = {}): SimEvent => ({ type: "buildingHit", entityId: 9, def: "sandbags", attackerId: FOE, source: "ak47", damage: 3.5, hpLeft: 100, x: 12, y: 6.4, z: 0.7, angle: 0, damageType: "bullet", head: false, ...patch });
const wrecked = (def: string, progress = 1): SimEvent => ({ type: "buildingWrecked", entityId: 9, def, x: 12.5, y: 6.5, angle: 0, by: FOE, source: "ak47", progress });
const brief = (list: Cue[]): [CueName, string, string | null][] => list.map((c) => [c.name, c.variant, c.surface]);

describe("what a wall, a gate, wire, a tower and a pad sound as", () => {
  test("each sounds of what its look says it is made of: sand, concrete, steel, timber", () => {
    const defs = ["sandbags", "blast-wall", "team-gate", "barbed-wire", "watchtower", "pad-entrance", "pad-exit"];
    expect(defs.map(buildingSurface)).toEqual(["sand", "stone", "metal", "metal", "wood", "metal", "metal"]);
  });

  test("a plan staked out, a bag and a block laid, mended, taken down: each its own, in its own material, where it stands", () => {
    const [stake] = cues(said("staked", "sandbags", 7));
    expect([stake!.name, stake!.variant, stake!.surface, stake!.x, stake!.y, stake!.positional, stake!.local]).toEqual(["build", "staked", "sand", 12.5, 6.5, true, false]);
    expect(brief(cues(said("built", "sandbags")))).toEqual([["build", "built", "sand"]]);
    expect(brief(cues(said("built", "blast-wall")))).toEqual([["build", "built", "stone"]]);
    expect(brief(cues(said("repaired", "blast-wall")))).toEqual([["build", "repaired", "stone"]]);
    expect(brief(cues(said("dismantled", "sandbags")))).toEqual([["build", "dismantled", "sand"]]);
    expect(brief(cues(said("site", "team-gate")))).toEqual([["build", "site", "metal"]]);
    expect(cues(said("built", "sandbags"))[0]!.local).toBe(true);
  });

  test("a wall of its own tiles sounds from over its top; what stands on the floor, where it did", () => {
    expect(soundHeight("sandbags", 0.6)).toBeCloseTo(SANDBAGS.geometry.height + 1.5, 9);
    expect(soundHeight("blast-wall", 0.6)).toBeCloseTo(BLAST_WALL.geometry.height + 1.5, 9);
    expect([soundHeight("watchtower", 0.6), soundHeight("pad-exit", 0.3), soundHeight("no-such", 0.6)]).toEqual([0.6, 0.3, 0.6]);
    expect(cues(said("built", "blast-wall"))[0]!.z).toBeCloseTo(3.7, 9);
    expect(cues(said("built", "watchtower"))[0]!.z).toBe(0.6);
    expect(cues(wrecked("blast-wall"))[0]!.z).toBeCloseTo(3.7, 9);
    expect(cues(wrecked("watchtower"))[0]!.z).toBe(0.8);
  });

  test("a gate's leaf starts to slide for as long as its definition says, and is home with a clang: both made to carry", () => {
    const [open] = cues(said("open", "team-gate", ME));
    expect([open!.name, open!.variant, open!.surface, open!.x, open!.y, open!.amount, open!.local]).toEqual(["build", "gate-open", "metal", 12.5, 6.5, GATE.slide, true]);
    const [shut] = cues(said("shut", "team-gate", 7));
    expect([shut!.name, shut!.variant, shut!.surface, shut!.echo, shut!.local, shut!.positional]).toEqual(["build", "gate-shut", "metal", true, false, true]);
    expect(open!.gain).toBeGreaterThan(1);
    expect(shut!.gain).toBeGreaterThan(1);
    // Its leaf starting back: the slide again, with no bolt and no stop — the clang is its stop.
    const [closing] = cues(said("closing", "team-gate", 7));
    expect([closing!.name, closing!.variant, closing!.surface, closing!.amount, closing!.local]).toEqual(["build", "gate-close", "metal", GATE.slide, false]);
    expect(closing!.gain).toBeGreaterThan(1);
    expect(closing!.z).toBeCloseTo(TEAM_GATE.geometry.height + 1.5, 9);
    // Over its own top: its tile is wall again by the time it says so.
    expect(shut!.z).toBeCloseTo(TEAM_GATE.geometry.height + 1.5, 9);
  });

  test("wire catches at the body it catches, louder in its own ears", () => {
    const [mine] = cues(said("snag", "barbed-wire", ME, 5.5, 5.5));
    const [theirs] = cues(said("snag", "barbed-wire", FOE, 20.5, 9.5));
    expect([mine!.name, mine!.variant, mine!.surface, mine!.x, mine!.y, mine!.local]).toEqual(["build", "snag", "metal", 5, 5, true]);
    expect([theirs!.x, theirs!.y, theirs!.local, theirs!.gain]).toEqual([20.25, 9.5, false, 1]);
    expect(mine!.gain).toBeGreaterThan(theirs!.gain);
    // Whoever it caught is gone: at the wire.
    expect(cues(said("snag", "barbed-wire", 9, 20.5, 9.5)).map((c) => [c.x, c.y])).toEqual([[20.5, 9.5]]);
  });

  test("what anyone may cut is cut, not unbolted: the last strand parting and the coil springing loose", () => {
    expect(BARBED_WIRE.cut).toBe(true);
    expect(brief(cues(said("dismantled", "barbed-wire")))).toEqual([["build", "cut", "metal"]]);
    expect(brief(cues(said("dismantled", "team-gate")))).toEqual([["build", "dismantled", "metal"]]);
  });

  test("plate against sheet is what the look says: the gate's steel is plate, a pad's and wire's is not", () => {
    expect(["team-gate", "pad-entrance", "barbed-wire", "blast-wall"].map((d) => BUILDING_LOOKS.find(d)?.plate === true)).toEqual([true, false, false, false]);
  });

  test("a ladder climbed is boots on the deck, at its height; down it, two boots on whatever floor is at its foot; no room is a refusal in one head", () => {
    const [up] = cues(said("climbed", "watchtower", FOE, 20, 10));
    expect([up!.name, up!.variant, up!.surface, up!.x, up!.y, up!.z, up!.local]).toEqual(["build", "climbed", "wood", 20.25, 9.5, DECK.z, false]);
    const down = cues(said("climbed-down", "watchtower", FOE, 20, 10));
    expect(down.map((c) => [c.name, c.surface, c.variant, c.x, c.y])).toEqual([["step", "stone", "0", 20.25, 9.5], ["step", "stone", "1", 20.25, 9.5]]);
    expect(down[1]!.delay).toBeGreaterThan(down[0]!.delay);
    expect(down[0]!.gain).toBeGreaterThan(1);
    // On sand, the local player's own: a little under another's, as its own steps are.
    const mine = cues(said("climbed-down", "watchtower", ME, 6, 5));
    expect(mine.map((c) => [c.surface, c.local])).toEqual([["sand", true], ["sand", true]]);
    expect(mine.map((c) => c.gain < down[mine.indexOf(c)]!.gain)).toEqual([true, true]);
    const [no] = cues(said("no-room", "watchtower", ME));
    expect([no!.name, no!.variant, no!.positional, no!.local]).toEqual(["build", "refused", false, true]);
    expect(cues(said("no-room", "watchtower", FOE))).toEqual([]);
  });

  test("a pad counts for as long as its definition says, sends, receives at its exit; its own rider hears its arrival in its head", () => {
    const [count] = cues(said("charging", "pad-entrance", FOE, 10.5, 12.5));
    expect([count!.name, count!.variant, count!.surface, count!.x, count!.y, count!.amount, count!.local]).toEqual(["build", "pad-charging", "metal", 10.5, 12.5, PAD.dwell, false]);
    const [sent] = cues(said("sent", "pad-entrance", FOE, 10.5, 12.5));
    const [got] = cues(said("received", "pad-exit", FOE, 30.5, 20.5));
    expect([sent!.variant, sent!.x, sent!.y, sent!.positional]).toEqual(["pad-sent", 10.5, 12.5, true]);
    expect([got!.name, got!.variant, got!.x, got!.y, got!.positional, got!.echo, got!.delay]).toEqual(["build", "pad-received", 30.5, 20.5, true, true, 0]);
    // Its own: the snap where it left a little under, its arrival not placed where it no longer stands.
    const [mySent] = cues(said("sent", "pad-entrance", ME, 10.5, 12.5));
    const [myGot] = cues(said("received", "pad-exit", ME, 30.5, 20.5));
    expect([mySent!.local, mySent!.gain < sent!.gain]).toEqual([true, true]);
    expect([myGot!.variant, myGot!.positional, myGot!.local, myGot!.echo]).toEqual(["pad-received", false, true, true]);
    expect(myGot!.delay).toBeGreaterThan(0);
    expect(myGot!.delay).toBeLessThan(0.1);
    expect(brief(cues(said("jammed", "pad-entrance", ME)))).toEqual([["build", "pad-jammed", "metal"]]);
  });

  test("a round on sandbags thuds, on concrete cracks, on a gate's plate clangs — one that took nothing too —, heard from outside the face it struck", () => {
    const [bag] = cues(hit());
    expect([bag!.name, bag!.variant, bag!.surface, bag!.y, bag!.z, bag!.amount, bag!.source]).toEqual(["build", "hit", "sand", 6.4, 0.7, 0.25, FOE]);
    // Travelling east it struck the west face (x 12): heard a hand's width west of it, not inside the tile.
    expect(bag!.x).toBeLessThan(12);
    expect(bag!.x).toBeGreaterThan(11.9);
    const [slab] = cues(hit({ def: "blast-wall", damage: 0 }));
    expect([slab!.variant, slab!.surface, slab!.amount]).toEqual(["hit", "stone", 0]);
    const [plate] = cues(hit({ def: "team-gate", damage: 0, angle: Math.PI / 2, x: 12.4, y: 6 }));
    expect([plate!.name, plate!.variant, plate!.surface, plate!.amount, plate!.x]).toEqual(["build", "plate", "metal", 0, 12.4]);
    expect(plate!.y).toBeLessThan(6);
    // Sheet steel that stands on the floor pings as it did, where it was struck; a blast is the blast's.
    const [sheet] = cues(hit({ def: "pad-entrance", x: 12.2, y: 6 }));
    expect([sheet!.variant, sheet!.surface, sheet!.x, sheet!.y]).toEqual(["hit", "metal", 12.2, 6]);
    expect(cues(hit({ def: "blast-wall", damageType: "explosive", damage: 90 }))).toEqual([]);
  });

  test("each comes down in its own material", () => {
    expect(brief(cues(wrecked("sandbags")))).toEqual([["build", "wreck", "sand"]]);
    expect(brief(cues(wrecked("blast-wall", 0.5)))).toEqual([["build", "wreck", "stone"]]);
    expect(brief(cues(wrecked("team-gate")))).toEqual([["build", "wreck", "metal"]]);
    expect(cues(wrecked("blast-wall", 0.5))[0]).toMatchObject({ amount: 0.5, echo: true });
  });
});

describe("the repeat gate: what a building says is many sounds under one name", () => {
  const at = 4;

  test("a line staked at once is one stake heard, not eight stacked; a line staked a moment later is heard again", () => {
    const g = new RepeatGate();
    const line = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => cues(said("staked", "sandbags", ME, 12.5 + i, 6.5)));
    expect(line).toHaveLength(8);
    expect(line.map((c) => g.pass(c, at))).toEqual([true, false, false, false, false, false, false, false]);
    expect(g.pass(line[0]!, at + CUE_INFO.build.gap! + 1e-6)).toBe(true);
  });

  test("a shell's pellets on a building are one knock — and that knock never swallows the break-up it brings on", () => {
    const g = new RepeatGate();
    const [knock] = cues(hit({ hpLeft: 0 }));
    const [down] = cues(wrecked("sandbags"));
    let knocks = 0;
    for (let i = 0; i < 12; i++) if (g.pass(knock!, at)) knocks++;
    expect(knocks).toBe(1);
    expect(g.pass(down!, at)).toBe(true);
    expect(g.pass(down!, at)).toBe(false);
  });

  test("one pad's send-off never swallows the other's arrival, nor a round on a wall a gate's clang", () => {
    const g = new RepeatGate();
    const [sent] = cues(said("sent", "pad-entrance", FOE));
    const [got] = cues(said("received", "pad-exit", FOE, 30.5, 20.5));
    expect([g.pass(sent!, at), g.pass(got!, at)]).toEqual([true, true]);
    const [knock] = cues(hit());
    const [shut] = cues(said("shut", "team-gate", FOE));
    expect([g.pass(knock!, at), g.pass(shut!, at + TICK_DT)]).toEqual([true, true]);
  });

  test("other names merge as they did: by name alone", () => {
    const g = new RepeatGate();
    const body = makeCue("bodyHit", 0, 0);
    const solid = makeCue("bodyHit", 0, 0, { variant: "solid" });
    expect([g.pass(body, at), g.pass(solid, at)]).toEqual([true, false]);
    expect([CUE_INFO.build.byVariant, CUE_INFO.bodyHit.byVariant]).toEqual([true, undefined]);
  });
});

/** What the cues need of a sim: where its soldiers are now, and its floors. */
const worldOf = (sim: Sim, localId: number): CueWorld => ({ localId, floorSurface: (x, y) => sim.map.floorSurface(Math.floor(x), Math.floor(y)), soldierAt: (id) => sim.soldier(id) ?? null, dummyAt: () => null, random: () => 0 });

/**
 * Run `n` ticks and hear them as the director does (audio/director.ts): each tick's events once the tick is whole,
 * each of their cues through the repeat gate at the sim's time. The `build` and `step` cues that came through.
 */
function listen(sim: Sim, n: number, commands: (i: number) => ReadonlyMap<number, Command> = () => new Map(), localId = -1, gate = new RepeatGate()): Cue[] {
  const w = worldOf(sim, localId);
  const out: Cue[] = [];
  const made: Cue[] = [];
  for (let i = 0; i < n; i++) {
    sim.step(letGo(sim, commands(i)));
    for (const e of sim.log) {
      made.length = 0;
      cuesFor(e, w, made);
      for (const c of made) if ((c.name === "build" || c.name === "step") && gate.pass(c, sim.state.time)) out.push(c);
    }
  }
  return out;
}

/** Would a wall stand between cue `c` and an ear at (x, y), as the director asks it (audio/director.ts `blocked`)? */
const muffled = (sim: Sim, c: Pick<Cue, "x" | "y" | "z">, x: number, y: number): boolean => !clearLine(sim.map, c.x, c.y, Math.max(0.5, c.z), x, y, EYE_HEIGHT, TILES_ONLY);

/** A builder's command aiming at the point (ax, ay) with the plan of `def` up — Fire down when `fire`. */
const aimAt = (s: Soldier, def: string, ax: number, ay: number, fire: boolean): Command =>
  cmd({ aimAngle: Math.atan2(ay - s.y, ax - s.x), aimDist: Math.hypot(ax - s.x, ay - s.y), buttons: fire ? BUTTON.Fire : 0, build: planOf(def) });

describe("what is heard of what the sim says", () => {
  test("a line dragged out is one stake; built, each tile says so in turn — heard over the bags, not from inside them", () => {
    const sim = buildSim();
    const s = builder(sim, 13.5, 13.9);
    const gate = new RepeatGate();
    // Fire down at (12.5, 12.5), dragged to (15.5, 12.5), let go: four plans in one tick.
    const drag = [
      ...listen(sim, 1, () => new Map([[s.id, aimAt(s, "sandbags", 12.5, 12.5, true)]]), s.id, gate),
      ...listen(sim, 6, (i) => new Map([[s.id, aimAt(s, "sandbags", 12.5 + (3 * (i + 1)) / 6, 12.5, true)]]), s.id, gate),
      ...listen(sim, 2, () => new Map([[s.id, aimAt(s, "sandbags", 15.5, 12.5, false)]]), s.id, gate),
    ];
    expect(built(sim)).toHaveLength(4);
    expect(drag.map((c) => [c.variant, c.surface, c.x, c.y, c.local])).toEqual([["staked", "sand", 12.5, 12.5, true]]);
    // Fire held on the second tile: it is whole after its 1.8 s, then the next.
    const work = listen(sim, ticks(2 * SANDBAGS.buildTime + 0.3), () => new Map([[s.id, aimAt(s, "sandbags", 13.5, 12.5, true)]]), s.id, gate);
    const laid = work.filter((c) => c.variant === "built");
    expect(laid.map((c) => [c.surface, c.y, c.local])).toEqual([["sand", 12.5, true], ["sand", 12.5, true]]);
    expect(laid[0]!.x).toBe(13.5);
    // Its own tile is solid now: said at the height a building on the floor says it (0.6 m), it would be shut inside it.
    expect(sim.map.isSolid(13, 12)).toBe(true);
    expect(muffled(sim, { x: 13.5, y: 12.5, z: 0.6 }, s.x, s.y)).toBe(true);
    expect(muffled(sim, laid[0]!, s.x, s.y)).toBe(false);
    expect(muffled(sim, laid[0]!, 13.5, 10.2)).toBe(false);
  });

  test("the round that brings a sandbag tile down is heard, and so is the tile coming down", () => {
    const sim = buildSim({ rules: { infiniteAmmo: true } });
    const own = builder(sim, 4.5, 20.5);
    putUp(sim, "sandbags", own, 14.5, 12.5);
    const foe = addAt(sim, 14.5, 9.5, { team: 1, primary: "carbine" });
    // Aimed down into the bags from the north: some fifty rounds.
    const fire = () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 3.2, aimZ: 0.2, buttons: BUTTON.Fire })]]);
    const gate = new RepeatGate();
    const first = listen(sim, 60, fire, -1, gate);
    // Each from just outside the north face it struck: clear to the shooter, which the tile's own edge is not.
    expect(first.length).toBeGreaterThan(3);
    expect(first.every((c) => c.variant === "hit" && c.y < 12 && c.y > 11.9)).toBe(true);
    expect(first.map((c) => muffled(sim, c, foe.x, foe.y))).toEqual(first.map(() => false));
    expect(muffled(sim, { x: first[0]!.x, y: 12, z: first[0]!.z }, foe.x, foe.y)).toBe(true);
    // …for as long as the tile stands (a minute at most).
    const all = [...first];
    for (let i = 0; i < 64 && built(sim).length > 0; i++) all.push(...listen(sim, 60, fire, -1, gate));
    const knocks = all.filter((c) => c.variant === "hit");
    expect(knocks.length).toBeGreaterThan(first.length);
    expect(knocks.every((c) => c.surface === "sand" && c.source === foe.id)).toBe(true);
    const down = all.filter((c) => c.variant === "wreck");
    expect(down.map((c) => [c.surface, c.x, c.y, c.echo])).toEqual([["sand", 14.5, 12.5, true]]);
    expect(built(sim)).toHaveLength(0);
    // The last knock and the break-up are the same tick's: neither was merged away.
    expect(all.indexOf(down[0]!)).toBe(all.indexOf(knocks[knocks.length - 1]!) + 1);
  });

  test("a gate opens for a friend and shuts behind him: its slide, then its clang — clear of its own tile on both sides of the wall", () => {
    const sim = buildSim({ rules: { buildCaps: false } });
    const own = builder(sim, 4.5, 20.5);
    for (let tx = 1; tx <= 42; tx++) if (tx !== 14) putUp(sim, "blast-wall", own, tx + 0.5, 12.5);
    putUp(sim, "team-gate", own, 14.5, 12.5);
    const mate = addAt(sim, 14.5, 16.5, { team: 0 });
    const all = listen(sim, 220, () => new Map([[mate.id, cmd({ moveY: -1 })]]), mate.id).filter((c) => c.name === "build");
    expect(all.map((c) => [c.variant, c.surface, c.x, c.y, c.local])).toEqual([["gate-open", "metal", 14.5, 12.5, true], ["gate-close", "metal", 14.5, 12.5, true], ["gate-shut", "metal", 14.5, 12.5, true]]);
    expect([all[0]!.amount, all[1]!.amount]).toEqual([GATE.slide, GATE.slide]);
    // Shut: its tile is wall again. At the leaf's own height the clang would be shut inside it for everyone.
    const shut = all[2]!;
    expect(sim.map.isSolid(14, 12)).toBe(true);
    expect(muffled(sim, { x: 14.5, y: 12.5, z: 1.1 }, 14.5, 9)).toBe(true);
    // Over its top it is clear to an ear in wait on either side, far off, and to a body touching its face or a corner of it.
    for (const [x, y] of [[14.5, 9], [10, 15.5], [14.5, 3], [20, 20], [14.5, 13.3], [15.22, 13.22], [13.78, 11.78]] as const) expect({ x, y, muffled: muffled(sim, shut, x, y) }).toEqual({ x, y, muffled: false });
  });

  test("a pad counts, and its send-off and its arrival are the same tick's: both heard, the arrival at the exit", () => {
    const sim = buildSim();
    const own = builder(sim, 4.5, 4.5);
    putUp(sim, "pad-entrance", own, 10.5, 12.5);
    putUp(sim, "pad-exit", own, 30.5, 20.5);
    const s = addAt(sim, 10.6, 12.6, { team: 0 });
    const all = listen(sim, ticks(PAD.dwell) + 4);
    expect(all.map((c) => [c.variant, c.surface, c.x, c.y])).toEqual([["pad-charging", "metal", 10.5, 12.5], ["pad-sent", "metal", 10.5, 12.5], ["pad-received", "metal", 30.5, 20.5]]);
    expect(all[0]!.amount).toBe(PAD.dwell);
    expect([s.x, s.y]).toEqual([30.5, 20.5]);
  });

  test("wire catches whoever pushes through it, each barb at the body, a couple of times a second", () => {
    const sim = buildSim();
    const own = builder(sim, 4.5, 4.5);
    putUp(sim, "barbed-wire", own, 20.5, 12.5);
    const s = addAt(sim, 19.2, 12.5, { team: 1 });
    const gate = new RepeatGate();
    const snags: { c: Cue; time: number; x: number }[] = [];
    for (let i = 0; i < ticks(2.5); i++) for (const c of listen(sim, 1, () => new Map([[s.id, cmd({ moveX: 1 })]]), s.id, gate)) if (c.variant === "snag") snags.push({ c, time: sim.state.time, x: s.x });
    expect(snags.length).toBeGreaterThanOrEqual(2);
    for (const { c, x } of snags) expect([c.surface, c.local, c.x, c.y]).toEqual(["metal", true, x, s.y]);
    // Never two in the cue's own gap (they would merge), nor faster than a sound of 0.2 s can follow.
    for (let i = 1; i < snags.length; i++) expect(snags[i]!.time - snags[i - 1]!.time).toBeGreaterThan(0.2);
  });
});

/**
 * The director itself on a fake engine, hearing `sim` from (x, y) as the soldier `localId`: every `build` cue it
 * played, with how its voice was placed — its low-pass (a wall between: WALL_CUTOFF or under) and its level.
 */
function directed(sim: Sim, localId: number, x: number, y: number) {
  const { core, ctx } = fakeCore();
  const director = new AudioDirector(core);
  director.attach({ localId, sim, settings: { slowMotion: 1 }, weather: { ground: null } } as unknown as ClientContext);
  const ears = director as unknown as { lx: number; ly: number };
  ears.lx = x;
  ears.ly = y;
  const played: { variant: string; cutoff: number; gain: number; tick: number }[] = [];
  const play = director.play.bind(director);
  director.play = (cue) => {
    const v = play(cue);
    if (v && cue.name === "build") {
      const lowpass = (v.input as unknown as FakeNode).to[0] as FakeNode;
      played.push({ variant: cue.variant, cutoff: lowpass.param("frequency").value, gain: (v.out as unknown as FakeNode).param("gain").value, tick: sim.state.tick });
    }
    return v;
  };
  /** `n` ticks, the engine's clock keeping the sim's time (its voices run out as they would). */
  const run = (n: number, commands: (i: number) => ReadonlyMap<number, Command> = () => new Map()): void => {
    for (let i = 0; i < n; i++) {
      sim.step(letGo(sim, commands(i)));
      ctx.currentTime = sim.state.time;
    }
  };
  return { director, played, run };
}

describe("what the director plays of it", () => {
  test("a gate's slide and its clang reach an ear in wait outside the wall with their top end: neither is shut inside the gate's own tile", () => {
    const sim = buildSim({ rules: { buildCaps: false } });
    const own = builder(sim, 4.5, 20.5);
    for (let tx = 1; tx <= 42; tx++) if (tx !== 14) putUp(sim, "blast-wall", own, tx + 0.5, 12.5);
    putUp(sim, "team-gate", own, 14.5, 12.5);
    const mate = addAt(sim, 14.5, 16.5, { team: 0 });
    // The listener: nobody of the match, 4 m north of the gate; the friend comes from the south.
    const { director, played, run } = directed(sim, -1, 14.5, 8.5);
    run(220, () => new Map([[mate.id, cmd({ moveY: -1 })]]));
    expect(played.map((p) => p.variant)).toEqual(["gate-open", "gate-close", "gate-shut"]);
    for (const p of played) expect({ variant: p.variant, clear: p.cutoff > WALL_CUTOFF }).toEqual({ variant: p.variant, clear: true });
    // The same clang placed at the leaf's own height, inside the tile that is wall again: muffled, for everyone.
    run(8);
    director.play(makeCue("build", 14.5, 12.5, { z: 1.1, variant: "gate-shut", surface: "metal" }));
    expect(played[3]!.cutoff).toBeLessThanOrEqual(WALL_CUTOFF);
    expect(played[3]!.gain).toBeLessThan(played[2]!.gain * 0.5);
    director.detach();
  });

  test("its own jump: the count and the snap at the entrance, the arrival in its own head at full — a bystander at the entrance hears that arrival faintly, far off", () => {
    const jump = (local: boolean) => {
      const sim = buildSim();
      const own = builder(sim, 4.5, 4.5);
      putUp(sim, "pad-entrance", own, 10.5, 12.5);
      putUp(sim, "pad-exit", own, 30.5, 20.5);
      const s = addAt(sim, 10.6, 12.6, { team: 0 });
      const { director, played, run } = directed(sim, local ? s.id : -1, 10.6, 12.6);
      run(ticks(PAD.dwell) + 4);
      director.detach();
      return played;
    };
    const mine = jump(true);
    const theirs = jump(false);
    expect(mine.map((p) => p.variant)).toEqual(["pad-charging", "pad-sent", "pad-received"]);
    expect(theirs.map((p) => p.variant)).toEqual(["pad-charging", "pad-sent", "pad-received"]);
    // Sent and received are one tick's.
    expect(mine[2]!.tick).toBe(mine[1]!.tick);
    expect(mine[2]!.gain).toBe(1);
    expect(theirs[2]!.gain).toBeLessThan(0.25);
    expect(mine[0]!.gain).toBeGreaterThan(0.9);
  });

  test("a sandbag tile shot to pieces: every knock clear to the shooter, and the tile coming down with the last of them", () => {
    const sim = buildSim({ rules: { infiniteAmmo: true } });
    const own = builder(sim, 4.5, 20.5);
    putUp(sim, "sandbags", own, 14.5, 12.5);
    const foe = addAt(sim, 14.5, 9.5, { team: 1, primary: "carbine" });
    const { director, played, run } = directed(sim, foe.id, foe.x, foe.y);
    // Aimed down into the bags, for as long as the tile stands (a minute at most), and a moment more.
    for (let i = 0; i < 64 && built(sim).length > 0; i++) run(60, () => new Map([[foe.id, cmd({ aimAngle: Math.PI / 2, aimDist: 3.2, aimZ: 0.2, buttons: BUTTON.Fire })]]));
    run(4);
    director.detach();
    expect(built(sim)).toHaveLength(0);
    const knocks = played.filter((p) => p.variant === "hit");
    expect(knocks.length).toBeGreaterThan(5);
    expect(knocks.every((p) => p.cutoff > WALL_CUTOFF)).toBe(true);
    const last = played[played.length - 1]!;
    expect([last.variant, last.cutoff > WALL_CUTOFF, last.tick === knocks[knocks.length - 1]!.tick]).toEqual(["wreck", true, true]);
  });
});

describe("a ladder's rungs", () => {
  /** A tower at (10, 12) facing east — its ladder at its west side — and a soldier at the ladder's foot. */
  function tower(): { sim: Sim; tower: BuildingEntity; s: Soldier; sounds: BuildSounds; frame: (use: boolean, n: number) => Cue[] } {
    const sim = buildSim({ rules: { buildCaps: false } });
    const own = builder(sim, 4.5, 20.5);
    const e = putUp(sim, "watchtower", own, 10, 12);
    const s = addAt(sim, 8.5, 12, { team: 0 });
    const sounds = new BuildSounds();
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    const frame = (use: boolean, n: number): Cue[] => {
      const played: Cue[] = [];
      for (let i = 0; i < n; i++) {
        played.push(...listen(sim, 1, () => new Map([[s.id, cmd({ aimAngle: 0, buttons: use ? BUTTON.Use : 0 })]]), s.id));
        sounds.follow(sim.state.soldiers, defOf, s.id, s.x, s.y, TICK_DT, (c) => void played.push(c));
      }
      return played;
    };
    return { sim, tower: e, s, sounds, frame };
  }

  /** The rungs a climb of `seconds` passes: the first RUNG.first s in, then one every RUNG.every s. */
  const rungsIn = (seconds: number): number => Math.floor((seconds - RUNG.first) / RUNG.every) + 1;

  test("hand over hand up it, each rung higher, then both boots on the deck; down it, and both boots on the ground", () => {
    const { tower: e, s, frame } = tower();
    const up = frame(true, ticks(DECK.climb) + 3);
    expect(s.perch).toBe(e.id);
    // Rungs, then the arrival: nothing else, and the arrival last.
    const rungs = up.slice(0, -1);
    expect(up[up.length - 1]!.variant).toBe("climbed");
    expect(rungs.length).toBeGreaterThanOrEqual(Math.max(2, rungsIn(DECK.climb) - 1));
    expect(rungs.length).toBeLessThanOrEqual(rungsIn(DECK.climb) + 1);
    expect(rungs.every((c) => c.name === "build" && c.variant === "rung" && c.surface === "wood" && c.local && c.source === s.id)).toBe(true);
    for (let i = 1; i < rungs.length; i++) expect(rungs[i]!.amount).toBeGreaterThan(rungs[i - 1]!.amount);
    expect(rungs[0]!.amount).toBeGreaterThanOrEqual(0);
    expect(rungs[rungs.length - 1]!.amount).toBeLessThanOrEqual(1);
    const deck = up[up.length - 1]!;
    expect([deck.surface, deck.z, deck.x, deck.y]).toEqual(["wood", DECK.z, s.x, s.y]);
    frame(false, 6);
    const down = frame(true, ticks(DECK.down) + 3);
    expect(s.perch).toBe(-1);
    // Rungs — each lower than the last —, then a boot and the other on the floor at its foot.
    const lower = down.slice(0, -2);
    expect(lower.length).toBeGreaterThanOrEqual(1);
    expect(lower.length).toBeLessThanOrEqual(rungsIn(DECK.down) + 1);
    expect(lower.every((c) => c.name === "build" && c.variant === "rung")).toBe(true);
    for (let i = 1; i < lower.length; i++) expect(lower[i]!.amount).toBeLessThan(lower[i - 1]!.amount);
    expect(down.slice(-2).map((c) => [c.name, c.variant, c.x, c.y, c.surface])).toEqual([["step", "0", s.x, s.y, "sand"], ["step", "1", s.x, s.y, "sand"]]);
  });

  test("let go half way, the rungs stop at once and nothing arrives; out of earshot nothing is heard", () => {
    const { s, sounds, sim, frame } = tower();
    const some = frame(true, ticks(DECK.climb * 0.4));
    expect(some.length).toBeGreaterThanOrEqual(1);
    expect(some.length).toBeLessThan(rungsIn(DECK.climb));
    expect(some.every((c) => c.variant === "rung")).toBe(true);
    expect(s.busy?.what).toBe(CLIMB.up);
    expect(frame(false, ticks(1))).toEqual([]);
    expect(s.perch).toBe(-1);
    // The same climb with the listener across the map.
    const far: Cue[] = [];
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    for (let i = 0; i < ticks(DECK.climb); i++) {
      sim.step(new Map([[s.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
      sounds.follow(sim.state.soldiers, defOf, -1, s.x + 60, s.y, TICK_DT, (c) => void far.push(c));
    }
    expect(far).toEqual([]);
  });

  test("a builder's blows on a wall of its own tiles sound of it, from over its top", () => {
    const sim = buildSim();
    const s = builder(sim, 13.5, 13.9);
    listen(sim, 1, () => new Map([[s.id, aimAt(s, "blast-wall", 13.5, 12.5, true)]]));
    listen(sim, 2, () => new Map([[s.id, aimAt(s, "blast-wall", 13.5, 12.5, false)]]));
    expect(built(sim).map((e) => e.def)).toEqual(["blast-wall"]);
    const sounds = new BuildSounds();
    const played: Cue[] = [];
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    for (let i = 0; i < ticks(1.8); i++) {
      sim.step(new Map([[s.id, aimAt(s, "blast-wall", 13.5, 12.5, true)]]));
      sounds.follow(sim.state.soldiers, defOf, s.id, s.x, s.y, TICK_DT, (c) => void played.push(c));
    }
    expect(played.length).toBeGreaterThanOrEqual(2);
    expect(played.every((c) => c.variant === "blow" && c.surface === "stone" && c.local)).toBe(true);
    expect(played[0]!.z).toBeCloseTo(BLAST_WALL.geometry.height + 1.5, 9);
  });

  test("the hands on wire being cut snip it strand by strand; then it is cut", () => {
    const sim = buildSim({ rules: { buildCaps: false } });
    const own = builder(sim, 4.5, 20.5);
    const wire = putUp(sim, "barbed-wire", own, 13.5, 12.5);
    // An enemy with a wrench in hand, at the wire: his held E cuts it.
    const foe = builder(sim, 13.5, 13.6, { team: 1 });
    const sounds = new BuildSounds();
    const played: Cue[] = [];
    const said: Cue[] = [];
    const defOf = (id: number): string | null => (sim.world.get(id) as { def?: string } | undefined)?.def ?? null;
    listen(sim, ticks(0.6));
    for (let i = 0; i < ticks(BARBED_WIRE.dismantle) + 6; i++) {
      said.push(...listen(sim, 1, () => new Map([[foe.id, cmd({ aimAngle: -Math.PI / 2, aimDist: 1.1, buttons: BUTTON.Use })]]), foe.id));
      sounds.follow(sim.state.soldiers, defOf, foe.id, foe.x, foe.y, TICK_DT, (c) => void played.push(c));
    }
    expect(sim.world.get(wire.id)).toBeUndefined();
    expect(played.length).toBeGreaterThanOrEqual(1);
    expect(played.every((c) => c.name === "build" && c.variant === "snip" && c.surface === "metal")).toBe(true);
    expect(said.filter((c) => c.name === "build").map((c) => c.variant)).toEqual(["cut"]);
  });
});
