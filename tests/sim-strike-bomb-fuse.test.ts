/**
 * A planted bomb (docs/plan M6.4; sim/strike/bomb.ts, bomb-fuse.ts): defused by a defender's held E — 10 s, 5 with a
 * kit, lost to a step, a blow or a let-go and begun again from nothing by anyone —, or run out: the beeps quickening,
 * the round the attackers' and then the blast. The ties and the edges: a defuse that finishes as the fuse does loses;
 * a planted bomb outlives its attackers; a round won by killing the defenders ends at once.
 */
import { describe, expect, test } from "bun:test";
import { C4, DEFUSE_TAG } from "../src/sim/content/strike-bomb";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus } from "../src/sim/damage/status";
import { putIn } from "../src/sim/loadout";
import { beepGap, defusable, defuseTime, lastBeep } from "../src/sim/strike/bomb-read";
import { BOMB_STATE, DEFUSE_BOMB } from "../src/sim/strike/bomb-types";
import { buy, refund } from "../src/sim/strike/buy";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STANDBY } from "../src/sim/strike/reset";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";
import { interactable } from "../src/sim/world/interact";
import { blow } from "./damage-fixtures";
import { of, runTicks, type Logged } from "./sim-fixtures";
import { bombsOf, DEFUSE, FUSE, holdUse, KIT, letGo, plantedRound, stand, ticks, useCmd } from "./strike-bomb-fixtures";
import { kill, QUICK, sides, strike, strikeSim, until } from "./strike-fixtures";

const busyOf = (log: readonly Logged[]) => of(log, "busy").map((e) => [e.what, e.state, e.reason ?? ""]);

/** A planted round with defender `d` standing an arm's reach from the bomb. */
function atTheBomb(n = 2) {
  const round = plantedRound(n);
  const d = round.def[0]!;
  stand(round.sim, d, round.bomb.x + 0.8, round.bomb.y);
  return { ...round, d, other: round.def[1] ?? null };
}

describe("defusing", () => {
  test("a defender's E held for 10 s at the bomb: the round is the defenders', by 'defused', the defuser paid $300 and the win's $3,500", () => {
    const { sim, bomb, d, att, carrier } = atTheBomb();
    const planter = carrier.money;
    expect(interactable(sim, d)).toBe(bomb);
    const start = holdUse(sim, d, 0.1);
    expect(busyOf(start)).toEqual([[DEFUSE_BOMB, "start", ""]]);
    expect(d.busy).toMatchObject({ what: DEFUSE_BOMB, total: DEFUSE, entity: bomb.id });
    // He is seen to be at it: the bomb says who.
    expect(bomb.defuser).toBe(d.id);
    holdUse(sim, d, DEFUSE - 0.3);
    expect([strike(sim).phase, bomb.state]).toEqual([STRIKE_PHASE.Live, BOMB_STATE.Planted]);
    const end = holdUse(sim, d, 0.3);
    expect(busyOf(end)).toEqual([[DEFUSE_BOMB, "done", ""]]);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
    expect(bomb).toMatchObject({ state: BOMB_STATE.Defused, until: -1, defuser: -1 });
    expect(strike(sim).objective.side).toBe(-1);
    expect(of(end, "bomb").map((e) => [e.what, e.by])).toEqual([["defused", d.id]]);
    expect(of(end, "strike").map((e) => [e.what, e.note, e.by])).toEqual([["won", "defused", d.id]]);
    // 800 to start, then the win (3,500 for an objective), then the bonus; the losers the ladder's second rung, the planter his bonus too.
    expect(d.money).toBe(800 + 3500 + 300);
    expect(carrier.money).toBe(planter + 1900);
    expect(att.find((s) => s.id !== carrier.id)!.money).toBe(800 + 1900);
    expect(of(end, "money").filter((e) => e.soldierId === d.id).map((e) => [e.why, e.amount])).toEqual([["won", 3500], ["defused", 300]]);
    // A defused bomb does not tick, and is gone with the next round's.
    runTicks(sim, ticks(0.5));
    expect(of(runTicks(sim, ticks(0.3)), "noise")).toEqual([]);
    expect(strikeProblems(sim.state)).toEqual([]);
    until(sim, STRIKE_PHASE.Freeze);
    expect(bomb.dead).toBe(true);
  });

  test("with a kit it takes 5 s: the kit is an item tagged the way the bomb asks, bought in the buy zone and carried like any", () => {
    const { sim, d, bomb } = atTheBomb();
    expect([defuseTime(d, bomb), C4.defuse.tool]).toEqual([DEFUSE, DEFUSE_TAG]);
    putIn(sim.state, d, "defuse-kit");
    expect(defuseTime(d, bomb)).toBe(KIT);
    holdUse(sim, d, 0.1);
    expect(d.busy).toMatchObject({ what: DEFUSE_BOMB, total: KIT });
    holdUse(sim, d, KIT - 0.2);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    holdUse(sim, d, 0.2);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, reason: "defused" });
  });

  test("the kit is bought as any item is — in the buy zone, 400, a defender's, one at a time, carried and not raised — and given back unused", () => {
    const sim = strikeSim(QUICK);
    const [[a], [d]] = sides(sim);
    d!.money = 1000;
    a!.money = 1000;
    const hand = d!.hand;
    expect([buy(sim, strike(sim), a!, "defuse-kit"), buy(sim, strike(sim), d!, "defuse-kit")]).toEqual(["side", ""]);
    expect([d!.money, d!.items.filter((it) => it.def === "defuse-kit").length, d!.hand]).toEqual([600, 1, hand]);
    expect(buy(sim, strike(sim), d!, "defuse-kit")).toBe("room");
    expect([refund(sim, strike(sim), d!, "defuse-kit"), d!.money, d!.items.some((it) => it.def === "defuse-kit")]).toEqual(["", 1000, false]);
  });

  test("the work is lost to a let-go, a step and a blow — nothing else is: the bomb, the fuse, the objective stand — and anyone begins again from nothing", () => {
    const { sim, bomb, d, other, att } = atTheBomb(2);
    holdUse(sim, d, 4);
    expect(d.busy?.left).toBeCloseTo(DEFUSE - 4, 1);
    expect(busyOf(letGo(sim, 0.02))).toEqual([[DEFUSE_BOMB, "cancel", "released"]]);
    holdUse(sim, d, 4);
    // A step's keys are not heard while he works (CS's way): he defuses on where he kneels, until he lets go.
    const x = d.x;
    expect(busyOf(holdUse(sim, d, 0.5, { moveX: -1 }))).toEqual([]);
    expect(d.x).toBeCloseTo(x, 2);
    expect(busyOf(letGo(sim, 0.02))).toEqual([[DEFUSE_BOMB, "cancel", "released"]]);
    stand(sim, d, bomb.x + 0.8, bomb.y);
    letGo(sim, 0.05);
    holdUse(sim, d, 4);
    applyDamage(sim, d.id, blow({ damage: 5, attackerId: att[0]!.id, source: "ak47" }));
    expect(d.busy).toBeNull();
    runTicks(sim, 1);
    expect([bomb.state, bomb.defuser, strike(sim).objective.what, strike(sim).phase]).toEqual([BOMB_STATE.Planted, -1, "planted", STRIKE_PHASE.Live]);
    // A second defuser takes over from zero.
    stand(sim, other!, bomb.x, bomb.y + 0.9);
    letGo(sim, 0.05);
    holdUse(sim, other!, 0.1);
    expect(other!.busy).toMatchObject({ what: DEFUSE_BOMB, total: DEFUSE });
    expect(other!.busy!.left).toBeGreaterThan(DEFUSE - 0.2);
    expect(bomb.defuser).toBe(other!.id);
    holdUse(sim, other!, DEFUSE);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
  });

  test("only a living defender who is not standing by, in a live round: attackers cannot, nor a defender out of reach", () => {
    const { sim, bomb, d, other, carrier } = atTheBomb();
    expect([defusable(sim, d, bomb), defusable(sim, carrier, bomb)]).toEqual([true, false]);
    stand(sim, carrier, bomb.x + 0.5, bomb.y);
    holdUse(sim, carrier, 0.5);
    expect(carrier.busy).toBeNull();
    // Out of reach (1.3 m): nothing.
    stand(sim, other!, bomb.x + 1.5, bomb.y);
    holdUse(sim, other!, 0.5);
    expect(other!.busy).toBeNull();
    // Standing by (the freeze's status): nothing.
    applyStatus(sim, d, STANDBY, 1, { source: "world", by: -1, hold: 5 });
    expect(defusable(sim, d, bomb)).toBe(false);
    // Dead: nothing.
    kill(sim, other!);
    expect(defusable(sim, other!, bomb)).toBe(false);
  });
});

describe("the fuse", () => {
  test("the bomb beeps from the moment it is planted, quickening as the fuse runs down: each a noise put down to its planter, heard from far, drawn as no ring", () => {
    const { sim, bomb, carrier } = plantedRound();
    // (The first beep sounded as it was planted; the rest come with the fuse.)
    const beeps: number[] = [];
    sim.events.on("noise", (e) => {
      if (e.source === "c4") beeps.push(sim.state.time);
      expect([e.by, e.sourceId, e.reach, e.audible, e.x, e.y, e.ring]).toEqual([carrier.id, bomb.id, C4.beep.reach, C4.beep.audible, bomb.x, bomb.y, false]);
    });
    runTicks(sim, ticks(FUSE - 0.5));
    expect(beeps.length).toBeGreaterThan(60);
    const gaps = beeps.slice(1).map((t, i) => t - beeps[i]!);
    // Each gap is the table's at the time it was set (a tick of rounding), and none is longer than the one before it by more than that.
    gaps.forEach((gap, i) => {
      const left = bomb.until - beeps[i]!;
      expect(Math.abs(gap - beepGap(C4, left))).toBeLessThanOrEqual(2 * TICK_DT);
      if (i > 0) expect(gap).toBeLessThanOrEqual(gaps[i - 1]! + 2 * TICK_DT);
    });
    expect(gaps[0]!).toBeGreaterThan(0.95);
    expect(gaps[gaps.length - 1]!).toBeLessThan(0.12);
  });

  test("when the fuse runs out the round is the attackers' by 'exploded' — then the blast, its dead paid for nobody — and the bomb is gone", () => {
    const { sim, bomb, carrier, att, def } = plantedRound(2);
    const [near, far] = def;
    stand(sim, near!, bomb.x + 3, bomb.y);
    stand(sim, far!, 32.5, 9.5);
    // Another attacker stands in the open beside it: a blast hurts everyone.
    const mate = att.find((s) => s.id !== carrier.id)!;
    stand(sim, mate, bomb.x - 2, bomb.y);
    const money = [carrier.money, mate.money];
    let log: Logged[] = [];
    for (let i = 0; i < ticks(FUSE + 2) && strike(sim).phase === STRIKE_PHASE.Live; i++) log = log.concat(runTicks(sim, 1));
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "exploded" });
    const kinds = log.map((e) => e.type).filter((t) => ["strike", "bomb", "explode", "death", "entityEnd"].includes(t));
    // The round is over before the blast goes off: the word, then the blast, then those it kills.
    expect(kinds.indexOf("strike")).toBeLessThan(kinds.indexOf("explode"));
    expect(kinds.indexOf("explode")).toBeLessThan(kinds.indexOf("death"));
    const [explode] = of(log, "explode");
    expect(explode).toMatchObject({ x: bomb.x, y: bomb.y, radius: C4.blast.radius, item: "c4", ownerId: carrier.id });
    expect(of(log, "bomb").map((e) => [e.what, e.by])).toEqual([["exploded", carrier.id]]);
    expect(bombsOf(sim)).toEqual([]);
    expect(of(log, "entityEnd").some((e) => e.kind === "bomb" && e.reason === "exploded")).toBe(true);
    // Everyone in the yard is dead — a defender, an attacker beside it, the planter himself: the blast spares no side.
    expect([near!.alive, mate.alive, carrier.alive, far!.alive]).toEqual([false, false, false, false]);
    // Nobody is paid a kill, nobody scores one: the round's pay is what it was, 3,500 and the loss.
    expect(of(log, "money").filter((e) => e.why === "kill")).toEqual([]);
    expect([carrier.kills, mate.kills]).toEqual([0, 0]);
    expect(carrier.money - money[0]!).toBe(3500);
    expect(mate.money - money[1]!).toBe(3500);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("a blast is stopped by what stands in its way, as every blast is, and falls off with distance", () => {
    const { sim, bomb, def } = plantedRound(2);
    const [open, shielded] = def;
    // Both about the same distance off, one behind the block in the middle of the yard (x 14–19, y 4–7), one in the clear above it.
    stand(sim, open!, 12, 1.5);
    stand(sim, shielded!, 12, 5.5);
    expect(Math.hypot(bomb.x - 12, bomb.y - 5.5)).toBeLessThan(C4.blast.radius);
    open!.armour = 0;
    shielded!.armour = 0;
    const hp = open!.hp;
    until(sim, STRIKE_PHASE.Over, FUSE + 5);
    expect(strike(sim).reason).toBe("exploded");
    expect([open!.alive, shielded!.alive]).toEqual([true, true]);
    expect(open!.hp).toBeLessThan(hp);
    expect(shielded!.hp).toBe(hp);
  });

  test("the schedule a client blinks and rings by is the sim's: every beep that sounded is the one `lastBeep` names at its tick", () => {
    const { sim, bomb } = plantedRound();
    const def = C4;
    const beeps: number[] = [];
    sim.events.on("noise", (e) => {
      if (e.source === "c4") beeps.push(sim.state.time);
    });
    // (The first beep sounded as it was planted, before the listener was there: it is the planting's tick.)
    let last = lastBeep(def, bomb.plantedAt, bomb.until, sim.state.time);
    expect(last).toBe(bomb.plantedAt);
    for (let i = 0; i < ticks(FUSE - 1); i++) {
      runTicks(sim, 1);
      const was = last;
      last = lastBeep(def, bomb.plantedAt, bomb.until, sim.state.time);
      // A tick on which a beep sounded is the one on which the schedule moves to it.
      expect({ tick: sim.state.tick, moved: last !== was }).toEqual({ tick: sim.state.tick, moved: beeps.includes(sim.state.time) });
    }
    expect(beeps.length).toBeGreaterThan(60);
    expect(lastBeep(def, bomb.plantedAt, bomb.until, bomb.plantedAt - 1)).toBe(-1);
  });

  test("a defuse that finishes on the very tick the fuse runs out loses to it; one tick before, it wins", () => {
    const run = (margin: number) => {
      const { sim, bomb, d } = atTheBomb();
      holdUse(sim, d, 0.1);
      const left = d.busy!.left;
      // The defuse finishes `n` ticks from now: the fuse runs out then (`margin` 0) or a tick later (`margin` 1).
      const n = Math.ceil(left / TICK_DT - 1e-9);
      bomb.until = sim.state.time + (n + margin) * TICK_DT;
      for (let i = 0; i < n + 2 && strike(sim).phase === STRIKE_PHASE.Live; i++) runTicks(sim, 1, () => new Map([[d.id, useCmd(d)]]));
      return { st: strike(sim), bomb, d };
    };
    expect(run(0).st).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "exploded" });
    const later = run(1);
    expect(later.st).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
    expect(later.bomb.state).toBe(BOMB_STATE.Defused);
  });
});

describe("the edges of a planted round", () => {
  test("every attacker dead, it still goes off — the attackers' round — and still is defused — the defenders'", () => {
    // Off:
    const a = plantedRound(2);
    for (const s of a.att) kill(a.sim, s, a.def[0]!);
    runTicks(a.sim, ticks(2));
    expect([strike(a.sim).phase, a.bomb.state, strike(a.sim).objective.what]).toEqual([STRIKE_PHASE.Live, BOMB_STATE.Planted, "planted"]);
    until(a.sim, STRIKE_PHASE.Over, FUSE + 5);
    expect(strike(a.sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "exploded" });
    // Defused:
    const b = plantedRound(2);
    for (const s of b.att) kill(b.sim, s, b.def[0]!);
    const d = b.def[0]!;
    stand(b.sim, d, b.bomb.x + 0.8, b.bomb.y);
    holdUse(b.sim, d, DEFUSE + 0.1);
    expect(strike(b.sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 1, reason: "defused" });
    expect(strikeProblems(b.sim.state)).toEqual([]);
  });

  test("every defender dead, the round is the attackers' at once, by killing — the bomb stays where it stands, silent, until the next round clears it", () => {
    const { sim, bomb, def, carrier } = plantedRound(2);
    for (const s of def) kill(sim, s, carrier);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "eliminated" });
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    const quiet = runTicks(sim, ticks(0.5));
    expect(of(quiet, "noise")).toEqual([]);
    expect(strikeProblems(sim.state)).toEqual([]);
    until(sim, STRIKE_PHASE.Freeze);
    expect(bomb.dead).toBe(true);
  });

  test("the match's last round won on a planted bomb by killing the defenders: the bomb goes with the match, and what it said", () => {
    const { sim, def, carrier } = plantedRound(2, 5, { ...QUICK, scoreLimit: 1 });
    for (const s of def) kill(sim, s, carrier);
    runTicks(sim, 1);
    expect(strike(sim)).toMatchObject({ phase: STRIKE_PHASE.Over, winner: 0, reason: "eliminated" });
    until(sim, STRIKE_PHASE.End);
    expect([bombsOf(sim).length, strike(sim).objective.side, strike(sim).objective.what]).toEqual([0, -1, ""]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });

  test("the invariants name what is wrong with a bomb: two of them, a planted one the objective does not know, a fuse overrun", () => {
    const { sim, bomb } = plantedRound(2);
    expect(strikeProblems(sim.state)).toEqual([]);
    strike(sim).objective = { side: -1, what: "", by: -1, since: -1, until: -1 };
    expect(strikeProblems(sim.state).join("; ")).toMatch(/1 bombs are planted, and the objective says ""/);
    strike(sim).objective = { side: 0, what: "planted", by: bomb.by, since: bomb.plantedAt, until: bomb.until };
    expect(strikeProblems(sim.state)).toEqual([]);
    bomb.until = sim.state.time - 1;
    expect(strikeProblems(sim.state).join("; ")).toMatch(/the fuse should have run out/);
  });
});
