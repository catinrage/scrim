/**
 * The flashbang rework (docs/ROADMAP.md, sim/projectiles/flash.ts): the light — direct
 * glare by facing and distance, reflected glare by distance and much
 * stronger indoors, blocked by a wall — gives `blinded`, partial when it is;
 * the bang — by distance only, weaker through walls — gives `deafened` and,
 * close, `dazed`. The user's targets as tables, then in the sim.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD, SPOTS } from "../src/maps/dust-yard";
import { STATUSES } from "../src/sim/content";
import { blindHold, blindness, deafness, DAZED, statusAmount } from "../src/sim/damage/status";
import { FLASHBANG_POP } from "../src/sim/content/projectiles";
import { blindHoldFor as holdFor, dazeOf as dazeFor, enclosureAt as enclosure, flashBang as bangFor, flashFacing, flashLight as lightFor, popFlash } from "../src/sim/projectiles/flash";
import { GameMap } from "../src/sim/game-map";
import type { ProjectileEntity } from "../src/sim/projectiles/projectile";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { PHYS } from "./sim-yards";
import { addGrenade } from "./world-fixtures";

/** The flashbang's numbers: its payload's (content/projectiles.ts), which the flash payload's functions take. */
const { light: FLASH, bang: BANG, enclose: ENCLOSE } = FLASHBANG_POP;
const flashLight = (c: number, distance: number, enclosed: number): number => lightFor(FLASH, c, distance, enclosed);
const blindHoldFor = (amount: number): number => holdFor(FLASH, amount);
const flashBang = (distance: number, walled: boolean): number => bangFor(BANG, distance, walled);
const dazeOf = (bang: number): number => dazeFor(BANG, bang);
const enclosureAt = (map: GameMap, x: number, y: number): number => enclosure(map, ENCLOSE, x, y);

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);
const DECAY = STATUSES.get("blinded").decay;
const FACING = 1;
const SIDE = 0;
const AWAY = -1;
/** Seconds a whiteout of `a` shows at all: its hold, then its fade to nothing. */
const shows = (a: number): number => blindHoldFor(a) + a / DECAY;
/** Seconds it stays at least 90 % white. */
const white = (a: number): number => (a >= 0.9 ? blindHoldFor(a) + (a - 0.9) / DECAY : 0);

describe("the targets (the user's, 3 m and 10 m in the open, and indoors)", () => {
  test("3 m in the open: facing it, ~3–4 s of full white; side-on ~70 % for ~2 s; facing away ~40 % for ~1 s", () => {
    expect(flashLight(FACING, 3, 0)).toBe(1);
    expect(white(1)).toBeGreaterThan(3);
    expect(shows(1)).toBeLessThan(5);
    const side = flashLight(SIDE, 3, 0);
    expect(side).toBeGreaterThan(0.6);
    expect(side).toBeLessThan(0.75);
    expect(shows(side)).toBeGreaterThan(1.8);
    expect(shows(side)).toBeLessThan(2.8);
    const away = flashLight(AWAY, 3, 0);
    expect(away).toBeGreaterThan(0.35);
    expect(away).toBeLessThan(0.45);
    expect(shows(away)).toBeGreaterThan(0.8);
    expect(shows(away)).toBeLessThan(1.4);
  });

  test("10 m in the open: facing ~60 % for ~1.5–2 s, side-on ~35 %, away a brief flicker", () => {
    const facing = flashLight(FACING, 10, 0);
    expect(facing).toBeGreaterThan(0.5);
    expect(facing).toBeLessThan(0.7);
    expect(shows(facing)).toBeGreaterThan(1.4);
    expect(shows(facing)).toBeLessThan(2.3);
    const side = flashLight(SIDE, 10, 0);
    expect(side).toBeGreaterThan(0.25);
    expect(side).toBeLessThan(0.45);
    const away = flashLight(AWAY, 10, 0);
    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(0.15);
    expect(shows(away)).toBeLessThan(0.3);
  });

  test("indoors it is stronger at every angle; far off, nothing either way", () => {
    for (const c of [FACING, 0.5, SIDE, -0.5, AWAY]) {
      for (const d of [1, 3, 6, 10]) {
        const open = flashLight(c, d, 0);
        const room = flashLight(c, d, 1);
        expect({ c, d, stronger: room > open || (open === 1 && room === 1) }).toEqual({ c, d, stronger: true });
      }
    }
    // Facing away in a room at 3 m: past what panics a bot (0.5).
    expect(flashLight(AWAY, 3, 1)).toBeGreaterThan(0.75);
    expect(flashLight(FACING, FLASH.far, 1)).toBe(0);
  });

  test("the facing share: whole straight at it, about half side-on, nothing from 120° off", () => {
    expect(flashFacing(1)).toBe(1);
    expect(flashFacing(0)).toBeGreaterThan(0.4);
    expect(flashFacing(0)).toBeLessThan(0.5);
    expect(flashFacing(-0.5)).toBe(0);
    let last = -1;
    for (let c = -1; c <= 1.0001; c += 0.1) {
      expect(flashFacing(c)).toBeGreaterThanOrEqual(last);
      last = flashFacing(c);
    }
  });

  test("the bang: by distance, half through a wall; a daze only close", () => {
    expect(flashBang(3, false)).toBeGreaterThan(0.95);
    expect(flashBang(10, false)).toBeGreaterThan(0.3);
    expect(flashBang(10, false)).toBeLessThan(0.5);
    expect(flashBang(BANG.far, false)).toBe(0);
    for (const d of [1, 3, 6, 10]) expect(flashBang(d, true)).toBeCloseTo(flashBang(d, false) * BANG.throughWall, 12);
    expect(dazeOf(flashBang(3, false))).toBeGreaterThan(0.9);
    expect(dazeOf(flashBang(10, false))).toBe(0);
  });
});

describe("indoors and out: how enclosed the flash is", () => {
  const yard = new GameMap(parseMap(DUST_YARD));
  test("under the arcade's roof and in the tunnel, indoors; the courtyard, the well's square and a palm's foot, the open", () => {
    expect(enclosureAt(yard, SPOTS.arcadeInside.x, SPOTS.arcadeInside.y)).toBeGreaterThan(0.9);
    expect(enclosureAt(yard, SPOTS.tunnel.x, SPOTS.tunnel.y)).toBeGreaterThan(0.9);
    for (const at of [SPOTS.courtyard, SPOTS.well, SPOTS.palm, SPOTS.spawnA]) expect(enclosureAt(yard, at.x, at.y)).toBeLessThan(0.1);
  });
});

/** A flashbang popping at (x, y) at once (resting on the floor). */
const pop = (sim: Sim, x: number, y: number, owner = -1): ProjectileEntity => addGrenade(sim, "flash", x, y, { owner, fuse: TICK_DT / 2, resting: true });

const yardSim = (): Sim => new Sim(PHYS, { seed: 5 });

describe("in the sim", () => {
  test("facing it, side-on, with it at your back: in that order — and the back no longer spared", () => {
    const sim = yardSim();
    const facing = addAt(sim, 7.5, 2.5, { aim: 0 });
    const away = addAt(sim, 17.5, 2.5, { aim: 0 });
    const side = addAt(sim, 12.5, 7.5, { aim: 0 });
    pop(sim, 12.5, 2.5);
    const aims = new Map([facing, away, side].map((s) => [s.id, cmd({ aimAngle: 0 })]));
    const log = runTicks(sim, 2, () => aims);
    const amount = (s: Soldier) => of(log, "blind").find((b) => b.soldierId === s.id)?.amount ?? 0;
    expect(amount(facing)).toBeGreaterThan(0.9);
    expect(amount(side)).toBeLessThan(amount(facing));
    expect(amount(side)).toBeGreaterThan(amount(away));
    expect(amount(away)).toBeGreaterThan(0.2);
    expect(blindness(away)).toBe(amount(away));
    // The whiteout is a `blinded` dose with the flash's hold, and says where it came from.
    expect(blindHold(away)).toBeCloseTo(blindHoldFor(amount(away)) - TICK_DT, 9);
    expect(of(log, "status").find((e) => e.targetId === away.id && e.status === "blinded")).toMatchObject({ fromX: 12.5, fromY: 2.5, source: "flash" });
  });

  test("no line of sight, no light — a wall, dense smoke — but the bang still deafens: through the wall at half", () => {
    const sim = yardSim();
    const walled = addAt(sim, 18.5, 6.5, { aim: Math.PI });
    const smoked = addAt(sim, 20.5, 1.5, { aim: Math.PI });
    sim.state.smokes.push({ id: sim.state.nextId++, x: 17, y: 1.5, age: 5, duration: 16.25, radius: 3.5, carves: [] });
    pop(sim, 15.5, 6.5);
    pop(sim, 12.5, 1.5);
    const log = runTicks(sim, 2);
    expect(of(log, "flash")).toHaveLength(2);
    expect(of(log, "blind")).toHaveLength(0);
    expect(blindness(walled) + blindness(smoked)).toBe(0);
    // The wall between: the bang at half. The smoke: the bang whole (from the nearer flash, 8 m off).
    expect(deafness(walled)).toBeCloseTo(flashBang(3, true), 9);
    expect(deafness(smoked)).toBeCloseTo(flashBang(8, false), 9);
  });

  test("the bang reaches everyone near whichever way they face; the close ones are dazed", () => {
    const sim = yardSim();
    const near = addAt(sim, 9.5, 7.5, { aim: Math.PI });
    const far = addAt(sim, 3.5, 12.5, { aim: -Math.PI / 2 });
    pop(sim, 12.5, 7.5);
    runTicks(sim, 1);
    expect(deafness(near)).toBeCloseTo(flashBang(3, false), 9);
    expect(statusAmount(near, DAZED)).toBeCloseTo(dazeOf(flashBang(3, false)), 9);
    expect(deafness(far)).toBeGreaterThan(0);
    expect(deafness(far)).toBeLessThan(deafness(near));
    expect(statusAmount(far, DAZED)).toBe(0);
  });

  test("the whiteout holds FLASH.holdMax × a², then fades at the status's decay to nothing", () => {
    const sim = yardSim();
    const s = addAt(sim, 9.5, 2.5, { aim: Math.PI });
    const aim = () => new Map([[s.id, cmd({ aimAngle: Math.PI })]]);
    const log = runTicks(sim, 1, aim);
    pop(sim, 12.5, 2.5);
    log.push(...runTicks(sim, 2, aim));
    const amount = of(log, "blind")[0]!.amount;
    expect(amount).toBeGreaterThan(0.2);
    expect(amount).toBeLessThan(0.6);
    runTicks(sim, ticks(blindHoldFor(amount)) - 4, aim);
    expect(blindness(s)).toBe(amount);
    runTicks(sim, ticks(amount / DECAY / 2) + 6, aim);
    expect(blindness(s)).toBeGreaterThan(0);
    expect(blindness(s)).toBeLessThan(amount * 0.6);
    runTicks(sim, ticks(amount / DECAY), aim);
    expect(blindness(s)).toBe(0);
  });

  test("a flash under the arcade's roof whites out more than the same one in the courtyard", () => {
    const at = (spot: { x: number; y: number }): number => {
      const sim = new Sim(parseMap(DUST_YARD), { seed: 9 });
      const s = addAt(sim, spot.x - 3, spot.y, { aim: Math.PI });
      pop(sim, spot.x, spot.y);
      runTicks(sim, 2, () => new Map([[s.id, cmd({ aimAngle: Math.PI })]]));
      return blindness(s);
    };
    const inside = at(SPOTS.arcadeInside);
    const outside = at(SPOTS.courtyard);
    expect(outside).toBeGreaterThan(0.3);
    expect(inside).toBeGreaterThan(outside + 0.25);
  });

  test("popFlash on its own (a grenade record put straight in): light and bang, the order of events kept", () => {
    const sim = yardSim();
    const s = addAt(sim, 9.5, 7.5, { aim: 0 });
    const g = { id: 999, kind: "projectile", def: "flash", item: "flash", x: 12.5, y: 7.5, z: 0.06, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: 0, dead: false } as unknown as ProjectileEntity;
    const n = sim.log.length;
    popFlash(sim, g, FLASHBANG_POP);
    expect(sim.log.slice(n).map((e) => e.type)).toEqual(["flash", "status", "blind", "status", "status"]);
    expect(blindness(s)).toBeGreaterThan(0.9);
    expect(deafness(s)).toBeGreaterThan(0.9);
  });
});
