/**
 * Buildings, batch 3 — the Watchtower (sim/build/work-platform.ts): a deck 1.2 m up that anyone climbs by its
 * ladder. Up there a soldier's eyes are at 2.8 m and its muzzle at 2.4, and the one 2.5D line rule does the rest,
 * both ways: over a 2.2 m wall it sees and is seen, shoots and is shot — and not when it steps down.
 */
import { describe, expect, test } from "bun:test";
import { CLIMB, onDeck } from "../src/sim/build/work-platform";
import type { BuildingEntity, PlatformWork } from "../src/sim/build/types";
import { BUTTON } from "../src/sim/command";
import { WATCHTOWER } from "../src/sim/content/buildings/ground";
import { RPG_BLAST } from "../src/sim/content/arsenal/launchers";
import { statusOf } from "../src/sim/damage/status";
import { clearLine } from "../src/sim/los";
import { canSee, playerScreen, playerView, viewSeesSoldier } from "../src/sim/perception";
import { blast } from "../src/sim/projectiles/blast";
import { reaches } from "../src/sim/shot-line";
import type { Sim } from "../src/sim/sim";
import { chestHeight, eyeHeight } from "../src/sim/stance";
import type { Soldier } from "../src/sim/state";
import { warpSoldier } from "../src/sim/warp";
import { buildSim, builder, built, putUp, ticks } from "./build-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";

const DECK = WATCHTOWER.works.find((w): w is PlatformWork => w.kind === "platform")!;

/**
 * A tower of team 0's at (10, 12), facing east — its box x 9–11, y 11–13, its ladder at its west side — and a
 * 2.2 m wall along x 12 (y 6–18): a metre east of the tower's box.
 */
function yard(): { sim: Sim; own: Soldier; tower: BuildingEntity } {
  const sim = buildSim({ rules: { buildCaps: false } });
  const own = builder(sim, 4.5, 20.5);
  const tower = putUp(sim, "watchtower", own, 10, 12);
  for (let ty = 6; ty <= 18; ty++) putUp(sim, "blast-wall", own, 12.5, ty + 0.5);
  return { sim, own, tower };
}

/** `s` holds E for `seconds`, facing `aim`. */
const holdE = (sim: Sim, s: Soldier, seconds: number, aim = 0) => runTicks(sim, ticks(seconds), () => new Map([[s.id, cmd({ aimAngle: aim, buttons: BUTTON.Use })]]));

/** A soldier of `team` put on the tower's deck by its ladder, then walked to the deck's east rail. */
function climbed(sim: Sim, team: number, primary?: string): Soldier {
  const s = addAt(sim, 8.5, 12, { team, ...(primary ? { primary } : {}) });
  holdE(sim, s, DECK.climb + 0.1);
  runTicks(sim, 2);
  runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1, aimAngle: 0 })]]));
  return s;
}

describe("a player on the deck", () => {
  test("its view is the tower's: its eyes that much higher, its screen leaned as far toward the aim as the deck's definition says", () => {
    const { sim } = yard();
    const s = climbed(sim, 0);
    const beyond = addAt(sim, 20.5, 12.2, { team: 1 });
    // Over the 2.2 m wall, well past it: seen from the deck, not from the ground.
    const up = playerView(sim, s.id);
    expect(up.eyes[0]!.z).toBeCloseTo(eyeHeight(s), 9);
    expect(up.eyes[0]!.z).toBeGreaterThan(2.2);
    expect(viewSeesSoldier(sim, up, beyond)).toBe(true);
    const ground = addAt(sim, s.x - 4, s.y, { team: 0 });
    expect(viewSeesSoldier(sim, playerView(sim, ground.id), beyond)).toBe(false);
    // Aiming far, its screen leans out to the deck's reach; a soldier on the ground beside it keeps the plain one.
    s.aim = 0;
    s.aimDist = 100;
    ground.aim = 0;
    ground.aimDist = 100;
    expect(playerScreen(sim, s).x).toBeCloseTo(s.x + DECK.reach, 6);
    expect(playerScreen(sim, ground).x).toBeCloseTo(ground.x, 9);
  });
});

describe("the watchtower's ladder", () => {
  test("E held at its back climbs it: anyone's E, 0.8 s — and from no other side", () => {
    const { sim, tower } = yard();
    const mate = addAt(sim, 8.5, 12, { team: 0 });
    const log = holdE(sim, mate, 0.5);
    expect(of(log, "busy")[0]).toMatchObject({ soldierId: mate.id, what: CLIMB.up, state: "start", time: DECK.climb });
    expect(mate.perch).toBe(-1);
    const up = holdE(sim, mate, 0.4);
    expect(of(up, "busy").map((b) => b.state)).toEqual(["done"]);
    expect(of(up, "building").map((b) => [b.what, b.by])).toEqual([["climbed", mate.id]]);
    expect(mate).toMatchObject({ perch: tower.id, lift: 1.2 });
    // On the deck, at the head of the ladder.
    expect(mate.x).toBeCloseTo(9 + DECK.margin, 5);
    expect(mate.y).toBeCloseTo(12, 5);
    expect(eyeHeight(mate)).toBeCloseTo(2.8, 9);
    expect(chestHeight(mate)).toBeCloseTo(2.4, 9);
    // From its south side: nothing to hold.
    const side = addAt(sim, 10, 13.6, { team: 0 });
    expect(of(holdE(sim, side, 1, -Math.PI / 2), "busy")).toHaveLength(0);
    expect(side.perch).toBe(-1);
    // An enemy climbs it as a friend does: a ladder is a ladder.
    const foe = addAt(sim, 8.5, 12.3, { team: 1 });
    holdE(sim, foe, DECK.climb + 0.1);
    expect(foe.perch).toBe(tower.id);
    // Two stand on it; the third finds no room.
    const third = addAt(sim, 8.5, 11.7, { team: 0 });
    expect(of(holdE(sim, third, 1), "busy")).toHaveLength(0);
    expect(onDeck(sim, tower).map((s) => s.id)).toEqual([mate.id, foe.id]);
  });

  test("a builder with the kit in hand climbs at the ladder, and takes the tower down from any other side", () => {
    const { sim, own, tower } = yard();
    own.x = 8.5;
    own.y = 12;
    const up = holdE(sim, own, DECK.climb + 0.1);
    expect(of(up, "busy")[0]).toMatchObject({ what: CLIMB.up });
    expect(own.perch).toBe(tower.id);
    const mate = builder(sim, 10, 13.6);
    runTicks(sim, ticks(0.6));
    expect(of(holdE(sim, mate, 0.5, -Math.PI / 2), "busy")[0]).toMatchObject({ what: "dismantle" });
  });

  test("on the deck he walks inside its rails and no further; E held brings him down to the ladder's foot", () => {
    const { sim, tower } = yard();
    const s = climbed(sim, 0);
    expect(s.x).toBeCloseTo(11 - DECK.margin, 5);
    runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveY: 1 })]]));
    expect(s.y).toBeCloseTo(13 - DECK.margin, 5);
    runTicks(sim, ticks(1.5), () => new Map([[s.id, cmd({ moveX: -1, moveY: -1 })]]));
    expect(s.x).toBeCloseTo(9 + DECK.margin, 9);
    expect(s.y).toBeCloseTo(11 + DECK.margin, 9);
    expect(s).toMatchObject({ perch: tower.id, lift: 1.2 });
    // (Stopped at the rails he is not running on against them.)
    expect(Math.hypot(s.vx, s.vy)).toBeLessThan(0.01);
    // Down.
    const log = holdE(sim, s, DECK.down + 0.1);
    expect(of(log, "busy").map((b) => [b.what, b.state])).toEqual([[CLIMB.down, "start"], [CLIMB.down, "done"]]);
    expect(of(log, "building").map((b) => b.what)).toEqual(["climbed-down"]);
    expect(s).toMatchObject({ perch: -1, lift: 0 });
    expect(s.x).toBeLessThan(9 - 0.29);
    expect(s.x).toBeGreaterThan(8);
    expect(eyeHeight(s)).toBeCloseTo(1.6, 9);
  });

  test("with no room at its foot he stays up; killed up there he falls to the foot; carried off, he is no longer on it", () => {
    const { sim, own, tower } = yard();
    const s = climbed(sim, 0);
    // The foot walled up: a wall along the tower's back.
    for (const ty of [11, 12]) putUp(sim, "blast-wall", own, 8.5, ty + 0.5);
    const log = holdE(sim, s, DECK.down + 0.2);
    expect(of(log, "building").map((b) => b.what)).toContain("no-room");
    expect(s.perch).toBe(tower.id);
    // Carried off by a jump: on the floor where he lands.
    warpSoldier(sim, s, 20.5, 20.5, { how: "test", item: "" } as never);
    runTicks(sim, 2);
    expect(s).toMatchObject({ perch: -1, lift: 0, x: 20.5, y: 20.5 });
    // Another, killed on the deck (the foot clear again).
    const fresh = buildSim();
    const o = builder(fresh, 4.5, 20.5);
    const t = putUp(fresh, "watchtower", o, 10, 12);
    const dead = climbed(fresh, 0);
    expect(dead.perch).toBe(t.id);
    dead.alive = false;
    dead.hp = 0;
    runTicks(fresh, 2);
    expect(dead).toMatchObject({ perch: -1, lift: 0 });
    expect(dead.x).toBeLessThan(9);
  });

  test("the tower brought down, whoever stood on it is on the floor, dazed", () => {
    const { sim, tower } = yard();
    const s = climbed(sim, 0);
    const foe = addAt(sim, 4.5, 4.5, { team: 1 });
    for (let i = 0; i < 2; i++) blast(sim, { id: -1, owner: foe.id, team: 1, item: "rpg", x: 10, y: 10.8, z: 0.2 }, RPG_BLAST);
    expect(built(sim).some((b) => b.id === tower.id)).toBe(false);
    expect(s).toMatchObject({ perch: -1, lift: 0 });
    if (s.alive) expect(statusOf(s, "dazed")).toBeDefined();
  });
});

describe("the line rule from a tower, both ways", () => {
  // The man stands at the deck's east rail (x 10.65): the wall's far edge is 2.35 m from him.
  // Eyes (2.8 → 1.6) clear its top when the other stands at least as far behind it again: beyond x 15.35.
  // Rounds (2.4 → 1.2) clear it when he stands six times that far off: beyond x 24.75.
  test("he sees over the wall whoever stands far enough behind it, and they see him: the same line", () => {
    const { sim } = yard();
    const man = climbed(sim, 0);
    expect(man.x).toBeCloseTo(10.65, 5);
    const far = addAt(sim, 20.5, 12.2, { team: 1 });
    const mid = addAt(sim, 16.5, 12.2, { team: 1 });
    const close = addAt(sim, 14.2, 12.2, { team: 1 });
    expect(canSee(sim, man, far)).toBe(true);
    expect(canSee(sim, far, man)).toBe(true);
    expect(canSee(sim, man, mid)).toBe(true);
    expect(canSee(sim, mid, man)).toBe(true);
    // Too close behind it: in its shadow, both ways.
    expect(canSee(sim, man, close)).toBe(false);
    expect(canSee(sim, close, man)).toBe(false);
    // The rule itself, at the edge: a line from 2.8 m to 1.6 m clears a 2.2 m top at the midpoint.
    expect(clearLine(sim.map, man.x, man.y, 2.8, 15.5, 12.2, 1.6)).toBe(true);
    expect(clearLine(sim.map, man.x, man.y, 2.8, 15.2, 12.2, 1.6)).toBe(false);
    // Crouched on the deck (his eye 2.3 m) he still sees the far one, and no longer the middle one.
    runTicks(sim, 20, () => new Map([[man.id, cmd({ aimAngle: 0, buttons: BUTTON.Crouch })]]));
    expect(eyeHeight(man)).toBeCloseTo(2.3, 9);
    expect(canSee(sim, man, far)).toBe(false);
    expect(clearLine(sim.map, man.x, man.y, 2.3, 36.5, 12.2, 1.6)).toBe(true);
  });

  test("and not from the ground: stepped down, he sees none of them, nor they him", () => {
    const { sim } = yard();
    const man = climbed(sim, 0);
    const far = addAt(sim, 20.5, 12.2, { team: 1 });
    expect(canSee(sim, man, far)).toBe(true);
    runTicks(sim, ticks(1), () => new Map([[man.id, cmd({ moveX: -1 })]]));
    holdE(sim, man, DECK.down + 0.1);
    expect(man.perch).toBe(-1);
    expect(canSee(sim, man, far)).toBe(false);
    expect(canSee(sim, far, man)).toBe(false);
    // Nor would a man standing on the floor where the tower's east rail is.
    expect(clearLine(sim.map, 10.65, 12, 1.6, 20.5, 12.2, 1.6)).toBe(false);
  });

  test("he shoots over it whoever stands far enough off — and is shot from there; nearer, the rounds strike the wall", () => {
    const { sim } = yard();
    const man = climbed(sim, 0, "carbine");
    const far = addAt(sim, 33.5, 12, { team: 1, primary: "carbine" });
    const mid = addAt(sim, 18.5, 14.5, { team: 1 });
    // The bots' own question (would a round reach?) says the same as the rounds do.
    expect(reaches(sim.map, man.x, man.y, chestHeight(man), far.x, far.y, far.radius, chestHeight(far))).toBe(true);
    expect(reaches(sim.map, far.x, far.y, chestHeight(far), man.x, man.y, man.radius, chestHeight(man))).toBe(true);
    expect(reaches(sim.map, man.x, man.y, chestHeight(man), mid.x, mid.y, mid.radius, chestHeight(mid))).toBe(false);
    // Down at the far one: hit.
    const down = runTicks(sim, 14, () => new Map([[man.id, cmd({ aimAngle: 0, aimDist: 22.8, buttons: BUTTON.Fire })]]));
    expect(of(down, "hit").some((h) => h.targetId === far.id)).toBe(true);
    // The far one's fire back: up over the wall, over the parapet, into him.
    const hp = man.hp;
    const up = runTicks(sim, 14, () => new Map([[far.id, cmd({ aimAngle: Math.PI, aimDist: 22.8, buttons: BUTTON.Fire })]]));
    expect(of(up, "hit").some((h) => h.targetId === man.id)).toBe(true);
    expect(man.hp).toBeLessThan(hp);
    expect(of(up, "buildingHit").filter((h) => h.def === "watchtower")).toHaveLength(0);
    // At the middle one: he sees him, and his rounds come down into the wall.
    expect(canSee(sim, man, mid)).toBe(true);
    const aim = Math.atan2(mid.y - man.y, mid.x - man.x);
    const short = runTicks(sim, 14, () => new Map([[man.id, cmd({ aimAngle: aim, aimDist: Math.hypot(mid.x - man.x, mid.y - man.y), buttons: BUTTON.Fire })]]));
    expect(of(short, "hit").filter((h) => h.targetId === mid.id)).toHaveLength(0);
    expect(of(short, "buildingHit").some((h) => h.def === "blast-wall")).toBe(true);
  });

  test("crouched on the deck he is behind its parapet for everyone on the ground, and stands up to shoot over it", () => {
    const sim = buildSim();
    const own = builder(sim, 4.5, 20.5);
    putUp(sim, "watchtower", own, 10, 12);
    const man = climbed(sim, 0, "carbine");
    const far = addAt(sim, 30.5, 12, { team: 1, primary: "carbine" });
    const crouching = () => (man.crouch > 0.5 ? BUTTON.Crouch : 0);
    const foeFires = () => runTicks(sim, 14, () => new Map([[far.id, cmd({ aimAngle: Math.PI, aimDist: 19.85, buttons: BUTTON.Fire })], [man.id, cmd({ aimAngle: 0, buttons: crouching() })]]));
    const manFires = () => runTicks(sim, 14, () => new Map([[man.id, cmd({ aimAngle: 0, aimDist: 19.85, buttons: BUTTON.Fire | crouching() })]]));
    // Standing: the far one's rounds clear the parapet (2.1 m) on their way up to his chest (2.4 m).
    expect(of(foeFires(), "hit").some((h) => h.targetId === man.id)).toBe(true);
    // Crouched: his chest is at 2 m, under the parapet's top — the rounds strike the tower.
    runTicks(sim, 20, () => new Map([[man.id, cmd({ aimAngle: 0, buttons: BUTTON.Crouch })]]));
    expect(chestHeight(man)).toBeCloseTo(2.0, 9);
    const covered = foeFires();
    expect(of(covered, "hit").filter((h) => h.targetId === man.id)).toHaveLength(0);
    expect(of(covered, "buildingHit").some((h) => h.def === "watchtower" && h.damage > 0)).toBe(true);
    // And his own, from the crouch, strike it too: no one-way shield.
    const low = manFires();
    expect(of(low, "hit").filter((h) => h.targetId === far.id)).toHaveLength(0);
    expect(of(low, "buildingHit").some((h) => h.def === "watchtower")).toBe(true);
    // Standing again, his rounds go over it.
    runTicks(sim, 20, () => new Map([[man.id, cmd({ aimAngle: 0 })]]));
    const over = manFires();
    expect(of(over, "hit").some((h) => h.targetId === far.id)).toBe(true);
    expect(of(over, "buildingHit")).toHaveLength(0);
  });

  test("a bot's sight is the same rule: on the tower it sees over the wall, and one behind the wall sees it up there", () => {
    const { sim, tower } = yard();
    const bot = addAt(sim, 10.65, 12, { team: 0, isBot: true, primary: "carbine" });
    bot.perch = tower.id;
    bot.lift = 1.2;
    const foe = addAt(sim, 20.5, 12.2, { team: 1, isBot: true, primary: "carbine" });
    const hidden = addAt(sim, 14.2, 13.2, { team: 1, isBot: true, primary: "carbine" });
    expect(canSee(sim, bot, foe)).toBe(true);
    expect(canSee(sim, foe, bot)).toBe(true);
    expect(canSee(sim, bot, hidden)).toBe(false);
    expect(canSee(sim, hidden, bot)).toBe(false);
    // Left to themselves they find each other: the one on the ground takes the tower's bot for its target.
    runTicks(sim, ticks(2));
    expect(foe.bot!.targetId === bot.id || bot.bot!.targetId === foe.id).toBe(true);
    expect(bot.perch).toBe(tower.id);
  });
});
