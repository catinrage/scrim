/**
 * A base war played by the view alone (`?commander=demo`, the screenshot harness's base-war scenes): a stand-in
 * for the mode, the units and the map while those land — the design's six spawners and the sentries on a bar, three
 * lanes over whatever map is loaded (the map's own lane marks when it has them), squads that march them, meet and
 * fight, a wallet that drips. Nothing of it is the sim's: it lives in the page, on the page's clock, and the orders it
 * is given change it at once. It answers through the same port as a live match, so the view cannot tell them apart.
 */
import { BUILDINGS } from "../../sim/content";
import type { BuildingDef } from "../../sim/build/types";
import { buildMenu, spawnerWork, type CmdBuilding, type CmdLane, type CmdOrder, type CmdPad, type CmdRoute, type CmdSide, type CmdState, type CmdUnit, type CmdZone, type CommanderPort, type Stance, type UnitRole } from "./port";
import { alongPath, nearestShare } from "./squads";

interface Spawner {
  readonly id: string;
  readonly name: string;
  readonly blurb: string;
  readonly price: number;
  readonly role: UnitRole;
  readonly item: string;
  readonly every: number;
  readonly squad: number;
}

/** The design's first roster (tier 1), as the demo's defs. */
const ROSTER: readonly Spawner[] = [
  { id: "demo-barracks", name: "Barracks", blurb: "Riflemen · AK-47 and M4", price: 300, role: "infantry", item: "ak47", every: 9, squad: 5 },
  { id: "demo-rocket-range", name: "Rocket Range", blurb: "Rocket troops · RPG-7", price: 450, role: "infantry", item: "rpg7", every: 13, squad: 3 },
  { id: "demo-sniper-lodge", name: "Sniper Lodge", blurb: "Snipers · SSG 08", price: 400, role: "infantry", item: "ssg08", every: 14, squad: 2 },
  { id: "demo-field-hospital", name: "Field Hospital", blurb: "Medics · heal nearby squads", price: 350, role: "support", item: "sidearm", every: 15, squad: 2 },
  { id: "demo-motor-pool", name: "Motor Pool", blurb: "Pickups with a gunner", price: 700, role: "vehicle", item: "m249", every: 20, squad: 1 },
  { id: "demo-airfield", name: "Airfield", blurb: "Recon drones · mark targets", price: 900, role: "air", item: "scout-drone", every: 18, squad: 2 },
];

const BRANCH_NAMES: Readonly<Record<string, readonly [string, string]>> = {
  "demo-barracks": ["Assault squad", "Marksmen"],
  "demo-rocket-range": ["Tank hunters", "Grenadiers"],
  "demo-sniper-lodge": ["AWP snipers", "Spotters"],
  "demo-field-hospital": ["Combat medics", "Field engineers"],
  "demo-motor-pool": ["Humvees", "Troop trucks"],
  "demo-airfield": ["HE drones", "Interceptors"],
};

/** The demo's defs: a spawner per roster line, its two branches a tier up, built as BuildingDefs over a real one's body. */
function demoDefs(): Map<string, BuildingDef> {
  const body = BUILDINGS.get("supply-depot");
  const out = new Map<string, BuildingDef>();
  for (const r of ROSTER) {
    const names = BRANCH_NAMES[r.id]!;
    const branches = names.map((_, i) => `${r.id}-${i === 0 ? "a" : "b"}`);
    const make = (id: string, name: string, blurb: string, price: number, tier: number, next: readonly string[]): BuildingDef =>
      ({ ...body, id, name, blurb, price, hp: 2400 * tier, works: [{ kind: "spawner", unit: r.id, every: r.every, tier, branches: next } as never] }) as BuildingDef;
    out.set(r.id, make(r.id, r.name, r.blurb, r.price, 1, branches));
    names.forEach((n, i) => out.set(branches[i]!, make(branches[i]!, `${r.name} · ${n}`, n, Math.round(r.price * 1.6), 2, [])));
  }
  return out;
}

interface DemoUnit {
  id: number;
  def: string;
  team: number;
  x: number;
  y: number;
  angle: number;
  hp: number;
  squad: number;
  lane: number;
  role: UnitRole;
  item: string;
  /** How far along its lane (0..1 of it, its side's way), its place in the squad. */
  share: number;
  slot: number;
  cool: number;
}

interface DemoBuilding {
  id: number;
  def: BuildingDef;
  team: number;
  x: number;
  y: number;
  hp: number;
  lane: number;
  left: number;
  hq: boolean;
}

export interface DemoPort extends CommanderPort {
  /** `dt` s of the demo's battle (the view steps it, once a frame). */
  step(dt: number): void;
  /** Where fights flared since the last call (a pulse each). */
  fights(): readonly { x: number; y: number; w: number; id?: number; angle?: number }[];
}

/** A demo battle over a map `w` × `h` m with these routes (none: three made up across it). */
export function demoPort(w: number, h: number, mapRoutes: readonly CmdRoute[] = [], seed = 7): DemoPort {
  const defs = demoDefs();
  const menu = buildMenu([...ROSTER.map((r) => defs.get(r.id)!), ...BUILDINGS.all]);
  let rng = seed >>> 0 || 1;
  const rand = (): number => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296);
  let nextId = 1;
  let time = 0;
  const routes: CmdRoute[] = mapRoutes.length > 0 ? [...mapRoutes] : [0, 1, 2].map((lane) => madeRoute(w, h, lane));
  const lanes: { stance: Stance; rally: number }[][] = [0, 1].map(() => routes.map(() => ({ stance: "attack" as Stance, rally: 0.5 })));
  const units: DemoUnit[] = [];
  const buildings: DemoBuilding[] = [];
  const flares: { x: number; y: number; w: number; id?: number; angle?: number }[] = [];
  let wallet = 1850;
  const sides: { age: number; toward: number; lost: number }[] = [0, 1].map(() => ({ age: 1, toward: 0, lost: 0 }));
  const zones: CmdZone[] = [0, 1].map((team) => ({ team, x: team === 0 ? w * 0.085 : w * 0.915, y: h / 2, w: w * 0.13, h: h * 0.7, angle: 0 }));
  const hqs = zones.map((z) => ({ team: z.team, x: z.team === 0 ? w * 0.03 + 3 : w * 0.97 - 3, y: h / 2 }));
  const pads: CmdPad[] = routes.flatMap((r) => [0.3, 0.5, 0.7].map((s, order) => {
    const p = alongPath(r.path, s, { x: 0, y: 0, angle: 0 });
    return { lane: r.lane, order, x: p.x, y: p.y, radius: 4, team: order === 0 ? 0 : order === 2 ? 1 : -1 };
  }));
  // Each side's HQ and a starting base (mirrored), spread over its ground.
  const hqDef = BUILDINGS.get("med-tent");
  for (const team of [0, 1]) {
    const z = zones[team]!;
    buildings.push({ id: nextId++, def: hqDef, team, x: hqs[team]!.x, y: hqs[team]!.y, hp: 1, lane: 1, left: 0, hq: true });
    ROSTER.forEach((r, i) => {
      if (team === 0 && i >= 5) return;
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = z.x + (col - 0.5) * 9 * (team === 0 ? 1 : -1);
      const y = z.y + (row - 1) * 14;
      buildings.push({ id: nextId++, def: defs.get(r.id)!, team, x, y, hp: 0.6 + rand() * 0.4, lane: i % 3, left: rand() * r.every, hq: false });
    });
  }

  const pathOf = (team: number, lane: number): readonly number[] => {
    const p = routes[lane]!.path;
    if (team === 0) return p;
    const out: number[] = [];
    for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
    return out;
  };
  const rosterOf = (def: BuildingDef): Spawner => ROSTER.find((r) => r.id === spawnerWork(def)?.unit) ?? ROSTER[0]!;
  const at = { x: 0, y: 0, angle: 0 };

  function spawn(b: DemoBuilding): void {
    const r = rosterOf(b.def);
    const squad = nextId++;
    const n = r.squad + (spawnerWork(b.def)!.tier - 1);
    for (let i = 0; i < n; i++) units.push({ id: nextId++, def: r.id, team: b.team, x: b.x + (rand() - 0.5) * 3, y: b.y + (rand() - 0.5) * 3, angle: b.team === 0 ? 0 : Math.PI, hp: 1, squad, lane: b.lane, role: r.role, item: r.item, share: 0, slot: i, cool: rand() });
  }

  function step(dt: number): void {
    if (dt <= 0) return;
    time += dt;
    wallet += dt * 14;
    for (const b of buildings) {
      if (b.hq) continue;
      b.left -= dt;
      if (b.left <= 0) {
        b.left += rosterOf(b.def).every;
        if (units.filter((u) => u.team === b.team).length < 200) spawn(b);
      }
    }
    for (const u of units) {
      const path = pathOf(u.team, u.lane);
      const lane = lanes[u.team]![u.lane]!;
      // The nearest enemy in reach: it stops and fights; otherwise it walks its lane to the rally (hold) or on (attack).
      let foe: DemoUnit | null = null;
      let best = u.role === "air" ? 16 : 13;
      for (const v of units) {
        if (v.team === u.team || v.hp <= 0) continue;
        const d = Math.hypot(v.x - u.x, v.y - u.y);
        if (d < best) {
          best = d;
          foe = v;
        }
      }
      if (foe) {
        u.angle = Math.atan2(foe.y - u.y, foe.x - u.x);
        u.cool -= dt;
        if (u.cool <= 0) {
          u.cool = 0.5 + rand() * 0.6;
          foe.hp -= 0.08 + rand() * 0.1;
          flares.push({ x: (u.x + foe.x) / 2, y: (u.y + foe.y) / 2, w: 1 });
        }
        continue;
      }
      const goal = lane.stance === "attack" ? 1 : lane.stance === "hold" ? lane.rally : Math.min(lane.rally, 0.12);
      const len = pathLength(path);
      const speed = (u.role === "vehicle" ? 6.5 : u.role === "air" ? 8 : 3.4) / Math.max(1, len);
      if (Math.abs(goal - u.share) > speed * dt) u.share += Math.sign(goal - u.share) * speed * dt;
      alongPath(path, u.share, at);
      // In its squad's loose block round the lane's line.
      const side = (u.slot % 3) - 1;
      const back = Math.floor(u.slot / 3);
      const tx = at.x - Math.sin(at.angle) * side * 1.6 - Math.cos(at.angle) * back * 1.5;
      const ty = at.y + Math.cos(at.angle) * side * 1.6 - Math.sin(at.angle) * back * 1.5;
      const k = Math.min(1, dt * 3);
      const mx = (tx - u.x) * k;
      const my = (ty - u.y) * k;
      if (Math.hypot(mx, my) > 1e-3) u.angle = Math.atan2(my, mx);
      u.x += mx;
      u.y += my;
    }
    for (let i = units.length - 1; i >= 0; i--) {
      const u = units[i]!;
      if (u.hp > 0) continue;
      flares.push({ x: u.x, y: u.y, w: 4, id: u.id, angle: u.angle + Math.PI });
      units.splice(i, 1);
    }
  }

  function read(): CmdState {
    const cmdUnits: CmdUnit[] = units.map((u) => ({ id: u.id, def: u.def, team: u.team, x: u.x, y: u.y, angle: u.angle, aim: u.angle, z: u.role === "air" ? 6 : 0, health: Math.max(0, u.hp), squad: u.squad, lane: u.lane, role: u.role, item: u.item }));
    const cmdLanes: CmdLane[] = [0, 1].flatMap((team) => routes.map((r, i) => ({ id: 900 + team * 10 + i, team, index: r.lane, path: pathOf(team, i), rally: lanes[team]![i]!.rally, stance: lanes[team]![i]!.stance })));
    const cmdBuildings: CmdBuilding[] = buildings.map((b) => {
      const work = spawnerWork(b.def);
      return { id: b.id, def: b.def, team: b.team, owner: b.team === 0 ? 1 : 2, x: b.x, y: b.y, angle: 0, health: b.hp, progress: 1, spawner: work ? { ...work, left: b.left, lane: b.lane } : null, hq: b.hq, ruin: false };
    });
    const cmdSides: CmdSide[] = [0, 1].map((team) => ({ hq: buildings.find((b) => b.hq && b.team === team)!.id, shield: true, lost: sides[team]!.lost, units: units.filter((u) => u.team === team).length, age: sides[team]!.age, ageCost: sides[team]!.age >= 3 ? 0 : 1500 * sides[team]!.age, toward: sides[team]!.toward }));
    return { side: 0, me: 1, wallet: Math.floor(wallet), sides: cmdSides, cap: 200, winner: -1, units: cmdUnits, lanes: cmdLanes, buildings: cmdBuildings, zones, pads, hqs, routes, menu };
  }

  function order(o: CmdOrder, answer?: (why: string) => void): void {
    const say = (why: string): void => answer?.(why);
    switch (o.order) {
      case "build": {
        const [defId, x, y, , lane] = o.args;
        const def = defs.get(defId) ?? BUILDINGS.find(defId);
        if (!def) return say("unknown");
        if (wallet < def.price) return say("money");
        wallet -= def.price;
        buildings.push({ id: nextId++, def, team: 0, x, y, hp: 1, lane, left: spawnerWork(def)?.every ?? 0, hq: false });
        return say("");
      }
      case "lane": {
        const b = buildings.find((b) => b.id === o.args[0]);
        if (b) b.lane = o.args[1];
        return say(b ? "" : "gone");
      }
      case "rally": {
        const [lane, x, y] = o.args;
        const l = lanes[0]![lane];
        if (!l) return say("lane");
        l.rally = nearestShare(pathOf(0, lane), x, y).share;
        return say("");
      }
      case "stance": {
        const l = lanes[0]![o.args[0]];
        if (l) l.stance = o.args[1];
        return say(l ? "" : "lane");
      }
      case "upgrade": {
        const b = buildings.find((b) => b.id === o.args[0]);
        const next = b ? spawnerWork(b.def)?.branches[o.args[1]] : undefined;
        const def = next ? defs.get(next) : undefined;
        if (!b || !def) return say("tier");
        if ((spawnerWork(def)?.tier ?? 1) > sides[0]!.age) return say("age");
        if (wallet < def.price) return say("money");
        wallet -= def.price;
        b.def = def;
        return say("");
      }
      case "age": {
        const s = sides[0]!;
        const cost = s.age >= 3 ? 0 : 1500 * s.age;
        if (cost === 0) return say("max");
        const put = Math.min(wallet, cost - s.toward);
        wallet -= put;
        s.toward += put;
        if (s.toward >= cost) {
          s.age++;
          s.toward = 0;
        }
        return say("");
      }
    }
  }

  return {
    read,
    order,
    def: (id) => defs.get(id) ?? BUILDINGS.find(id),
    role: (unit) => ROSTER.find((r) => r.id === unit)?.role ?? "infantry",
    step,
    fights() {
      const out = flares.slice();
      flares.length = 0;
      return out;
    },
  };
}

function pathLength(path: readonly number[]): number {
  let total = 0;
  for (let i = 2; i < path.length; i += 2) total += Math.hypot(path[i]! - path[i - 2]!, path[i + 1]! - path[i - 1]!);
  return total;
}

/** A lane made up across a map with none of its own: from the west base to the east one, bowed out toward its edge. */
function madeRoute(w: number, h: number, lane: number): CmdRoute {
  const path: number[] = [];
  const y0 = h * (0.2 + 0.3 * lane);
  const bow = (lane - 1) * h * 0.08;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    path.push(w * (0.16 + 0.68 * t), y0 + bow * Math.sin(t * Math.PI) + (lane === 1 ? Math.sin(t * Math.PI * 2) * h * 0.04 : 0));
  }
  return { lane, path, width: 8 };
}
