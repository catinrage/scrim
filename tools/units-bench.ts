/**
 * The base-war units' bench (sim/units/README.md): does a match of 400 units hold the sim's 64 ticks a second?
 *
 *   bun tools/units-bench.ts [seconds=60] [cap=200] [town|brawl]
 *
 * A 208 × 120 m town built here (blocks of buildings, three lanes east–west, alleys between them; no rendering, no
 * network): each side starts with `cap` units spread down its half of its three lanes, mixed from the tier 1–2 roster,
 * and its base sends squads again whenever it is under the cap — so the count stays near 2 × cap as they fight. It
 * `brawl` as a fourth argument starts both sides 30 m apart in the open instead, so nearly every unit fights at once
 * (the worst case). It prints the tick's cost (mean, p50, p95, p99, worst), the units alive, and the shots, hits and deaths a second.
 */
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import { fieldsCached, spawnLane, spawnSquad, unitCount, unitsIn } from "../src/sim/units";

const seconds = Number(process.argv[2] ?? 60);
const cap = Number(process.argv[3] ?? 200);
/** "town": the lanes as a match plays them; "brawl": both sides start 30 m apart in the open, everyone in the fight. */
const scene = process.argv[4] === "brawl" ? "brawl" : "town";
const W = 208;
const H = 120;
const LANES_Y = [20, 60, 100];

/** The town: walls round it, blocks of buildings 10 × 12 between 6 m streets, the three lanes 8 m wide, alleys 3 m. */
function town(): string[] {
  const rows: string[] = [];
  for (let y = 0; y < H; y++) {
    let r = "";
    for (let x = 0; x < W; x++) {
      const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      const base = x < 24 || x >= W - 24;
      const lane = LANES_Y.some((ly) => Math.abs(y - ly) <= 4);
      const street = x % 16 < 3 || y % 18 < 3;
      const block = scene === "town" && !base && !lane && !street;
      r += edge || block ? "H" : ".";
    }
    rows.push(r);
  }
  // Spawn markers the parser wants (soldiers are not part of this bench).
  rows[2] = `H${"A"}${rows[2]!.slice(2, W - 2)}${"B"}H`;
  return rows;
}

const ROSTER = ["rifleman", "rifleman", "rocket-trooper", "sniper", "medic", "assault", "marksman", "pickup-gunner", "recon-drone"];

const sim = new Sim(parseMap({ id: "bench-town", name: "Bench town", map: town() }), { seed: 11, rules: { botsAi: false } });
for (let team = 0; team < 2; team++) {
  for (let i = 0; i < LANES_Y.length; i++) {
    const y = LANES_Y[i]!;
    const xs = [12, 40, 72, 104, 136, 168, 196];
    const path = (team === 0 ? xs : [...xs].reverse()).map((x) => ({ x: x + 0.5, y: y + 0.5 }));
    spawnLane(sim, { team, index: i, path });
  }
}

let next = 0;
/** One squad from team `team`'s base (or, at the start, from down its half of the lane). */
function send(team: number, start: boolean): void {
  const unit = ROSTER[next++ % ROSTER.length]!;
  const lane = next % 3;
  const y = LANES_Y[lane]! + 0.5 + ((next * 7) % 5) - 2;
  const span = start ? (scene === "brawl" ? 76 + ((next * 13) % 12) : (next * 37) % 80) : 0;
  const x = team === 0 ? 12 + span : W - 12 - span;
  spawnSquad(sim, { unit, team, owner: -1, x, y, angle: team === 0 ? 0 : Math.PI, lane });
}

for (let team = 0; team < 2; team++) while (unitCount(sim, team) < cap) send(team, true);

const counts = { shot: 0, hit: 0, unitDown: 0 };
sim.events.on("shot", () => counts.shot++);
sim.events.on("hit", () => counts.hit++);
sim.events.on("unitDown", () => counts.unitDown++);

const none = new Map();
// A second to warm up (the fields are made as the lanes are first walked; the JIT settles).
for (let i = 0; i < 64; i++) sim.step(none);
counts.shot = counts.hit = counts.unitDown = 0;

const ticks = Math.round(seconds / TICK_DT);
const costs: number[] = [];
let alive = 0;
let engaged = 0;
for (let i = 0; i < ticks; i++) {
  // The bases refill once a second, as spawners would.
  if (i % 64 === 0) for (let team = 0; team < 2; team++) while (unitCount(sim, team) < cap) send(team, scene === "brawl");
  const t0 = Bun.nanoseconds();
  sim.step(none);
  costs.push((Bun.nanoseconds() - t0) / 1e6);
  alive += unitsIn(sim).length;
  for (const u of unitsIn(sim)) if (u.target >= 0) engaged++;
}

costs.sort((a, b) => a - b);
const at = (q: number) => costs[Math.min(costs.length - 1, Math.floor(q * costs.length))]!;
const mean = costs.reduce((a, b) => a + b, 0) / costs.length;
const budget = TICK_DT * 1000;
const per = (n: number) => (n / seconds).toFixed(0);
console.log(`units bench (${scene}): ${seconds} s of play, cap ${cap} a side, ${(alive / ticks).toFixed(0)} units alive and ${(engaged / ticks).toFixed(0)} aiming at something on average, 3 lanes a side, ${fieldsCached(sim.map)} flow fields`);
console.log(`tick (ms): mean ${mean.toFixed(2)}  p50 ${at(0.5).toFixed(2)}  p95 ${at(0.95).toFixed(2)}  p99 ${at(0.99).toFixed(2)}  worst ${costs[costs.length - 1]!.toFixed(2)}  (budget ${budget.toFixed(2)} at 64 ticks/s)`);
console.log(`a second: ${per(counts.shot)} shots, ${per(counts.hit)} hits, ${per(counts.unitDown)} units down`);
console.log(mean <= budget && at(0.99) <= budget ? "HOLDS 64 ticks/s" : `DOES NOT HOLD: ${(1000 / mean).toFixed(0)} ticks/s at the mean`);
