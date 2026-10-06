/**
 * Bot soak on Dust Valley (the big map): five simulated minutes of 4 v 4 —
 * two runs agree tick for tick, nothing becomes NaN, no bot stands idle for
 * 8 s, people die, all three modes are used — and eight bots of one team
 * patrolling for four minutes reach every district of the valley.
 */
import { describe, expect, test } from "bun:test";
import { DISTRICTS, DUST_VALLEY } from "../src/maps/dust-valley";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { GunId, Team } from "../src/sim/types";
import { TICK_DT } from "../src/sim/types";

const MAP = parseMap(DUST_VALLEY);
const PRIMARIES: readonly GunId[] = ["carbine", "scattergun", "longshot"];
/** Sample every half second; a bot alive this long must have moved a metre or fired. */
const SAMPLE = 32;
const WINDOW = 8;

function skirmish(seed: number, perTeam: number, oneTeam = false): Sim {
  const sim = new Sim(MAP, { seed });
  for (let i = 0; i < perTeam; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: PRIMARIES[i % 3]! });
    sim.addSoldier({ name: `task${i}`, team: (oneTeam ? 0 : 1) as Team, isBot: true, primary: PRIMARIES[(i + 1) % 3]! });
  }
  return sim;
}

function finite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${path}[${i}]`, bad));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`, bad);
}

describe("bot soak on Dust Valley", () => {
  test(
    "five minutes of 4v4: deterministic, no NaNs, no stuck bots, deaths happen",
    () => {
      const a = skirmish(0x7a11e7, 4);
      const b = skirmish(0x7a11e7, 4);
      let deaths = 0;
      a.events.on("death", (e) => {
        if (e.victimKind === "soldier") deaths++;
      });
      const since = new Map<number, { x: number; y: number; tick: number; shots: number }>();
      const stuck: string[] = [];
      const modes = new Set<string>();
      const none = new Map();
      const ticks = Math.round((5 * 60) / TICK_DT);
      for (let t = 1; t <= ticks; t++) {
        a.step(none);
        b.step(none);
        if (t % SAMPLE !== 0) continue;
        expect(a.stateHash()).toBe(b.stateHash());
        if (t % (SAMPLE * 20) === 0) {
          const bad: string[] = [];
          finite(a.state, "state", bad);
          expect(bad).toEqual([]);
        }
        for (const s of a.state.soldiers) {
          modes.add(s.bot!.mode);
          const l = since.get(s.id);
          // Manning a gun (sim/seats/) is holding still on purpose: it watches its sector or fires the gun.
          if (!s.alive || !l || Math.hypot(s.x - l.x, s.y - l.y) > 1 || s.shotCount !== l.shots || s.seat >= 0) {
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          } else if ((t - l.tick) * TICK_DT > WINDOW) {
            stuck.push(`${s.name} at ${s.x.toFixed(1)},${s.y.toFixed(1)} (${s.bot!.mode})`);
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          }
        }
      }
      expect(stuck).toEqual([]);
      // Fights happen: a liveness floor, not a target (any change to the map's entities moves this seeded count a few either way).
      expect(deaths).toBeGreaterThan(10);
      for (const m of ["patrol", "engage", "search"]) expect(modes.has(m)).toBe(true);
      for (const s of a.state.soldiers) expect(a.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
    },
    120_000,
  );

  test(
    "patrolling bots reach every district of the valley",
    () => {
      const sim = skirmish(0x5eed, 4, true);
      const visited = new Set<string>();
      const none = new Map();
      const ticks = Math.round((4 * 60) / TICK_DT);
      for (let t = 1; t <= ticks; t++) {
        sim.step(none);
        if (t % 64 !== 0) continue;
        for (const s of sim.state.soldiers) {
          for (const [name, r] of Object.entries(DISTRICTS)) if (s.x >= r.x0 && s.x < r.x1 && s.y >= r.y0 && s.y < r.y1) visited.add(name);
        }
      }
      expect([...visited].sort()).toEqual(Object.keys(DISTRICTS).sort());
    },
    120_000,
  );
});
