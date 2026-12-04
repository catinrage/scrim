/**
 * The sentinels: Thorne (hedges, a snare, a healing grove, an overgrowth that roots), Forge (walls, an overclock, a
 * shield for the team, a bastion) and Lumen (a flare that heals, mending, a lance of sunlight, a fallen ally brought
 * back). They lock ground down and keep the team alive.
 */
import { math, player, players, store, world, type Json, type Player, type TileInfo, type Vec } from "scrim";
import { buff, defineInnate, defineKit, defineLater, definePulse, later, lend, pulse, shield } from "./kit";
import { reveal } from "./heroes-initiators";
import { dist, foesNear, friendsNear, fx, kitOf, memOf, now, saveMem, sfx, sight, target } from "./state";

const THORNE = "#5edb63", FORGE = "#2fd6b0", LUMEN = "#ffe27a";

// ------------------------------------------------------------------ Thorne

/** Briar snares: one a Thorne, hidden from enemies, sprung by the first to step in. */
interface Snare { owner: number; team: number; x: number; y: number }
const getSnares = (): Snare[] => (store.get("snares") as unknown as Snare[] | undefined) ?? [];
const setSnares = (list: Snare[]): void => store.set("snares", list.length ? (list as unknown as Json) : undefined);
export const forgetSnares = (): void => store.set("snares", undefined);
/** Spring the snares enemies stand in; show each to its own team now and then. Run every quarter second. */
export function springSnares(): void {
  const prev = getSnares();
  if (!prev.length) return;
  let list = prev;
  let changed = false;
  for (const s of [...prev]) {
    const owner = players.all().find((q) => q.id === s.owner);
    if (!owner) { list = list.filter((t) => t !== s); changed = true; continue; }
    const q = foesNear(owner, s.x, s.y, 1.1)[0];
    if (!q) {
      if (Math.floor(now() * 4) % 6 === 0) fx("sigil", s, THORNE, { team: s.team, scale: 0.6 });
      continue;
    }
    list = list.filter((t) => t !== s);
    setSnares(list);
    changed = false;
    q.status("snared", 1, 2, owner.id);
    reveal(q, owner, 2);
    q.damage(10, owner.id, "blade");
    fx("burst", s, THORNE, { scale: 0.9 });
    fx("sigil", s, THORNE, { scale: 1.2 });
    sfx("hedge", s);
  }
  if (changed) setSnares(list);
}

definePulse("grove", (i, arg) => {
  const [id, x, y, power] = arg as [number, number, number, number];
  const p = player(id);
  if (!p) return;
  const at = { x, y };
  for (const a of friendsNear(p, x, y, 4)) if (a.hp < a.hpMax) { a.heal(5 * power); fx("motes", a.position, THORNE, { scale: 0.6 }); }
  if (i % 2 === 0) fx("sigil", at, THORNE, { scale: 4 });
  fx("motes", at, THORNE, { scale: 2.5 });
});

defineKit("thorne", [
  // Q · Thornseed: a ring of thorn hedge where it lands.
  (p) => {
    if (p.throwProjectile("thornseed", "thornseed") === null) return false;
    sfx("hedge", p.position, 0.4);
    return true;
  },
  // E · Briar Snare: hidden where he aims, within 10 m.
  (p) => {
    const at = target(p, 10);
    if (!world.isWalkable(at.x, at.y)) return false;
    const list = getSnares().filter((s) => s.owner !== p.id);
    list.push({ owner: p.id, team: p.team, x: at.x, y: at.y });
    setSnares(list);
    fx("sigil", at, THORNE, { team: p.team });
    fx("trail", p.position, THORNE, { to: at, team: p.team });
    sfx("hedge", p.position, 0.3);
    return true;
  },
  // F · Mending Grove: allies within 4 m heal for 6 s.
  (p, c) => {
    const at = target(p, 6);
    sfx("hedge", at, 0.6);
    pulse("grove", Math.round(12 * c.duration), 0.5, [p.id, at.x, at.y, c.power]);
    return true;
  },
  // X · Overgrowth: hedges burst up round a point and root everyone inside.
  (p, c) => {
    const at = target(p, 20);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, x = at.x + math.cos(a) * 3, y = at.y + math.sin(a) * 3;
      if (world.isWalkable(x, y)) world.spawnProjectile("thornseed", x, y, { owner: p.id, item: "thornseed", z: 0.4, vz: -3 });
    }
    for (const q of foesNear(p, at.x, at.y, 4.5)) { q.status("snared", 1, 1.5 * c.duration, p.id); fx("sigil", q.position, THORNE); }
    fx("shockwave", at, THORNE, { scale: 1.6 });
    fx("burst", at, THORNE, { scale: 1.8 });
    sfx("hedge", at);
    return true;
  },
]);
defineInnate("thorne", {
  taken: (p) => (memOf(p).still >= 1.5 ? 0.8 : 1),
  tick: (p) => { if (memOf(p).still === 1.5) fx("sigil", p.position, THORNE, { scale: 0.7, team: p.team }); },
});

// ------------------------------------------------------------------ Forge

type WallStore = Record<string, TileInfo[]>;
const getWalls = (): WallStore => (store.get("walls") as unknown as WallStore | undefined) ?? {};
const setWalls = (walls: WallStore): void => store.set("walls", Object.keys(walls).length ? (walls as unknown as Json) : undefined);
export const forgetWalls = (): void => store.set("walls", undefined);

defineLater("wall", (id) => {
  const key = String(id);
  const walls = getWalls();
  const raised = walls[key];
  if (!raised) return;
  delete walls[key];
  setWalls(walls);
  for (const t of raised) world.setTile(t.x, t.y, { solid: t.solid, height: t.height, wall: t.wall, floor: t.floor, flags: t.flags, hp: t.hp });
});

/** A wall of `n` tiles across `p`'s aim at `at`, `hp` each, for `seconds`, then the ground as it was. */
function wall(p: Player, at: Vec, n: number, hp: number, seconds: number, solid: TileInfo["solid"]): boolean {
  const across = p.aim + Math.PI / 2, cx = math.cos(across), cy = math.sin(across);
  const raised: TileInfo[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < n; i++) {
    const o = i - (n - 1) / 2, x = Math.floor(at.x + cx * o), y = Math.floor(at.y + cy * o), key = `${x},${y}`;
    const was = world.tile(x, y);
    if (seen.has(key) || !was || was.solid !== "floor") continue;
    seen.add(key);
    if (!world.setTile(x, y, { solid, height: solid === "low" ? 1 : solid === "wall" ? 2 : 3, wall: "metal", hp })) continue;
    raised.push(was);
    fx("shield", { x: x + 0.5, y: y + 0.5 }, FORGE, { scale: 0.7 });
  }
  if (!raised.length) return false;
  const nextId = Number(store.get("nextWall") ?? 0) + 1;
  store.set("nextWall", nextId);
  const walls = getWalls();
  walls[String(nextId)] = raised;
  setWalls(walls);
  later(seconds, "wall", nextId);
  return true;
}

defineKit("forge", [
  // Q · Barricade: a breakable wall three tiles wide where he aims.
  (p, c) => {
    if (!wall(p, target(p, 10), 3, 300, 20 * c.duration, "wall")) return false;
    sfx("armour", target(p, 10));
    return true;
  },
  // E · Overclock: allies near fire and reload faster.
  (p, c) => {
    for (const a of friendsNear(p, p.x, p.y, 6)) {
      buff(a, "overclock", 6 * c.duration, { fireRate: 1.2, reload: 1.3 });
      fx("aura", a.position, FORGE);
    }
    fx("shockwave", p.position, FORGE, { scale: 1.2 });
    sfx("charge", p.position);
    return true;
  },
  // F · Fortify: allies near gain a 40-point shield.
  (p, c) => {
    for (const a of friendsNear(p, p.x, p.y, 6)) { shield(a, 40 * c.power); fx("shield", a.position, FORGE); }
    fx("shockwave", p.position, FORGE);
    sfx("armour", p.position);
    return true;
  },
  // X · Bastion: a wall of steel seven tiles long, for 15 s.
  (p, c) => {
    const at = target(p, 12);
    if (!wall(p, at, 7, 900, 15 * c.duration, "tall")) return false;
    fx("shockwave", at, FORGE, { scale: 1.5 });
    fx("burst", at, FORGE, { scale: 1.4 });
    sfx("armour", at);
    sfx("boom", at, 0.5);
    return true;
  },
]);
defineInnate("forge", {
  round: (p) => shield(p, 25),
  tick: (p) => {
    const k = kitOf(p);
    if (now() - memOf(p).combat >= 5 && k.shield < 25) shield(p, Math.min(2.5, 25 - k.shield));
  },
});

// ------------------------------------------------------------------ Lumen

defineLater("flare1", (arg) => {
  const [pid, eid, x, y, power] = arg as [number, number, number, number, number];
  const e = world.entity(eid);
  const at = e?.exists ? e.position : { x, y };
  later(0.15, "flare2", [pid, at.x, at.y, power]);
});
defineLater("flare2", (arg) => {
  const [pid, x, y, power] = arg as [number, number, number, number];
  const p = player(pid);
  if (!p) return;
  const at = { x, y };
  for (const a of friendsNear(p, x, y, 8)) if (sight(at, a.position)) { a.heal(25 * power); fx("motes", a.position, LUMEN); }
  fx("aura", at, LUMEN, { scale: 1.6 });
});
definePulse("mend", (_i, arg) => {
  const [id, power] = arg as [number, number];
  const who = player(id);
  if (!who || !who.alive) return;
  who.heal(10 * power);
  fx("motes", who.position, LUMEN, { scale: 0.8 });
});

defineKit("lumen", [
  // Q · Solar Flare: a flash; allies near where it bursts heal 25.
  (p, c) => {
    const id = p.throwProjectile("flash", "flash");
    if (id === null) return false;
    const at = target(p, 20);
    later(1.3, "flare1", [p.id, id, at.x, at.y, c.power]);
    sfx("sun", p.position, 0.5);
    return true;
  },
  // E · Mend: the ally under her aim (or herself) heals 60 over 3 s.
  (p, c) => {
    const aim = target(p, 20);
    const ally = friendsNear(p, aim.x, aim.y, 2.5).find((a) => !a.is(p) && a.hp < a.hpMax && sight(p.position, a.position));
    const who = ally ?? p;
    if (who.hp >= who.hpMax) return false;
    if (ally) fx("beam", p.position, LUMEN, { to: ally.position });
    sfx("sun", who.position, 0.6);
    pulse("mend", 6, 0.5, [who.id, c.power]);
    return true;
  },
  // F · Sunlance: the lance of sunlight, 5 s.
  (p, c) => {
    if (!lend(p, "sunlance", 5 * c.duration)) return false;
    fx("burst", p.position, LUMEN);
    sfx("sun", p.position);
    return true;
  },
  // X · Dawn: the ally who fell nearest her aim (within 30 m of her) back where they fell, at half health.
  (p) => {
    const aim = target(p, 30);
    const fallen = players.ofTeam(p.team).filter((a) => !a.alive && !a.isSummon && memOf(a).fell && dist(p.position, memOf(a).fell!) <= 30)
      .sort((a, b) => dist(memOf(a).fell!, aim) - dist(memOf(b).fell!, aim))[0];
    const at = fallen && memOf(fallen).fell;
    if (!fallen || !at || !fallen.respawn()) return false;
    fallen.teleport(at.x, at.y);
    fallen.hp = Math.ceil(fallen.hpMax / 2);
    const mf = memOf(fallen);
    mf.fell = undefined;
    saveMem(fallen, mf);
    fx("beam", { x: at.x, y: Math.max(0.5, at.y - 6) }, LUMEN, { to: at });
    fx("shockwave", at, LUMEN, { scale: 1.4 });
    fx("burst", at, LUMEN, { scale: 2 });
    fx("motes", at, LUMEN, { scale: 2 });
    sfx("raise", at);
    return true;
  },
]);
defineInnate("lumen", {
  tick: (p) => {
    for (const a of friendsNear(p, p.x, p.y, 5)) if (!a.is(p) && a.hp < a.hpMax) a.heal(0.75);
  },
});
