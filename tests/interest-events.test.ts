/**
 * The events a player may get (sim/interest/events-for.ts; docs/plan principle 6, M7): each of a tick's events, by
 * its class, comes to a player whole, as its sound, as a kill feed's row, or not at all.
 */
import { describe, expect, test } from "bun:test";
import { HEIST_TEST } from "../src/maps/heist-test";
import { BUTTON } from "../src/sim/command";
import type { SimEventMap } from "../src/sim/events";
import { HEIST_SIDE } from "../src/sim/heist/types";
import { createMatch } from "../src/sim/recipe";
import { Sim } from "../src/sim/sim";
import { EAST, got, NEAR, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, arm, cmd } from "./sim-fixtures";

/** Me west of the wall; an enemy beside me in plain sight; an enemy behind the wall; a friend far off (who sees neither enemy). */
function scene() {
  const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false } });
  const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
  const mate = addAt(sim, 60.5, 30.5, { team: 0, name: "mate" });
  const seen = addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "seen" });
  const hidden = addAt(sim, EAST.x, EAST.y, { team: 1, name: "hidden", aim: 0 });
  const served = serve(sim, [me.id, hidden.id, -1]);
  served.step();
  return { sim, served, me, mate, seen, hidden };
}

const shot = (soldierId: number, x: number, y: number): SimEventMap["shot"] => ({ soldierId, weapon: "carbine", x, y, z: 1.2, angle: 0, burst: 2, mag: 17 });
const types = (f: { events: readonly { type: string }[] }): string[] => f.events.map((e) => e.type);

describe("seen", () => {
  test("what happens in a player's sight comes whole; what happens out of it and makes no sound does not come", () => {
    const { sim, served, me, seen, hidden } = scene();
    sim.emit("spawn", { soldierId: seen.id, team: 1, x: seen.x, y: seen.y, angle: 0 });
    sim.emit("spawn", { soldierId: hidden.id, team: 1, x: hidden.x, y: hidden.y, angle: 0 });
    sim.emit("scope", { soldierId: seen.id, level: 1 });
    sim.emit("scope", { soldierId: hidden.id, level: 1 });
    served.step();
    const f = served.frame(me.id);
    expect(got(f, "spawn").map((e) => e.soldierId)).toEqual([seen.id]);
    expect(got(f, "scope").map((e) => e.soldierId)).toEqual([seen.id]);
    // The one behind the wall gets its own and its friend's: both, though it sees neither place.
    const theirs = served.frame(hidden.id);
    expect(got(theirs, "spawn").map((e) => e.soldierId)).toEqual([seen.id, hidden.id]);
    expect(got(theirs, "scope").map((e) => e.soldierId)).toEqual([seen.id, hidden.id]);
  });

  test("a friend's doings come whole wherever they are, as the fog of war always showed them", () => {
    const { sim, served, me, mate } = scene();
    sim.emit("shot", shot(mate.id, mate.x, mate.y));
    sim.emit("reload", { soldierId: mate.id, weapon: "carbine", stage: "magOut" });
    served.step();
    const f = served.frame(me.id);
    expect(got(f, "shot")).toMatchObject([{ soldierId: mate.id, mag: 17 }]);
    expect(got(f, "reload")).toMatchObject([{ soldierId: mate.id }]);
    expect(got(f, "sound")).toEqual([]);
  });

  test("a round's line seen in part is cut to the part seen, and names no shooter the player does not know", () => {
    const { sim, served, me, hidden } = scene();
    // I stand south-west, past the wall's end; the round flies south down x 28.5 from behind the wall.
    Object.assign(me, { x: 18.5, y: 27.5 });
    Object.assign(hidden, { x: 28.5, y: 13.5 });
    sim.emit("bullet", { soldierId: hidden.id, weapon: "carbine", x0: 28.5, y0: 14, x1: 28.5, y1: 31, z: 1.2, tracer: true, end: "wall" });
    served.step();
    const [cut] = got(served.frame(me.id), "bullet");
    expect(cut).toBeDefined();
    expect(cut!.soldierId).toBe(-1);
    // (Its muzzle, at y 14, is behind the wall: the line starts where it first shows.)
    expect(cut!.y0).toBeGreaterThan(16);
    expect(served.view(me.id).count).toBe(1);
    expect([cut!.x0, cut!.x1, cut!.y1, cut!.tracer]).toEqual([28.5, 28.5, 31, true]);
    // Its shooter gets it as it was.
    expect(got(served.frame(hidden.id), "bullet")).toMatchObject([{ soldierId: hidden.id, y0: 14 }]);
    // One that never comes into sight — a short one, all of it in the wall's shadow — is not sent at all.
    sim.emit("bullet", { soldierId: hidden.id, weapon: "carbine", x0: 25.5, y0: 13, x1: 27.5, y1: 12.5, z: 1.2, tracer: true, end: "wall" });
    served.step();
    expect(got(served.frame(me.id), "bullet")).toEqual([]);
  });

  test("what is seen by its place names nobody the player does not know: a spark on a wall, not who fired the round", () => {
    const { sim, served, me, seen, hidden } = scene();
    const spark = (soldierId: number) => sim.emit("impact", { soldierId, weapon: "carbine", x: 20.5, y: 16.5, z: 1, nx: -1, ny: 0, nz: 0, surface: "stone", ricochet: false });
    spark(hidden.id);
    spark(seen.id);
    sim.emit("hit", { targetId: seen.id, targetKind: "soldier", attackerId: hidden.id, source: "carbine", damage: 20, armourDamage: 0, hpLeft: 80, x: seen.x, y: seen.y, z: 1.2, angle: 0, headshot: false });
    served.step();
    const f = served.frame(me.id);
    expect(got(f, "impact").map((e) => e.soldierId)).toEqual([-1, seen.id]);
    // A body I see is hit: how hard, and what it has left, show on it; by whom, I do not know.
    expect(got(f, "hit")).toMatchObject([{ targetId: seen.id, attackerId: -1, damage: 20, hpLeft: 80 }]);
    // The one hit, and the one who hit it, are told whom.
    expect(got(served.frame(hidden.id), "hit")).toMatchObject([{ targetId: seen.id, attackerId: hidden.id }]);
  });

  test("a blast on a player's screen is seen whatever stands between; off it, it is only heard", () => {
    const { sim, served, me, hidden } = scene();
    sim.emit("explode", { grenadeId: 77, ownerId: hidden.id, x: 30.5, y: 16.5, z: 0, radius: 6 });
    sim.emit("explode", { grenadeId: 78, ownerId: hidden.id, x: 58.5, y: 16.5, z: 0, radius: 6 });
    served.step();
    const f = served.frame(me.id);
    // (Seen — whose it was is not: its owner is nobody I know.)
    expect(got(f, "explode")).toMatchObject([{ grenadeId: -1, ownerId: -1, x: 30.5, radius: 6 }]);
    const heard = got(f, "sound");
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ of: "explode", x: 58.5, y: 16.5, event: { grenadeId: -1, ownerId: -1, radius: 6 } });
  });
});

describe("heard", () => {
  test("a shot behind a wall comes as its sound, from where it rang out: no shooter, nothing only eyes would tell", () => {
    const { sim, served, me, hidden } = scene();
    sim.emit("shot", shot(hidden.id, hidden.x + 0.6, hidden.y));
    served.step();
    const f = served.frame(me.id);
    expect(got(f, "shot")).toEqual([]);
    const heard = got(f, "sound");
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject({ of: "shot", x: hidden.x + 0.6, y: hidden.y, z: 1.2 });
    expect(heard[0]!.event).toEqual({ soldierId: -1, weapon: "carbine", x: hidden.x + 0.6, y: hidden.y, z: 1.2, angle: 0, burst: 0, mag: 0, tracer: undefined, spread: undefined, mountId: undefined });
    // Its stamp is the shot's: the tick it happened in, its number in that tick.
    const real = served.events.find((e) => e.type === "shot")!;
    expect([heard[0]!.tick, heard[0]!.seq]).toEqual([real.tick, real.seq]);
    // The shot itself is as it was: what a hearer gets is a copy.
    expect(real.payload).toMatchObject({ soldierId: hidden.id, mag: 17 });
  });

  test("what names no place is heard from its maker's: a reload round the corner — within its reach, as the wall leaves it", () => {
    const { sim, served, me, hidden } = scene();
    // Four metres off, the wall between: heard.
    Object.assign(me, { x: 22.5, y: 16.5 });
    Object.assign(hidden, { x: 26.5, y: 16.5 });
    sim.emit("reload", { soldierId: hidden.id, weapon: "carbine", stage: "magOut" });
    served.step();
    const heard = got(served.frame(me.id), "sound");
    expect(heard).toMatchObject([{ of: "reload", x: 26.5, y: 16.5, event: { soldierId: -1, weapon: "carbine", stage: "magOut" } }]);
    expect(got(served.frame(me.id), "reload")).toEqual([]);
    // Fourteen metres off, the wall between: a reload does not carry that far through it — in the open it would.
    Object.assign(me, { x: 12.5, y: 16.5 });
    sim.emit("reload", { soldierId: hidden.id, weapon: "carbine", stage: "magOut" });
    served.step();
    expect(served.frame(me.id).events.filter((e) => e.type === "sound" || e.type === "reload")).toEqual([]);
    Object.assign(hidden, { x: 12.5, y: 30.5 });
    served.step();
    sim.emit("reload", { soldierId: hidden.id, weapon: "carbine", stage: "magOut" });
    Object.assign(me, { x: 12.5, y: 2.5, aim: -Math.PI / 2 });
    // (28 m apart in the open: past a reload's reach, and off my screen.)
    served.step();
    expect(served.frame(me.id).events.filter((e) => e.type === "sound" || e.type === "reload")).toEqual([]);
  });

  test("a deafened player hears less far", () => {
    const { sim, served, me, hidden } = scene();
    Object.assign(me, { x: 22.5, y: 16.5 });
    Object.assign(hidden, { x: 26.5, y: 16.5 });
    me.status.push({ id: "deafened", amount: 1, hold: 5, left: 5, by: -1, source: "flash" } as never);
    sim.emit("reload", { soldierId: hidden.id, weapon: "carbine", stage: "magOut" });
    served.step();
    expect(got(served.frame(me.id), "sound")).toEqual([]);
  });

  test("a death out of sight is the kill feed's row and no place; in sight, the death itself", () => {
    const { sim, served, me, seen, hidden } = scene();
    sim.emit("death", { victimId: hidden.id, victimKind: "soldier", killerId: seen.id, source: "carbine", x: 58.5, y: 3.5, angle: 0, headshot: true });
    sim.emit("death", { victimId: seen.id, victimKind: "soldier", killerId: hidden.id, source: "he", x: seen.x, y: seen.y, angle: 0, headshot: false });
    served.step();
    const f = served.frame(me.id);
    expect(got(f, "death")).toMatchObject([{ victimId: seen.id, x: seen.x }]);
    const [row] = got(f, "kill");
    expect(row).toEqual({ victimId: hidden.id, victimKind: "soldier", killerId: seen.id, source: "carbine", headshot: true, damageType: undefined, assisterId: undefined, flashAssist: undefined, tick: row!.tick, seq: row!.seq });
    expect(Object.keys(row!)).not.toContain("x");
    // The victim and the killer get their own whole.
    expect(got(served.frame(hidden.id), "death")).toHaveLength(2);
    expect(got(served.frame(hidden.id), "kill")).toEqual([]);
  });
});

describe("a side's, an owner's, everyone's, nobody's", () => {
  test("a ping and a sighting are their side's; a refusal its owner's; a reset everyone's", () => {
    const { sim, served, me, seen, hidden } = scene();
    sim.emit("ping", { pingId: 1, soldierId: me.id, team: 0, kind: "go", x: 5, y: 5, target: -1 });
    sim.emit("sighting", { team: 1, soldierId: me.id, seen: true, by: seen.id, x: me.x, y: me.y });
    sim.emit("pingRefused", { soldierId: hidden.id, kind: "go", x: 1, y: 1 });
    sim.emit("give", { soldierId: me.id, item: "carbine" });
    sim.emit("mode", { mode: "tdm", what: "end", winner: 0, match: 1 });
    served.step();
    expect(types(served.frame(me.id)).filter((t) => ["ping", "sighting", "pingRefused", "give", "mode"].includes(t))).toEqual(["ping", "give", "mode"]);
    expect(types(served.frame(hidden.id)).filter((t) => ["ping", "sighting", "pingRefused", "give", "mode"].includes(t))).toEqual(["sighting", "pingRefused", "mode"]);
    // A spectator is nobody's rival: everything, as it was.
    expect(types(served.frame(-1)).filter((t) => ["ping", "sighting", "pingRefused", "give", "mode"].includes(t))).toEqual(["ping", "sighting", "pingRefused", "give", "mode"]);
  });

  test("the filter's own types are never passed on, and a type no rule knows goes to nobody", () => {
    const { sim, served, me } = scene();
    sim.emit("sound", { of: "shot", x: me.x, y: me.y, z: 1, event: {} });
    sim.emit("kill", { victimId: me.id, victimKind: "soldier", killerId: me.id, source: "x", headshot: false });
    (sim.emit as (type: string, payload: object) => void)("test-unclassed", { soldierId: me.id, x: me.x, y: me.y });
    served.step();
    for (const id of [me.id, -1]) expect(types(served.frame(id)).filter((t) => t === "sound" || t === "kill" || t === "test-unclassed")).toEqual([]);
  });
});

describe("from the sim's own play", () => {
  test("a rifle fired behind the wall: its player gets every shot, round and casing's worth; I get its bangs and nothing else of it", () => {
    const { sim, served, me, hidden, mate } = scene();
    sim.removeSoldier(mate.id);
    arm(sim, hidden, "carbine");
    const mine: string[] = [];
    const theirs: string[] = [];
    for (let i = 0; i < 40; i++) {
      served.step(new Map([[hidden.id, cmd({ aimAngle: 0, aimDist: 10, buttons: BUTTON.Fire })]]));
      mine.push(...served.frame(me.id).events.map((e) => (e.type === "sound" ? `sound:${(e.payload as SimEventMap["sound"]).of}` : e.type)));
      theirs.push(...types(served.frame(hidden.id)));
    }
    expect(theirs.filter((t) => t === "shot").length).toBeGreaterThan(3);
    expect(theirs).toContain("bullet");
    expect(mine.filter((t) => t === "sound:shot")).toHaveLength(theirs.filter((t) => t === "shot").length);
    expect(mine.filter((t) => t === "shot" || t === "bullet" || t === "reload")).toEqual([]);
    // Nothing of what I am told names the shooter.
    for (const e of served.frame(me.id).events) expect(JSON.stringify(e)).not.toContain(`"soldierId":${hidden.id}`);
  });
});

describe("a mode's own events", () => {
  test("a heist: the alarm is everyone's, where the thief was seen the guards'; a sighting and a suspicion are the guards' — and the thief's who was seen", () => {
    const { sim, players } = createMatch({ mode: "heist", map: HEIST_TEST, seed: 7, bots: [0, 2], options: { players: [{ name: "thief", team: 0 }] } });
    const thief = sim.soldier(players[0]!)!;
    const guards = sim.state.soldiers.filter((s) => s.team === HEIST_SIDE.Guards);
    const far = guards[1]!;
    const served = serve(sim, [thief.id, far.id]);
    served.step();
    const heist = (what: string, by: number, target: number): SimEventMap["heist"] => ({ what, phase: "alarm", by, target, entityId: -1, x: 12, y: 9, value: 1, note: "stealth" });
    sim.emit("heist", heist("phase", guards[0]!.id, thief.id));
    sim.emit("heist", heist("sighted", guards[0]!.id, thief.id));
    sim.emit("heist", heist("suspicious", guards[0]!.id, -1));
    served.step();
    const mine = got(served.frame(thief.id), "heist");
    expect(mine.map((e) => e.what)).toEqual(["phase", "sighted"]);
    expect(mine[0]).toMatchObject({ what: "phase", by: -1, target: -1, x: 0, y: 0, value: 1 });
    const theirs = got(served.frame(far.id), "heist");
    expect(theirs.map((e) => e.what)).toEqual(["phase", "sighted", "suspicious"]);
    expect(theirs[0]).toMatchObject({ by: guards[0]!.id, target: thief.id, x: 12, y: 9 });
  });
});
