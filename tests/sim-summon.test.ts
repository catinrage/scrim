/**
 * What is raised (sim/summons/, sim/items/raise.ts) through the Bonecaller (content/arcana/nature.ts): a body lies
 * where a soldier fell, for a while; Fire held on an enemy's raises it as a skeleton — a soldier of its caller's
 * side with a lifetime, added in the middle of a match —, which stands up, hunts the nearest enemy and falls apart
 * when its time is up; and that it is never a player: in no score, never respawned, counted by no mode, re-added by
 * no reset, nobody's to take control of.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ACTORS, ITEMS, PROFILES } from "../src/sim/content";
import { BONE, BONECALLER, BONECALLER_RAISES, SKELETON, SKELETON_LIFE } from "../src/sim/content/arcana/nature";
import { applyDamage } from "../src/sim/damage/damage";
import { heldDef } from "../src/sim/items/inventory";
import { raiseOf } from "../src/sim/items/raise";
import { NO_RESPAWN } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { creditOf, players, summoned } from "../src/sim/summons/bond";
import { quarry } from "../src/sim/summons/brain";
import { bodyOf, REMAINS_TIME } from "../src/sim/summons/remains";
import { collapse, raise } from "../src/sim/summons/summon";
import { MATCH, type MatchState } from "../src/sim/teams/match";
import { soldierLead } from "../src/sim/teams/mode-dm";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { parseMap } from "../src/sim/map-parser";
import { addAt, arm, cmd, of, RANGE, RANGE_DEF, rangeSim, runTicks, setRules, type Logged } from "./sim-fixtures";

/** The range with a wall across the firing line at x 13 (y 2–6): what stands east of it is out of sight from the west. */
const WALLED = parseMap({ ...RANGE_DEF, id: "test-summon-wall", map: RANGE_DEF.map.map((row, y) => (y >= 2 && y <= 6 ? `${row.slice(0, 13)}#${row.slice(14)}` : row)) });

const WAND = BONECALLER.id;
const RAISE = raiseOf(BONECALLER)!;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const W = Math.PI;

/** A range where the dead stay down a long while (nothing respawns under a test), nobody is protected, and bots think. */
const sim0 = (rules: Parameters<typeof rangeSim>[0] = {}): Sim => rangeSim({ ...rules, rules: { spawnProtection: 0, respawnDelay: 600, botRespawnDelay: 600, botsAi: true, botsFire: true, ...rules.rules } });

/** Kill `victim` with a blow of `by`'s travelling east. */
const kill = (sim: Sim, victim: Soldier, by = -1): number => applyDamage(sim, victim.id, blow({ damage: 500, attackerId: by, source: "carbine", angle: 0, x: victim.x, y: victim.y }));

/** A caller at (10.5, 4.5) with the Bonecaller up, and an enemy's body 5 m east of it (fallen eastward). */
function scene(sim: Sim = sim0()) {
  const caller = addAt(sim, 10.5, 4.5);
  arm(sim, caller, WAND);
  caller.drawTimer = 0;
  const foe = addAt(sim, 15.5, 4.5, { team: 1, aim: W });
  kill(sim, foe);
  return { sim, caller, foe };
}

/** `caller` holds Fire on the point `dist` m along `aim` for `seconds`. */
const call = (sim: Sim, caller: Soldier, seconds: number, aim = 0, dist = 5): Logged[] => runTicks(sim, ticks(seconds), () => new Map([[caller.id, cmd({ aimAngle: aim, aimDist: dist, buttons: BUTTON.Fire })]]));

/** The scene's body raised: the log of it, and the skeleton. */
function raised(sim: Sim = sim0()) {
  const s = scene(sim);
  const log = call(s.sim, s.caller, RAISE.time + 2 * TICK_DT);
  const up = s.sim.state.soldiers.find((o) => o.summon)!;
  return { ...s, log, up };
}

describe("a body where a soldier fell", () => {
  test("it lies where it stood, along the blow, for half a minute — through its respawn; a later death takes its place", () => {
    const sim = sim0({ rules: { respawnDelay: 1 } });
    const s = addAt(sim, 20.5, 4.5, { team: 1 });
    expect(s.fell).toBeNull();
    kill(sim, s);
    expect(s.fell).toEqual({ x: 20.5, y: 4.5, angle: 0, life: 1, at: sim.state.time, raised: false });
    expect(bodyOf(sim, s)).toBe(s.fell);
    // It respawns elsewhere: its body is still there.
    runTicks(sim, ticks(1.2));
    expect(s.alive).toBe(true);
    expect(bodyOf(sim, s)).toMatchObject({ x: 20.5, y: 4.5, life: 1 });
    // Too long ago: nothing raises it.
    runTicks(sim, ticks(REMAINS_TIME - 1));
    expect(bodyOf(sim, s)).toBeNull();
    // It dies again, somewhere else: that is its body now.
    s.x = 30.5;
    kill(sim, s);
    expect(bodyOf(sim, s)).toMatchObject({ x: 30.5, life: 2 });
  });
});

describe("the Bonecaller", () => {
  test("its definition: a sidearm that raises a skeleton for 15 s — two souls, one back every 8 s; bone, a hunter, a knife", () => {
    expect(BONECALLER).toMatchObject({ category: "secondary", aim: "floor", ammo: { magazine: 2, reserve: 0, regen: 0.125 } });
    expect(RAISE).toMatchObject({ kind: "raise", time: 0.7, range: 14, reach: 2.2, summon: { actor: "skeleton", kit: ["knife"], life: 15, rise: 0.9, bones: 6, max: 2 } });
    expect(SKELETON_LIFE).toBe(15);
    expect(ACTORS.get("skeleton")).toMatchObject({ hp: 70, profile: "dry-bone", speed: 1.1, brain: "hunter" });
    expect(PROFILES.get("dry-bone").scale).toMatchObject({ bullet: 0.6, pellet: 0.6, explosive: 1.25, melee: 1.5, gas: 0, bleed: 0 });
    expect(ITEMS.get(BONECALLER_RAISES.kit[0]).fire?.kind).toBe("melee");
    expect(BONE.id).toBe(SKELETON.profile);
  });

  test("Fire held 0.7 s on an enemy's body raises it: a skeleton of its caller's side where it fell, facing back along the fall, a soul spent", () => {
    const { sim, caller, foe } = scene();
    const early = call(sim, caller, RAISE.time - 3 * TICK_DT);
    expect(of(early, "busy")).toEqual([expect.objectContaining({ soldierId: caller.id, what: "raise", item: WAND, state: "start", time: RAISE.time })]);
    expect(sim.state.soldiers).toHaveLength(2);
    const log = call(sim, caller, 5 * TICK_DT);
    expect(sim.state.soldiers).toHaveLength(3);
    const up = sim.state.soldiers[2]!;
    expect(up).toMatchObject({ name: "Skeleton", team: caller.team, isBot: true, alive: true, actor: "skeleton", hp: 70, x: 15.5, y: 4.5, spawnGuard: 0, kills: 0 });
    // (Facing back along the fall: its caller's aim, on the grid the sim holds an aim to — sim/command.ts.)
    expect(up.aim).toBeCloseTo(W, 4);
    expect(up.summon).toMatchObject({ master: caller.id, item: WAND, rise: 0.9, bones: 6 });
    expect(up.summon!.left).toBeGreaterThan(SKELETON_LIFE - 0.1);
    expect(heldDef(up).id).toBe("knife");
    expect(up.items.map((it) => it.def)).toEqual(["knife"]);
    expect(up.bot).not.toBeNull();
    expect(summoned(up)).toBe(true);
    expect(players(sim.state).map((s) => s.id)).toEqual([caller.id, foe.id]);
    // Said, in order: the call made, it is there, it rises out of that body.
    const said = log.filter((e) => e.type === "use" || e.type === "spawn" || e.type === "raise").map((e) => e.type);
    expect(said).toEqual(["use", "spawn", "raise"]);
    expect(of(log, "spawn")[0]).toMatchObject({ soldierId: up.id, team: caller.team, x: 15.5, y: 4.5 });
    expect(of(log, "raise")[0]).toMatchObject({ soldierId: caller.id, item: WAND, summonId: up.id, bodyId: foe.id, life: 1, x: 15.5, y: 4.5, angle: 0, rise: 0.9 });
    // The body is gone: nothing raises it twice. A soul is spent.
    expect(foe.fell!.raised).toBe(true);
    expect(bodyOf(sim, foe)).toBeNull();
    expect(caller.items.find((it) => it.def === WAND)!.mag).toBe(1);
    runTicks(sim, 2);
    const again = call(sim, caller, 0.2);
    expect(of(again, "callRefused")[0]).toMatchObject({ soldierId: caller.id, item: WAND, reason: "body" });
    expect(sim.state.soldiers).toHaveLength(3);
  });

  test("the body its aim means: within 2.2 m of the aim point, the nearest; an enemy's only; in range; in sight; not long dead", () => {
    // The aim 2 m short of the body: still it. 3 m off: no body there.
    const near = scene();
    call(near.sim, near.caller, RAISE.time + 2 * TICK_DT, 0, 3.2);
    expect(near.sim.state.soldiers.some((s) => s.summon)).toBe(true);
    const far = scene();
    const missed = call(far.sim, far.caller, 0.3, 0, 2);
    expect(of(missed, "callRefused")[0]).toMatchObject({ reason: "body" });
    expect(of(missed, "busy")).toEqual([]);
    // A friend's body is not raised.
    const own = sim0();
    const c = addAt(own, 10.5, 4.5);
    arm(own, c, WAND);
    c.drawTimer = 0;
    kill(own, addAt(own, 15.5, 4.5, { team: 0 }));
    expect(of(call(own, c, 0.3), "callRefused")[0]).toMatchObject({ reason: "body" });
    // Further than 14 m.
    const long = sim0();
    const d = addAt(long, 10.5, 4.5);
    arm(long, d, WAND);
    d.drawTimer = 0;
    kill(long, addAt(long, 26.5, 4.5, { team: 1 }));
    expect(of(call(long, d, 0.3, 0, 16), "callRefused")[0]).toMatchObject({ reason: "range" });
    // A body behind a wall: one it does not see.
    const walled = scene(sim0({ map: WALLED }));
    expect(of(call(walled.sim, walled.caller, 0.3), "callRefused")[0]).toMatchObject({ reason: "unseen" });
    expect(walled.sim.state.soldiers).toHaveLength(2);
    // Half a minute on, the body is no more.
    const old = scene();
    runTicks(old.sim, ticks(REMAINS_TIME + 0.5));
    expect(of(call(old.sim, old.caller, 0.3), "callRefused")[0]).toMatchObject({ reason: "body" });
  });

  test("let go early, or struck, the call is broken and nothing rises; out of souls it only clicks; one gathers again in 8 s", () => {
    const { sim, caller, foe } = scene();
    call(sim, caller, RAISE.time - 0.2);
    const released = runTicks(sim, 2, () => new Map([[caller.id, cmd({ aimAngle: 0, aimDist: 5 })]]));
    expect(of(released, "busy")[0]).toMatchObject({ what: "raise", state: "cancel" });
    expect(sim.state.soldiers).toHaveLength(2);
    expect(bodyOf(sim, foe)).not.toBeNull();
    // A blow breaks it.
    runTicks(sim, 2);
    call(sim, caller, 0.3);
    expect(caller.busy?.what).toBe("raise");
    applyDamage(sim, caller.id, blow({ damage: 5 }));
    expect(caller.busy).toBeNull();
    // No souls: a dry click, nothing started.
    const wand = caller.items.find((it) => it.def === WAND)!;
    wand.mag = 0;
    wand.regen = 0;
    runTicks(sim, 2);
    const dry = call(sim, caller, 0.2);
    expect(of(dry, "dryfire")).toHaveLength(1);
    expect(caller.busy).toBeNull();
    // One comes back after 8 s at rest.
    runTicks(sim, ticks(8.1));
    expect(wand.mag).toBe(1);
  });
});

describe("a skeleton", () => {
  test("it stands up for 0.9 s — it does nothing meanwhile — then goes for the nearest enemy and stabs it; the blows are its own", () => {
    const sim = sim0();
    const { caller, up } = raised(sim);
    // An enemy 3 m west of it, standing still: the nearest (the one whose body it was is dead).
    const prey = addAt(sim, 12.5, 6.5, { team: 1 });
    const other = addAt(sim, 40.5, 6.5, { team: 1 });
    prey.hp = 100;
    expect(quarry(sim, up)).toBe(prey);
    const at = { x: up.x, y: up.y };
    const rising = runTicks(sim, ticks(BONECALLER_RAISES.rise - 0.1));
    expect([up.x, up.y]).toEqual([at.x, at.y]);
    expect(of(rising, "melee")).toEqual([]);
    const log = runTicks(sim, ticks(4));
    // It walked to it and struck: its own blows (a `hit` names the skeleton, with its knife).
    const hits = of(log, "hit").filter((e) => e.targetId === prey.id);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]).toMatchObject({ attackerId: up.id, source: "knife" });
    // (From within its blade's reach of it: it had to walk there.)
    expect(Math.hypot(hits[0]!.x - prey.x, hits[0]!.y - prey.y)).toBeLessThan(0.5);
    // The kill is its caller's, by the Bonecaller: on the feed, on the scoreboard and for its side.
    const [death] = of(log, "death");
    expect(death).toMatchObject({ victimId: prey.id, killerId: caller.id, source: WAND });
    expect(death!.summon).toBeUndefined();
    expect([caller.kills, up.kills, sim.state.teams[0]!.score]).toEqual([1, 0, 1]);
    // Then the next nearest.
    expect(quarry(sim, up)).toBe(other);
  });

  test("its time up, it falls apart: a death nobody dealt and nobody scores; its bones lie 6 s and it is gone from the roster", () => {
    const { sim, caller, foe, up, log: before } = raised();
    const id = up.id;
    const raisedAt = of(before, "raise")[0]!.at;
    // A moment before its time it still stands.
    runTicks(sim, ticks(SKELETON_LIFE - 0.2));
    expect(up.alive).toBe(true);
    const log = runTicks(sim, ticks(0.3));
    const [death] = of(log, "death");
    expect(death).toMatchObject({ victimId: id, victimKind: "soldier", killerId: -1, source: "world", summon: WAND });
    // 15 s after it was raised, to the tick (it has had that many turns).
    expect(Math.abs(death!.at - raisedAt - ticks(SKELETON_LIFE))).toBeLessThanOrEqual(1);
    expect(up).toMatchObject({ alive: false, hp: 0, respawnTimer: NO_RESPAWN, fell: null });
    expect([caller.kills, foe.kills, sim.state.teams[0]!.score, sim.state.teams[1]!.score]).toEqual([0, 0, 0, 0]);
    // Nothing brings it back: not the clock, not a key.
    const lying = runTicks(sim, ticks(BONECALLER_RAISES.bones - 0.5), () => new Map([[id, cmd({ buttons: BUTTON.Respawn })]]));
    expect(up.alive).toBe(false);
    expect(of(lying, "spawn")).toEqual([]);
    const gone = runTicks(sim, ticks(0.6));
    expect(of(gone, "leave")).toEqual([{ type: "leave", soldierId: id, at: expect.any(Number) }]);
    expect(sim.soldier(id)).toBeUndefined();
    expect(sim.state.soldiers.map((s) => s.id)).toEqual([caller.id, foe.id]);
  });

  test("killed, it scores for nobody: no kill, no point, no assist; and what it took off a foe is its caller's part", () => {
    const sim = sim0({ rules: { botsAi: false } });
    const { caller, up } = raised(sim);
    const enemy = addAt(sim, 20.5, 6.5, { team: 1 });
    const helper = addAt(sim, 22.5, 6.5, { team: 1 });
    applyDamage(sim, up.id, blow({ damage: 45, attackerId: helper.id, source: "carbine" }));
    const dealt = applyDamage(sim, up.id, blow({ damage: 500, attackerId: enemy.id, source: "carbine" }));
    // (Bone: a round does 60 % of what it would to flesh.)
    expect(dealt).toBe(300);
    expect(up.alive).toBe(false);
    expect([enemy.kills, helper.assists, sim.state.teams[1]!.score, caller.deaths]).toEqual([0, 0, 0, 0]);
    expect(sim.log.filter((e) => e.type === "death")[0]).toMatchObject({ victimId: up.id, killerId: enemy.id, summon: WAND });
    expect((sim.log.filter((e) => e.type === "death")[0] as { assisterId?: number }).assisterId).toBeUndefined();
    // Its blows on a foe count for its caller: the assist, when someone else finishes it.
    const second = raised(sim0({ rules: { botsAi: false } }));
    const prey = addAt(second.sim, 20.5, 6.5, { team: 1 });
    const mate = addAt(second.sim, 8.5, 6.5, { team: 0 });
    applyDamage(second.sim, prey.id, blow({ damage: 60, attackerId: second.up.id, source: "knife", type: "blade" }));
    expect(prey.ledger).toEqual([expect.objectContaining({ by: second.caller.id })]);
    applyDamage(second.sim, prey.id, blow({ damage: 500, attackerId: mate.id, source: "carbine" }));
    expect([mate.kills, second.caller.assists, second.up.assists]).toEqual([1, 1, 0]);
    // Whose a blow is: the summon's is its master's with the item; anyone else's is its own.
    const b = blow({ attackerId: second.up.id, source: "knife" });
    expect(creditOf(second.sim.state, b)).toMatchObject({ attackerId: second.caller.id, source: WAND });
    const mine = blow({ attackerId: mate.id, source: "carbine" });
    expect(creditOf(second.sim.state, mine)).toBe(mine);
  });

  test("two a caller: a third raised, the oldest falls; its caller gone from the match, they all fall", () => {
    const sim = sim0({ rules: { botsAi: false, noReloads: true } });
    const caller = addAt(sim, 10.5, 4.5);
    arm(sim, caller, WAND);
    caller.drawTimer = 0;
    const bodies = [13.5, 16.5, 19.5].map((x) => addAt(sim, x, 4.5, { team: 1 }));
    for (const b of bodies) kill(sim, b);
    const ups: Soldier[] = [];
    for (const b of bodies) {
      runTicks(sim, 2);
      call(sim, caller, RAISE.time + 2 * TICK_DT, 0, b.x - caller.x);
      ups.push(sim.state.soldiers.at(-1)!);
    }
    expect(ups.map((u) => u.summon !== null)).toEqual([true, true, true]);
    expect(ups.map((u) => u.alive)).toEqual([false, true, true]);
    // The caller leaves: the two that stand fall this tick.
    sim.removeSoldier(caller.id);
    runTicks(sim, 1);
    expect(ups.map((u) => u.alive)).toEqual([false, false, false]);
  });

  test("no player: a reset does not bring it back, a new match dismisses it, no standing counts it, and nobody takes control of it", () => {
    const { sim, caller, up } = raised();
    expect(sim.takeControl(caller.id, up.id)).toBe(false);
    expect(up.isBot).toBe(true);
    sim.reset();
    expect(sim.state.soldiers.some((s) => s.summon)).toBe(false);
    expect(sim.state.soldiers).toHaveLength(2);
    // A team deathmatch: the skeleton is gone when the next match begins, standing or not.
    const tdm = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 }, rules: { spawnProtection: 0, botsAi: false } });
    const a = addAt(tdm, 10.5, 4.5, { team: 0 });
    const x = addAt(tdm, 15.5, 4.5, { team: 1 });
    kill(tdm, x, a.id);
    const bones = raise(tdm, a, WAND, BONECALLER_RAISES, 15.5, 4.5, W)!;
    runTicks(tdm, 1);
    expect((tdm.state.mode.state as MatchState).phase).toBe(MATCH.Over);
    const log = runTicks(tdm, ticks(1.1));
    expect((tdm.state.mode.state as MatchState).match).toBe(2);
    expect(tdm.soldier(bones.id)).toBeUndefined();
    expect(of(log, "spawn").map((e) => e.soldierId)).toEqual([a.id, x.id]);
    expect(of(log, "leave").map((e) => e.soldierId)).toEqual([bones.id]);
    // A deathmatch's lead is its players'.
    const dm = new Sim(RANGE, { mode: "dm", rules: { spawnProtection: 0, botsAi: false } });
    const p = addAt(dm, 10.5, 4.5, { team: 0 });
    const q = addAt(dm, 15.5, 4.5, { team: 0 });
    raise(dm, p, WAND, BONECALLER_RAISES, 20.5, 4.5, 0);
    kill(dm, q, p.id);
    expect(soldierLead(dm)).toEqual({ leader: p.id, score: 1, tied: false });
  });

  test("let go by hand, it falls like any other; a skeleton leaves no body to raise", () => {
    const { sim, up } = raised(sim0({ rules: { botsAi: false } }));
    collapse(sim, up);
    expect(up.alive).toBe(false);
    expect(up.fell).toBeNull();
    expect(sim.log.some((e) => e.type === "death" && e.victimId === up.id)).toBe(true);
    // Falling twice is nothing.
    const n = sim.log.length;
    collapse(sim, up);
    expect(sim.log.length).toBe(n);
  });

  test("the same commands, the same raising and the same hunt", () => {
    const run = (): string => {
      const sim = sim0();
      const { up } = raised(sim);
      addAt(sim, 12.5, 6.5, { team: 1 });
      const log = runTicks(sim, ticks(6));
      return JSON.stringify([of(log, "hit"), up.x, up.y, sim.stateHash()]);
    };
    expect(run()).toBe(run());
  });
});

describe("a skeleton among bots, and in a free-for-all", () => {
  test("enemy bots fight it as they fight anyone, and it them: nothing breaks, and the same fight plays the same", () => {
    const run = (): { hash: number | string; struck: number; took: number } => {
      const sim = sim0();
      const { up } = raised(sim);
      const bots = [addAt(sim, 24.5, 3.5, { team: 1, isBot: true }), addAt(sim, 26.5, 5.5, { team: 1, isBot: true })];
      const log = runTicks(sim, ticks(9));
      const ids = new Set(bots.map((b) => b.id));
      return { hash: sim.stateHash(), struck: of(log, "hit").filter((e) => e.attackerId === up.id && ids.has(e.targetId)).length, took: of(log, "hit").filter((e) => e.targetId === up.id).length };
    };
    const a = run();
    // They saw it coming and shot at it; whether it got to them or fell first, it was a fight.
    expect(a.took + a.struck).toBeGreaterThan(0);
    expect(run()).toEqual(a);
  });

  test("in a deathmatch — everyone on one side that is its own enemy — it never turns on the one that raised it, nor on that one's other skeleton", () => {
    const dm = new Sim(RANGE, { mode: "dm", rules: { spawnProtection: 0, botsAi: true, botsFire: true, respawnDelay: 600, botRespawnDelay: 600 } });
    const p = addAt(dm, 10.5, 4.5, { team: 0 });
    const other = addAt(dm, 30.5, 4.5, { team: 0 });
    const a = raise(dm, p, WAND, BONECALLER_RAISES, 12.5, 4.5, 0)!;
    const b = raise(dm, p, WAND, BONECALLER_RAISES, 12.5, 6.5, 0)!;
    expect([quarry(dm, a), quarry(dm, b)]).toEqual([other, other]);
    const log = runTicks(dm, ticks(3));
    expect(of(log, "hit").filter((e) => e.targetId === p.id || e.targetId === a.id || e.targetId === b.id)).toEqual([]);
    expect(p.hp).toBe(100);
    // Its master gone from its sights and nobody else left: it stands.
    dm.removeSoldier(other.id);
    expect(quarry(dm, a)).toBeNull();
  });
});

describe("rules that hold a skeleton", () => {
  test("with the bots' fire off it closes in and does not strike; with their AI off it stands", () => {
    const sim = sim0({ rules: { botsFire: false } });
    const { up } = raised(sim);
    const prey = addAt(sim, 12.5, 6.5, { team: 1 });
    const log = runTicks(sim, ticks(4));
    expect(Math.hypot(up.x - prey.x, up.y - prey.y)).toBeLessThan(1.5);
    expect(of(log, "melee")).toEqual([]);
    setRules(sim, { botsAi: false });
    prey.x = 30.5;
    // (It comes to rest first.)
    runTicks(sim, ticks(0.5));
    const at = up.x;
    runTicks(sim, ticks(1));
    expect(up.x).toBe(at);
  });
});
