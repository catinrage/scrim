/**
 * Assists (the playtest round, ROADMAP Phase 0b; sim/assists.ts), CS2's
 * rules: the damage ledger of a victim's present life (enemies only; emptied
 * at death and at every spawn); one assist to the other enemy who took 41 or
 * more off the victim (the most; a tie to the first), else a flash assist to
 * whoever dosed the solid whiteout it died in; never the killer's own, none
 * for a teamkill, a suicide or a death to the world; the `death` event names
 * the assister; every mode credits it (`assists`), the match modes only while
 * a match runs; the same fight gives the same assists.
 */
import { describe, expect, test } from "bun:test";
import { ASSIST, assistOf } from "../src/sim/assists";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, BLINDED } from "../src/sim/damage/status";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import type { MatchState } from "../src/sim/teams/match";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, of, RANGE, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { ARENA } from "./sim-yards";

/** `by` takes `damage` hit points off `s` (a round at its body: no zone, no armour). */
const hurt = (sim: Sim, s: Soldier, by: Soldier | null, damage: number) => applyDamage(sim, s.id, blow({ damage, attackerId: by?.id ?? -1 }));

/** `by` kills `s` now; the tick's events. */
function kill(sim: Sim, s: Soldier, by: Soldier | null): Logged[] {
  hurt(sim, s, by, 500);
  return sim.log.map((e) => ({ ...e, at: sim.state.tick }));
}

/** `by`'s flash whites `s` out by `amount` (the flashbang's dose: its own hold). */
const flash = (sim: Sim, s: Soldier, by: Soldier, amount: number) => applyStatus(sim, s, BLINDED, amount, { source: "flash", by: by.id, hold: 3 * amount * amount });

/** A range with the raiders' A and B and the task force's victim V (and a teammate W). */
function scene(opts: { friendlyFire?: boolean } = {}) {
  const sim = rangeSim({ rules: { friendlyFire: opts.friendlyFire ?? false } });
  const a = addAt(sim, 5.5, 3.5, { team: 0, name: "A" });
  const b = addAt(sim, 6.5, 3.5, { team: 0, name: "B" });
  const c = addAt(sim, 7.5, 3.5, { team: 0, name: "C" });
  const v = addAt(sim, 20.5, 3.5, { team: 1, name: "V" });
  const w = addAt(sim, 22.5, 3.5, { team: 1, name: "W" });
  return { sim, a, b, c, v, w };
}

describe("the ledger", () => {
  test("records each enemy's hit points off the victim, in the order they joined in; not a friend's, not its own, not the world's", () => {
    const { sim, a, b, v, w } = scene({ friendlyFire: true });
    hurt(sim, v, b, 12);
    hurt(sim, v, a, 20);
    hurt(sim, v, b, 30);
    hurt(sim, v, w, 5);
    hurt(sim, v, v, 5);
    hurt(sim, v, null, 5);
    expect(v.ledger).toEqual([
      { by: b.id, damage: 42, dosedAt: -1 },
      { by: a.id, damage: 20, dosedAt: -1 },
    ]);
  });

  test("counts what the hit points lost, not the raw blow (armour's share, the last hp of a kill)", () => {
    const { sim, a, b, v } = scene();
    v.armour = 100;
    hurt(sim, v, b, 40);
    expect(v.ledger[0]!.damage).toBe(20);
    v.hp = 30;
    hurt(sim, v, a, 100);
    expect(v.alive).toBe(false);
  });

  test("a solid whiteout (the status's assist amount, 0.5) dosed by an enemy is noted, a weaker one is not", () => {
    const { sim, c, b, v } = scene();
    flash(sim, v, b, 0.3);
    expect(v.ledger).toEqual([]);
    runTicks(sim, 5);
    flash(sim, v, c, 0.9);
    expect(v.ledger).toEqual([{ by: c.id, damage: 0, dosedAt: sim.state.time }]);
  });

  test("is emptied at death and at every spawn", () => {
    const { sim, a, b, v } = scene();
    hurt(sim, v, b, 50);
    kill(sim, v, a);
    expect(v.ledger).toEqual([]);
    runTicks(sim, Math.round(sim.rules.respawnDelay / TICK_DT) + 1);
    expect(v.alive).toBe(true);
    hurt(sim, a, v, 30);
    expect(a.ledger).toHaveLength(1);
    // A respawn while alive (a new match) is a new life too.
    const alive = new Sim(ARENA, { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 0.1 } });
    const x = alive.addSoldier({ name: "x", team: 0 });
    const y = alive.addSoldier({ name: "y", team: 1 });
    const z = alive.addSoldier({ name: "z", team: 1 });
    hurt(alive, x, y, 30);
    kill(alive, z, x);
    runTicks(alive, 20);
    expect([(alive.state.mode.state as MatchState).match, x.alive, x.ledger]).toEqual([2, true, []]);
  });
});

describe("the assist", () => {
  test("41 or more from another enemy: an assist, named by the death event; 40 is not enough", () => {
    for (const [dealt, assisted] of [
      [ASSIST.damage - 1, false],
      [ASSIST.damage, true],
    ] as const) {
      const { sim, a, b, v } = scene();
      hurt(sim, v, b, dealt);
      const deaths = of(kill(sim, v, a), "death");
      expect(deaths).toHaveLength(1);
      if (assisted) expect(deaths[0]).toMatchObject({ killerId: a.id, assisterId: b.id, flashAssist: false });
      else expect(deaths[0]!.assisterId).toBeUndefined();
      expect([a.kills, b.assists, b.kills]).toEqual([1, assisted ? 1 : 0, 0]);
    }
  });

  test("the one who took the most (a tie: whoever hit first); the killer's own damage never makes it its assist", () => {
    const { sim, a, b, c, v } = scene();
    // A tough one: nobody's blow kills it before the question is asked.
    v.hp = 1000;
    hurt(sim, v, b, 45);
    hurt(sim, v, c, 50);
    hurt(sim, v, a, 60);
    expect(assistOf(sim, v, a.id)).toEqual({ id: c.id, flash: false });
    const tie = scene();
    hurt(tie.sim, tie.v, tie.c, 45);
    hurt(tie.sim, tie.v, tie.b, 45);
    expect(assistOf(tie.sim, tie.v, tie.a.id)).toEqual({ id: tie.c.id, flash: false });
    const alone = scene();
    hurt(alone.sim, alone.v, alone.a, 90);
    kill(alone.sim, alone.v, alone.a);
    expect([alone.a.assists, alone.a.kills]).toEqual([0, 1]);
  });

  test("a flash assist: whoever dosed the solid whiteout the victim dies in — not a faded one, not the killer's own", () => {
    const { sim, a, c, v } = scene();
    flash(sim, v, c, 0.9);
    runTicks(sim, 30);
    const death = of(kill(sim, v, a), "death")[0]!;
    expect(death).toMatchObject({ assisterId: c.id, flashAssist: true });
    expect(c.assists).toBe(1);

    // Faded under the solid amount by the kill: no assist.
    const faded = scene();
    flash(faded.sim, faded.v, faded.c, 0.6);
    runTicks(faded.sim, Math.round(3 / TICK_DT));
    expect(assistOf(faded.sim, faded.v, faded.a.id)).toBeNull();

    // The killer's own flash was the latest: no flash assist for an earlier one.
    const own = scene();
    flash(own.sim, own.v, own.c, 0.9);
    runTicks(own.sim, 10);
    flash(own.sim, own.v, own.a, 0.9);
    expect(assistOf(own.sim, own.v, own.a.id)).toBeNull();
  });

  test("damage beats a flash", () => {
    const { sim, a, b, c, v } = scene();
    flash(sim, v, c, 1);
    hurt(sim, v, b, 41);
    expect(assistOf(sim, v, a.id)).toEqual({ id: b.id, flash: false });
  });

  test("no assist for a teamkill, a suicide or a death to the world", () => {
    const tk = scene({ friendlyFire: true });
    hurt(tk.sim, tk.v, tk.b, 60);
    expect(of(kill(tk.sim, tk.v, tk.w), "death")[0]!.assisterId).toBeUndefined();
    expect(tk.b.assists).toBe(0);
    const own = scene();
    hurt(own.sim, own.v, own.b, 60);
    expect(of(kill(own.sim, own.v, own.v), "death")[0]!.assisterId).toBeUndefined();
    const world = scene();
    hurt(world.sim, world.v, world.b, 60);
    expect(of(kill(world.sim, world.v, null), "death")[0]!.assisterId).toBeUndefined();
    expect([own.b.assists, world.b.assists]).toEqual([0, 0]);
  });

  test("the match modes credit it only while a match runs; a new match starts every count at 0", () => {
    const sim = new Sim(RANGE, { mode: "tdm", modeOptions: { scoreLimit: 1, intermission: 1 } });
    const [a, b] = [addAt(sim, 5.5, 3.5, { team: 0 }), addAt(sim, 6.5, 3.5, { team: 0 })];
    const [v, w] = [addAt(sim, 20.5, 3.5, { team: 1 }), addAt(sim, 22.5, 3.5, { team: 1 })];
    hurt(sim, v, b, 50);
    kill(sim, v, a);
    expect(b.assists).toBe(1);
    runTicks(sim, 2);
    hurt(sim, w, b, 50);
    const over = of(kill(sim, w, a), "death")[0]!;
    expect([over.assisterId, b.assists]).toEqual([b.id, 1]);
    runTicks(sim, Math.round(1 / TICK_DT) + 2);
    expect(b.assists).toBe(0);
  });
});

describe("in a real fight", () => {
  test("bots fighting in threes: assists happen, never to the killer or a friend of the victim, and replay exactly", () => {
    const fight = () => {
      const sim = new Sim(ARENA, { seed: 13 });
      for (let i = 0; i < 6; i++) sim.addSoldier({ name: `b${i}`, team: i % 2, isBot: true });
      return { sim, log: runTicks(sim, Math.round(90 / TICK_DT)) };
    };
    const one = fight();
    const two = fight();
    expect(one.sim.stateHash()).toBe(two.sim.stateHash());
    const deaths = of(one.log, "death");
    const assisted = deaths.filter((d) => d.assisterId !== undefined);
    expect(assisted.length).toBeGreaterThan(0);
    const team = (id: number) => one.sim.soldier(id)!.team;
    for (const d of assisted) {
      expect(d.assisterId).not.toBe(d.killerId);
      expect(team(d.assisterId!)).toBe(team(d.killerId));
      expect(team(d.assisterId!)).not.toBe(team(d.victimId));
    }
    expect(one.sim.state.soldiers.reduce((n, s) => n + s.assists, 0)).toBe(assisted.length);
  });
});
