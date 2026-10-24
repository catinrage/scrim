/**
 * The status effects past the whiteout (foundation P2.3, sim/damage/):
 * burning, bleeding, gassed, deafened, dazed and spotted given test doses —
 * damage in whole-point pulses credited to whoever dosed them, the mods
 * movement, the spread cone and the bots read (exactly 1 with no status),
 * what death ends, cleansing by tag, a damage type that carries a status,
 * `heal`, and the `status` / `statusEnd` / `heal` events.
 */
import { CTF_STATUSES } from "../src/sim/content/ctf";
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DAMAGE_TYPES, STATUSES } from "../src/sim/content";
import { ARCANA_STATUSES } from "../src/sim/content/arcana";
import { BUILDING_STATUSES } from "../src/sim/content/buildings";
import { NIGHTFALL_STATUSES } from "../src/sim/content/nightfall";
import { applyDamage } from "../src/sim/damage/damage";
import { heal } from "../src/sim/damage/heal";
import { applyStatus, BLINDED, cleanse, DEAFENED, statusAmount, statusMod, statusOf } from "../src/sim/damage/status";
import type { StatusMods } from "../src/sim/damage/types";
import { spreadCone } from "../src/sim/items/spread";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { blow } from "./damage-fixtures";
import { addAt, cmd, DUMMY_RANGE, of, rangeSim, runTicks, type Logged } from "./sim-fixtures";
import { dummies } from "./world-fixtures";
import { shipped, withTestDefs } from "./test-defs";

const ticks = (s: number): number => Math.round(s / TICK_DT);
const from = (by: number, source = "world") => ({ source, by }) as const;
const hits = (log: readonly Logged[], id: number) => of(log, "hit").filter((h) => h.targetId === id);
const KEYS: readonly (keyof StatusMods)[] = ["speed", "accuracy", "turn", "hearing"];

withTestDefs(DAMAGE_TYPES, { id: "test-cut", armour: true, blood: true, status: { id: "bleeding", perDamage: 0.02, chance: 1 } });

describe("the statuses as data", () => {
  test("the statuses stay in registry order and each resolves its damage type", () => {
    expect(STATUSES.all.filter((d) => !d.id.startsWith("test-")).map((d) => d.id)).toEqual([
      "blinded",
      "deafened",
      "dazed",
      "burning",
      "bleeding",
      "gassed",
      "spotted",
      "mending",
      "stunned",
      "numb",
      "frozen",
      "thawed",
      "chilled",
      "laden",
      "cuffed",
      "standby",
      "seized",
      // Arcana's (sim/content/arcana/: a batch's own tests say what they do).
      ...ARCANA_STATUSES.map((d) => d.id),
      // The buildings' (sim/content/buildings/: snared, caught in wire).
      ...BUILDING_STATUSES.map((d) => d.id),
      // Nightfall's (sim/content/nightfall.ts: light and dark on the Hollow, and their stagger up).
      ...NIGHTFALL_STATUSES.map((d) => d.id),
      // Capture the Flag's (sim/content/ctf.ts: a flag's carrier, slower).
      ...CTF_STATUSES.map((d) => d.id),
      // The match rules' (sim/content/statuses.ts RULE_STATUSES: health coming back).
      "recovering",
      "concussed",
      "out",
      // Heist's take (sim/content/heist.ts LOOT_BURDENS: loot on the back, the heavier the slower).
      "laden-light",
      "laden-heavy",
    ]);
    // What a status blocks or leaves behind is a status too.
    for (const d of shipped(STATUSES.all)) for (const id of [...(d.blocks ?? []), ...(d.then ? [d.then.status] : [])]) expect({ status: d.id, names: id, known: STATUSES.has(id) }).toEqual({ status: d.id, names: id, known: true });
    // A status heals or hurts, never both (they would share its pulse).
    for (const d of STATUSES.all) expect({ status: d.id, both: d.damage !== undefined && d.heal !== undefined }).toEqual({ status: d.id, both: false });
    for (const d of shipped(STATUSES.all)) if (d.damage) expect({ status: d.id, type: DAMAGE_TYPES.has(d.damage.type) }).toEqual({ status: d.id, type: true });
    for (const t of shipped(DAMAGE_TYPES.all)) if (t.status) expect({ type: t.id, status: STATUSES.has(t.status.id) }).toEqual({ type: t.id, status: true });
  });
});

describe("damage over time", () => {
  test("burning: 8 a second in 2-point pulses, as fire (kevlar takes none), for 3 s from its dose", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    s.armour = 100;
    applyStatus(sim, s, "burning", 1, from(-1, "world"));
    const log = runTicks(sim, ticks(3) + 2);
    const burns = hits(log, s.id);
    expect(burns).toHaveLength(12);
    expect(burns.every((h) => h.damage === 2 && h.armourDamage === 0 && h.damageType === "fire")).toBe(true);
    expect(burns[0]!.at).toBe(ticks(0.25));
    expect(s.hp).toBe(100 - 24);
    expect(s.armour).toBe(100);
    expect(statusOf(s, "burning")).toBeUndefined();
    expect(of(log, "statusEnd")).toEqual([expect.objectContaining({ targetId: s.id, status: "burning", reason: "faded" })]);
  });

  test("a fresh dose of fire starts its 3 s over without resetting the pulses", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, "burning", 1, from(-1));
    runTicks(sim, ticks(2));
    applyStatus(sim, s, "burning", 1, from(-1));
    const log = runTicks(sim, ticks(3) + 2);
    expect(hits(log, s.id)).toHaveLength(12);
    expect(s.hp).toBe(100 - 8 * 5);
  });

  test("bleeding stacks to three, 1.5 a second each in whole points (the fraction carried), for 10 s", () => {
    const sim = rangeSim();
    const one = addAt(sim, 10.5, 4.5);
    const three = addAt(sim, 14.5, 4.5);
    applyStatus(sim, one, "bleeding", 1, from(-1));
    for (let i = 0; i < 5; i++) applyStatus(sim, three, "bleeding", 1, from(-1));
    expect(statusAmount(three, "bleeding")).toBe(3);
    runTicks(sim, ticks(10) + 2);
    expect(one.hp).toBe(100 - 15);
    expect(three.hp).toBe(100 - 45);
    expect(one.status).toHaveLength(0);
  });

  test("gassed: 6 a second while it lasts, then fading (half the dose's second at 0.5 a second)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, "gassed", 1, from(-1));
    const log = runTicks(sim, ticks(1));
    expect(hits(log, s.id).map((h) => h.damage)).toEqual([3, 3]);
    runTicks(sim, ticks(2) + 2);
    expect(s.status).toHaveLength(0);
    expect(s.hp).toBeLessThan(100 - 6);
  });

  test("a killing pulse credits whoever dosed it: its source and type on the death, a kill on the score", () => {
    const sim = rangeSim();
    const killer = addAt(sim, 5.5, 4.5);
    const victim = addAt(sim, 10.5, 4.5, { team: 1 });
    victim.hp = 3;
    applyStatus(sim, victim, "burning", 1, from(killer.id, "he"));
    const log = runTicks(sim, ticks(1));
    expect(victim.alive).toBe(false);
    expect(of(log, "death")[0]).toMatchObject({ victimId: victim.id, killerId: killer.id, source: "he", damageType: "fire" });
    expect(killer.kills).toBe(1);
    // It ended with the body; nothing burns on.
    expect(statusOf(victim, "burning")).toBeUndefined();
    expect(of(log, "statusEnd")).toEqual([expect.objectContaining({ targetId: victim.id, status: "burning", reason: "death" })]);
  });

  test("the hooks see a status's blows: a mode may make fire harmless", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    sim.hooks.damage.add((_c, _id, b) => (b.type === "fire" ? null : b));
    applyStatus(sim, s, "burning", 1, from(-1));
    runTicks(sim, ticks(1));
    expect(s.hp).toBe(100);
  });
});

describe("the mods", () => {
  test("exactly 1 with no status, or with statuses that have none (the whiteout)", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    for (const k of KEYS) expect(statusMod(s, k)).toBe(1);
    applyStatus(sim, s, BLINDED, 1, from(-1));
    for (const k of KEYS) expect(statusMod(s, k)).toBe(1);
  });

  test("scale with the amount and multiply together", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, "dazed", 0.5, from(-1));
    expect(statusMod(s, "turn")).toBeCloseTo(0.8, 12);
    expect(statusMod(s, "accuracy")).toBeCloseTo(1.25, 12);
    applyStatus(sim, s, "gassed", 1, from(-1));
    expect(statusMod(s, "accuracy")).toBeCloseTo(1.25 * 1.6, 12);
    expect(statusMod(s, "speed")).toBeCloseTo(0.85, 12);
    applyStatus(sim, s, DEAFENED, 0.75, from(-1));
    expect(statusMod(s, "hearing")).toBeCloseTo(0.25, 12);
  });

  test("movement: gassed, a soldier runs at 0.85; burning, 1.1", () => {
    const speed = (status: string | null): number => {
      const sim = rangeSim();
      const s = addAt(sim, 10.5, 4.5);
      if (status) applyStatus(sim, s, status, 1, { ...from(-1), hold: 10 });
      runTicks(sim, ticks(1), () => new Map([[s.id, cmd({ moveX: 1 })]]));
      return Math.hypot(s.vx, s.vy);
    };
    const run = speed(null);
    expect(speed("gassed")).toBeCloseTo(run * 0.85, 9);
    expect(speed("burning")).toBeCloseTo(run * 1.1, 9);
  });

  test("the spread cone: dazed, its base and bloom are half as wide again", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    const before = spreadCone(s);
    applyStatus(sim, s, "dazed", 1, from(-1));
    expect(spreadCone(s)).toBeCloseTo(before * 1.5, 12);
  });

  test("a deafened bot does not hear the shot a hearing one goes to look for", () => {
    const heard = (deaf: number): string => {
      const sim = rangeSim({ rules: { botsFire: false } });
      const bot = addAt(sim, 30.5, 4.5, { team: 1, isBot: true, aim: 0 });
      const shooter = addAt(sim, 8.5, 4.5, { aim: Math.PI });
      if (deaf > 0) applyStatus(sim, bot, DEAFENED, deaf, { ...from(-1), hold: 10 });
      runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: Math.PI, buttons: BUTTON.Fire })]]));
      return (bot as Soldier).bot!.mode;
    };
    expect(heard(0)).toBe("search");
    expect(heard(1)).not.toBe("search");
  });
});

describe("ends: death, cleansing", () => {
  test("death ends what does not outlast it; the whiteout and the ringing fade on", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    for (const id of ["blinded", "deafened", "dazed", "bleeding", "spotted"]) applyStatus(sim, s, id, 1, from(-1));
    applyDamage(sim, s.id, blow({ damage: 500 }));
    expect(s.status.map((i) => i.id)).toEqual(["blinded", "deafened"]);
    expect(sim.log.filter((e) => e.type === "statusEnd").map((e) => (e as { status: string }).status)).toEqual(["dazed", "bleeding", "spotted"]);
  });

  test("a bandage stops bleeding; a medkit, bleeding and burning; neither touches the rest", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    for (const id of ["bleeding", "burning", "gassed"]) applyStatus(sim, s, id, 1, from(-1));
    expect(cleanse(sim, s, "bandage")).toBe(1);
    expect(s.status.map((i) => i.id)).toEqual(["burning", "gassed"]);
    applyStatus(sim, s, "bleeding", 1, from(-1));
    expect(cleanse(sim, s, "medkit")).toBe(2);
    expect(s.status.map((i) => i.id)).toEqual(["gassed"]);
    expect(sim.log.filter((e) => e.type === "statusEnd").every((e) => (e as { reason: string }).reason === "cleansed")).toBe(true);
  });

  test("a damage type that carries a status doses it on what it hurt and did not kill", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyDamage(sim, s.id, blow({ damage: 50, type: "test-cut", source: "knife", attackerId: 3 }));
    expect(statusOf(s, "bleeding")).toMatchObject({ amount: 1, by: 3, source: "knife" });
    const dead = addAt(sim, 14.5, 4.5);
    applyDamage(sim, dead.id, blow({ damage: 150, type: "test-cut" }));
    expect(statusOf(dead, "bleeding")).toBeUndefined();
  });
});

describe("events", () => {
  test("status on every dose, with what it has now and where it came from", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    applyStatus(sim, s, DEAFENED, 0.6, { source: "flash", by: 4, fromX: 12, fromY: 3 });
    applyStatus(sim, s, DEAFENED, 0.4, { source: "flash", by: 4 });
    const doses = sim.log.filter((e) => e.type === "status");
    expect(doses).toEqual([
      expect.objectContaining({ targetId: s.id, status: DEAFENED, amount: 0.6, source: "flash", by: 4, fromX: 12, fromY: 3 }),
      expect.objectContaining({ targetId: s.id, status: DEAFENED, amount: 0.6 }),
    ]);
    expect("fromX" in doses[1]!).toBe(false);
  });
});

describe("heal", () => {
  test("up to full, never past it, not the dead; the heal event; the hooks may change or cancel it", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10.5, 4.5);
    s.hp = 60;
    expect(heal(sim, s.id, 25, "medkit")).toBe(25);
    expect(heal(sim, s.id, 25, "medkit")).toBe(15);
    expect(s.hp).toBe(100);
    expect(heal(sim, s.id, 5, "medkit")).toBe(0);
    expect(sim.log.filter((e) => e.type === "heal")).toEqual([
      expect.objectContaining({ targetId: s.id, targetKind: "soldier", amount: 25, hpLeft: 85, source: "medkit" }),
      expect.objectContaining({ amount: 15, hpLeft: 100 }),
    ]);
    s.hp = 50;
    const off = sim.hooks.heal.add((_c, _id, amount) => amount / 5);
    expect(heal(sim, s.id, 25, "medkit")).toBe(5);
    off();
    sim.hooks.heal.add(() => 0);
    expect(heal(sim, s.id, 25, "medkit")).toBe(0);
    const dead = addAt(sim, 14.5, 4.5);
    applyDamage(sim, dead.id, blow({ damage: 500 }));
    expect(heal(sim, dead.id, 50, "medkit")).toBe(0);
  });

  test("an entity with hp and a max: a standing dummy", () => {
    const sim = rangeSim({ map: DUMMY_RANGE });
    const d = dummies(sim)[0]!;
    applyDamage(sim, d.id, blow({ damage: 40 }));
    expect(heal(sim, d.id, 30, "world")).toBe(30);
    expect(d.hp).toBe(90);
    expect(heal(sim, 999999, 30, "world")).toBe(0);
  });
});
