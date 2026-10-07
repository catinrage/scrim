/**
 * Body armour and blows (sim/armour/damage.ts, through the one damage path: sim/damage/damage.ts): each piece's
 * reduction and the types it takes it off, kevlar standing aside while a piece is worn (its points kept), riot gear's
 * melee, the bomb suit's blast and its halved flash and bang, the ghillie's fire, the thorns' return, the exo's blows.
 */
import { describe, expect, test } from "bun:test";
import { ARMOUR_TYPES } from "../src/sim/content/armour";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, blindness, deafness, statusAmount } from "../src/sim/damage/status";
import { dropGear } from "../src/sim/drop-hand";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { blow } from "./damage-fixtures";
import { blast } from "../src/sim/projectiles/blast";
import { HE_BLAST } from "../src/sim/content/projectiles";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { BUTTON, DROP_GEAR_ANY } from "../src/sim/command";
import { lampOff } from "./armour-fixtures";

/** A soldier in the range wearing `piece` (none: bare), full health, `kevlar` points of kevlar. */
function wearer(piece: string | null, kevlar = 0, x = 10.5): { sim: Sim; s: Soldier } {
  const sim = rangeSim();
  const s = addAt(sim, x, 4.5);
  if (piece) sim.give(s.id, piece);
  s.armour = kevlar;
  return { sim, s };
}

/** What a blow of `damage` points of `type` takes off `s`'s health (it is healed again after). */
function lands(sim: Sim, s: Soldier, type: string, damage = 40): number {
  const before = s.hp;
  applyDamage(sim, s.id, blow({ damage, type }));
  const lost = before - s.hp;
  s.hp = 100;
  s.status = [];
  return lost;
}

/** The types no armour stops unless it says so. */
const OTHER_TYPES = ["fire", "gas", "crush", "fall", "bleed", "shock", "cold"];

describe("the reductions", () => {
  test("the armour types are bullet, pellet, explosive, melee, laser and blade — the damage types' own list", () => {
    expect([...ARMOUR_TYPES].sort()).toEqual(["blade", "bullet", "explosive", "laser", "melee", "pellet"]);
  });

  test("light, plate, heavy, juggernaut: 25, 50, 75, 95 % off every armour type (floored off), nothing off the rest", () => {
    for (const [piece, share] of [["vest-light", 0.25], ["plate-carrier", 0.5], ["heavy-armour", 0.75], ["juggernaut", 0.95]] as const) {
      const { sim, s } = wearer(piece);
      for (const type of ARMOUR_TYPES) expect({ piece, type, lost: lands(sim, s, type) }).toEqual({ piece, type, lost: 40 - Math.floor(40 * share) });
      for (const type of OTHER_TYPES) expect({ piece, type, lost: lands(sim, s, type) }).toEqual({ piece, type, lost: 40 });
    }
  });

  test("the suits that take nothing off: stealth, ghillie (fire half again), thorns, exo, blast vest", () => {
    for (const piece of ["stealth-suit", "thorns-vest", "exo-suit", "blast-vest"]) {
      const { sim, s } = wearer(piece);
      for (const type of [...ARMOUR_TYPES, ...OTHER_TYPES]) expect({ piece, type, lost: lands(sim, s, type) }).toEqual({ piece, type, lost: 40 });
    }
    const { sim, s } = wearer("ghillie-suit");
    for (const type of ARMOUR_TYPES) expect(lands(sim, s, type)).toBe(40);
    // The jute burns: fire half again (rounded up as kevlar's floor goes the other way).
    expect([lands(sim, s, "fire", 40), lands(sim, s, "fire", 10), lands(sim, s, "fire", 7)]).toEqual([60, 15, 11]);
    expect(lands(sim, s, "gas")).toBe(40);
  });

  test("riot gear: 70 % against melee and blade, 25 % against bullets, pellets and explosive — nothing against a laser", () => {
    const { sim, s } = wearer("riot-gear");
    expect(["melee", "blade", "bullet", "pellet", "explosive", "laser", "fire"].map((t) => lands(sim, s, t, 80))).toEqual([24, 24, 60, 60, 60, 80, 80]);
  });

  test("the bomb suit: 90 % against explosive, 40 % against the other armour types", () => {
    const { sim, s } = wearer("eod-suit");
    expect(["explosive", "bullet", "pellet", "melee", "blade", "laser", "fire"].map((t) => lands(sim, s, t, 80))).toEqual([8, 48, 48, 48, 48, 48, 80]);
  });
});

describe("the bomb suit in a real blast", () => {
  test("an HE between two soldiers, each 2 m off: the suit takes a tenth of what the bare one does", () => {
    const sim = rangeSim();
    const suit = addAt(sim, 8.5, 4.5);
    sim.give(suit.id, "eod-suit");
    const bare = addAt(sim, 12.5, 4.5);
    blast(sim, { id: -1, owner: -1, team: -1, item: "he", x: 10.5, y: 4.5, z: 0 }, HE_BLAST);
    const hits = sim.log.filter((e) => e.type === "hit") as { targetId: number; damage: number }[];
    const took = (s: Soldier): number => hits.find((h) => h.targetId === s.id)!.damage;
    expect(took(bare)).toBeGreaterThan(30);
    expect(took(suit)).toBe(took(bare) - Math.floor(took(bare) * 0.9));
  });
});

describe("kevlar and a piece never stack", () => {
  test("bare, kevlar takes half; a piece worn takes its share in its place and the kevlar keeps its points; taken off, kevlar again", () => {
    const { sim, s } = wearer(null, 100);
    expect(lands(sim, s, "bullet")).toBe(20);
    expect(s.armour).toBe(80);
    sim.give(s.id, "vest-light");
    applyDamage(sim, s.id, blow({ damage: 40 }));
    expect([s.hp, s.armour]).toEqual([70, 80]);
    expect(sim.log.filter((e) => e.type === "hit").at(-1)).toMatchObject({ damage: 30, armourDamage: 0 });
    s.hp = 100;
    // Taken off (the drop-gear key: the first worn piece), the kevlar takes its half again.
    lampOff(sim, s);
    dropGear(sim, s, DROP_GEAR_ANY);
    expect(s.items.some((it) => it.def === "vest-light")).toBe(false);
    expect(lands(sim, s, "bullet")).toBe(20);
    expect(s.armour).toBe(60);
  });
});

describe("the bomb suit's flash, bang and daze", () => {
  test("halved: a whole flash leaves half a whiteout, a bang half the ringing, a daze half", () => {
    const { sim, s } = wearer("eod-suit");
    const bare = addAt(sim, 14.5, 4.5);
    for (const t of [s, bare]) {
      applyStatus(sim, t, "blinded", 1, { source: "flash", by: -1 });
      applyStatus(sim, t, "deafened", 1, { source: "he", by: -1 });
      applyStatus(sim, t, "dazed", 1, { source: "he", by: -1 });
    }
    expect([blindness(s), deafness(s), statusAmount(s, "dazed")]).toEqual([0.5, 0.5, 0.5]);
    expect([blindness(bare), deafness(bare), statusAmount(bare, "dazed")]).toEqual([1, 1, 1]);
  });
});

describe("thorns", () => {
  test("40 % of a melee or blade blow is dealt back to the striker, credited to the wearer; the blow lands whole", () => {
    const { sim, s } = wearer("thorns-vest");
    const striker = addAt(sim, 11.5, 4.5, { team: 1 });
    applyDamage(sim, s.id, blow({ attackerId: striker.id, source: "knife", type: "melee", damage: 50 }));
    expect(s.hp).toBe(50);
    expect(striker.hp).toBe(80);
    expect(striker.lastHit).toMatchObject({ attackerId: s.id, source: "thorns-vest", damage: 20 });
    expect(sim.log.find((e) => e.type === "thorns")).toMatchObject({ soldierId: s.id, targetId: striker.id, item: "thorns-vest", damage: 20, damageType: "melee" });
    // A blade's cut too (rounded), a bullet not at all.
    applyDamage(sim, s.id, blow({ attackerId: striker.id, source: "machete", type: "blade", damage: 12 }));
    expect(striker.hp).toBe(80 - 5);
    applyDamage(sim, s.id, blow({ attackerId: striker.id, source: "carbine", type: "bullet", damage: 30 }));
    expect(striker.hp).toBe(75);
  });

  test("a return that kills is the wearer's kill; nothing is dealt back to the world, to itself, or back again", () => {
    const { sim, s } = wearer("thorns-vest");
    const striker = addAt(sim, 11.5, 4.5, { team: 1 });
    sim.give(striker.id, "thorns-vest");
    // Two thorns vests: the return is not returned.
    applyDamage(sim, s.id, blow({ attackerId: striker.id, source: "knife", type: "melee", damage: 50 }));
    expect([s.hp, striker.hp]).toEqual([50, 80]);
    expect(sim.log.filter((e) => e.type === "thorns")).toHaveLength(1);
    applyDamage(sim, s.id, blow({ type: "melee", damage: 10 }));
    applyDamage(sim, s.id, blow({ attackerId: s.id, type: "melee", damage: 10 }));
    expect(sim.log.filter((e) => e.type === "thorns")).toHaveLength(1);
    striker.hp = 5;
    applyDamage(sim, s.id, blow({ attackerId: striker.id, source: "knife", type: "melee", damage: 25 }));
    expect(striker.alive).toBe(false);
    expect(sim.log.find((e) => e.type === "death" && e.victimId === striker.id)).toMatchObject({ killerId: s.id, source: "thorns-vest", damageType: "melee" });
  });
});

describe("the exo-suit's blows", () => {
  test("a real knife's stab and a machete's cut, half again from an exo-suit", () => {
    for (const weapon of ["knife", "machete"]) {
      const swing = (piece: string | null): number => {
        const sim = rangeSim();
        const s = addAt(sim, 10.5, 4.5, { aim: 0 });
        if (piece) sim.give(s.id, piece);
        arm(sim, s, weapon);
        const t = addAt(sim, 11.3, 4.5, { team: 1, aim: Math.PI });
        const log = runTicks(sim, 30, (i) => new Map([[s.id, cmd({ aimAngle: 0, buttons: i === 0 ? BUTTON.Fire : 0 })]]));
        // (The first blow's own number: a machete's half again is more than a body holds.)
        return of(log, "hit").find((e) => e.targetId === t.id)?.damage ?? 0;
      };
      const bare = swing(null);
      expect({ weapon, bare: bare > 0 }).toEqual({ weapon, bare: true });
      expect({ weapon, exo: swing("exo-suit") }).toEqual({ weapon, exo: Math.round(bare * 1.5) });
    }
  });

  test("every hand-to-hand blow half again — melee and blade —, its own hands only; a round or what it threw as ever", () => {
    const { sim, s } = wearer("exo-suit");
    const target = addAt(sim, 11.5, 4.5, { team: 1 });
    const hit = (p: Parameters<typeof blow>[0]): number => {
      const before = target.hp;
      applyDamage(sim, target.id, blow({ attackerId: s.id, ...p }));
      const lost = before - target.hp;
      target.hp = 100;
      target.status = [];
      return lost;
    };
    expect(hit({ type: "melee", damage: 40 })).toBe(60);
    expect(hit({ type: "melee", damage: 40, byId: 77 })).toBe(40);
    expect(hit({ type: "blade", damage: 40 })).toBe(60);
    expect(hit({ type: "blade", damage: 40, byId: 77 })).toBe(40);
    expect(hit({ type: "bullet", damage: 40 })).toBe(40);
    // Its speed is the mods' (tests/armour-move.test.ts); its blows without it, as anyone's.
    expect(hit({ attackerId: target.id, type: "melee", damage: 40 })).toBe(40);
  });
});
