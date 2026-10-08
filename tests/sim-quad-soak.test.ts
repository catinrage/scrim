/**
 * Bot soak on Dust Valley with its quads (src/maps/dust-valley/quads.ts): four simulated minutes of 5 v 5 — two runs
 * agree tick for tick, nothing becomes NaN, bots climb on the quads, one drives one off, and no bot is ever stuck: not
 * on its feet (8 s without moving a metre or firing) nor on a quad going nowhere (longer than a pillion waits for a
 * rider, sim/bot-vehicles.ts RIDE.wait, without firing).
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { RIDE } from "../src/sim/bot-vehicles";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { GunId, Team } from "../src/sim/types";
import { TICK_DT } from "../src/sim/types";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { VEHICLE } from "../src/sim/vehicles/vehicle";

const MAP = parseMap(DUST_VALLEY);
const PRIMARIES: readonly GunId[] = ["carbine", "scattergun", "longshot"];
/** Sample every half second; a bot on its feet this long must have moved a metre or fired. */
const SAMPLE = 32;
const WINDOW = 8;
/** On a quad that goes nowhere, a bot must have fired, or got off, this long after it sat (s). */
const PARKED = RIDE.wait + 4;

function skirmish(seed: number): Sim {
  const sim = new Sim(MAP, { seed });
  for (let i = 0; i < 5; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: PRIMARIES[i % 3]! });
    sim.addSoldier({ name: `task${i}`, team: 1 as Team, isBot: true, primary: PRIMARIES[(i + 1) % 3]! });
  }
  return sim;
}

describe("bot soak on Dust Valley with its quads", () => {
  test(
    "four minutes of 5v5: deterministic, no NaNs, the quads ridden and driven, no bot stuck on foot or on a quad",
    () => {
      const a = skirmish(0x7a11e7);
      const b = skirmish(0x7a11e7);
      const quads = a.world.all(VEHICLE).filter((e) => e.def === "quad");
      expect(quads).toHaveLength(3);
      const ids = new Set(quads.map((e) => e.id));
      let boarded = 0;
      a.events.on("seat", (e) => {
        if (e.taken && ids.has(e.entityId)) boarded++;
      });
      let fastest = 0;
      const since = new Map<number, { x: number; y: number; tick: number; shots: number }>();
      const stuck: string[] = [];
      const none = new Map();
      const ticks = Math.round((4 * 60) / TICK_DT);
      for (let t = 1; t <= ticks; t++) {
        a.step(none);
        b.step(none);
        for (const e of a.world.all(VEHICLE)) if (ids.has(e.id)) fastest = Math.max(fastest, Math.hypot(e.vx, e.vy));
        if (t % SAMPLE !== 0) continue;
        expect(a.stateHash()).toBe(b.stateHash());
        for (const s of a.state.soldiers) {
          const l = since.get(s.id);
          const quad = s.seat >= 0 && ids.has(s.seat);
          // At a gun or in another vehicle: holding still on purpose. On a quad: it must go somewhere, fire, or get off.
          const held = s.seat >= 0 && !quad;
          if (!s.alive || !l || Math.hypot(s.x - l.x, s.y - l.y) > 1 || s.shotCount !== l.shots || held) {
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          } else if ((t - l.tick) * TICK_DT > (quad ? PARKED : WINDOW)) {
            stuck.push(`${s.name} at ${s.x.toFixed(1)},${s.y.toFixed(1)} (${quad ? `on quad ${s.seat}` : s.bot!.mode})`);
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          }
        }
      }
      expect(stuck).toEqual([]);
      expect(boarded).toBeGreaterThan(2);
      expect(fastest).toBeGreaterThan(5);
      for (const s of a.state.soldiers) expect(a.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
      for (const e of a.world.all(VEHICLE) as VehicleEntity[]) expect(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.angle)).toBe(true);
    },
    120_000,
  );
});
