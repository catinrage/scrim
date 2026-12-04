/**
 * The duelists: Vex (blinks, a veil, a swap, a blade that drinks), Ignis (fire he walks through, a flare, a meteor)
 * and Volta (a surge, a stun, water that shock punishes, a storm in a staff). Each cast is telegraphed: a flash, a
 * trail, a ring on the ground before anything lands.
 */
import { math, player, world, type Player } from "scrim";
import { buff, defineInnate, defineKit, defineLater, definePulse, later, lend, pulse, refund } from "./kit";
import { dist, foesNear, fx, inCone, memOf, now, reach, saveMem, sfx, sight, target } from "./state";

const VEX = "#c04dff", IGNIS = "#ff6a1f", VOLTA = "#3cc8ff";

/** A bolt flown straight from `p`'s hand along its aim at `speed` m/s (no arc): projectile `def`, item `item`. */
export function shoot(p: Player, def: string, item: string, speed: number): boolean {
  const c = math.cos(p.aim), s = math.sin(p.aim);
  return world.spawnProjectile(def, p.x + c * (p.radius + 0.2), p.y + s * (p.radius + 0.2), { owner: p.id, item, z: 1.2, vx: c * speed, vy: s * speed }) !== null;
}

// ------------------------------------------------------------------ Vex

/** Vex's veil ends (a shot, a blow, a cast, its time). */
export function unveil(p: Player): void {
  const m = memOf(p);
  if (m.veil <= 0) return;
  m.veil = 0;
  saveMem(p, m);
  p.hide(null);
  fx("blink", p.position, "#4a1880", { scale: 0.8 });
}

defineLater("unveil", (id) => {
  const p = player(Number(id));
  if (p && memOf(p).veil > 0 && now() >= memOf(p).veil - 0.05) unveil(p);
});
definePulse("vex_embers", (_i, id) => {
  const p = player(Number(id));
  if (p) fx("embers", p.position, "#ff2a5a", { scale: 0.7 });
});
definePulse("starfall", (i, arg) => {
  const [x, y] = arg as [number, number];
  fx("telegraph", { x, y }, IGNIS, { scale: 3 + i * 0.75 });
});

defineKit("vex", [
  // Q · Rift Step: blink 7 m, both ends flash.
  (p) => {
    const from = p.position, to = reach(p, 7);
    if (dist(from, to) < 1) return false;
    unveil(p);
    p.teleport(to.x, to.y);
    fx("blink", from, VEX);
    fx("trail", from, VEX, { to });
    fx("blink", to, VEX, { scale: 1.2 });
    sfx("warp", from, 0.8);
    sfx("warp", to, 0.6);
    return true;
  },
  // E · Shadow Veil: near-invisible while it lasts.
  (p, c) => {
    const m = memOf(p), hold = 3 * c.duration;
    m.veil = now() + hold;
    saveMem(p, m);
    p.hide(1.5, 0.9);
    fx("blink", p.position, "#5a1a9a", { scale: 1.4 });
    fx("aura", p.position, VEX);
    sfx("veil", p.position, 0.7);
    later(hold, "unveil", p.id);
    return true;
  },
  // F · Changeling Bolt: a slow bolt that swaps places with the first body it strikes.
  (p) => {
    unveil(p);
    if (!shoot(p, "changeling-bolt", "changeling-bolt", 18)) return false;
    fx("burst", p.position, VEX, { scale: 0.6 });
    sfx("warp", p.position, 0.5);
    return true;
  },
  // X · Bloodthirst: the blade, and a quarter faster.
  (p, c) => {
    unveil(p);
    const hold = 10 * c.duration;
    if (!lend(p, "bloodthirst-blade", hold)) return false;
    buff(p, "bloodthirst", hold, { speed: 1.25 });
    fx("burst", p.position, "#ff2a5a", { scale: 1.6 });
    fx("aura", p.position, "#ff2a5a", { scale: 1.4 });
    sfx("leech", p.position);
    pulse("vex_embers", Math.floor(hold), 1, p.id);
    return true;
  },
]);
defineInnate("vex", { kill: (p) => refund(p, 0), hit: (p) => unveil(p) });

// ------------------------------------------------------------------ Ignis

defineKit("ignis", [
  // Q · Firebrand: a bottle of fire.
  (p) => {
    if (p.throwProjectile("molotov", "molotov") === null) return false;
    fx("embers", p.position, IGNIS, { scale: 0.6 });
    sfx("ignite", p.position, 0.6);
    return true;
  },
  // E · Flare Burst: a flash thrown short.
  (p) => {
    if (p.throwProjectile("flash", "flash", Math.min(12, p.aimDist)) === null) return false;
    fx("sparks", p.position, IGNIS);
    sfx("flare", p.position, 0.6);
    return true;
  },
  // F · Blaze Dash: 6 m, a pool of fire where he stood.
  (p) => {
    const from = p.position, to = reach(p, 6);
    if (dist(from, to) < 1.5) return false;
    world.spawnProjectile("molotov", from.x, from.y, { owner: p.id, item: "molotov", z: 0.25, vz: -3 });
    p.teleport(to.x, to.y);
    fx("trail", from, IGNIS, { to });
    fx("embers", from, IGNIS, { scale: 1.2 });
    fx("burst", to, IGNIS, { scale: 0.8 });
    sfx("ignite", from);
    return true;
  },
  // X · Starfall: a meteor from the sky on a point he sees, 2 s after its ring shows.
  (p) => {
    const at = target(p, 30);
    if (!sight(p.position, at) || dist(p.position, at) < 3) return false;
    const map = world.map(), c = math.cos(p.aim), s = math.sin(p.aim);
    const sx = Math.max(1, Math.min(map.width - 1, at.x - c * 10)), sy = Math.max(1, Math.min(map.height - 1, at.y - s * 10));
    const fall = 2, z = 30;
    if (world.spawnProjectile("starfall-meteor", sx, sy, { owner: p.id, item: "starfall-scroll", z, vx: (at.x - sx) / fall, vy: (at.y - sy) / fall, vz: -z / fall }) === null) return false;
    sfx("meteor", at);
    fx("burst", p.position, IGNIS, { scale: 1.2 });
    pulse("starfall", 8, 0.25, [at.x, at.y]);
    return true;
  },
]);
defineInnate("ignis", {
  immune: ["burning"],
  taken: (p, type) => {
    if (type !== "fire") return 1;
    const m = memOf(p);
    m.fire = now() + 0.35;
    saveMem(p, m);
    return 0;
  },
  tick: (p) => {
    if (now() >= memOf(p).fire || p.hp >= p.hpMax) return;
    p.heal(2.5);
    fx("embers", p.position, IGNIS, { scale: 0.5 });
  },
});

// ------------------------------------------------------------------ Volta

defineKit("volta", [
  // Q · Surge: a 6 m dash; enemies passed are dazed.
  (p, c) => {
    const from = p.position, to = reach(p, 6);
    if (dist(from, to) < 1.5) return false;
    const len = dist(from, to);
    for (const q of foesNear(p, (from.x + to.x) / 2, (from.y + to.y) / 2, len / 2 + 1.5)) {
      const t = Math.max(0, Math.min(1, ((q.x - from.x) * (to.x - from.x) + (q.y - from.y) * (to.y - from.y)) / (len * len)));
      if (math.hypot(q.x - (from.x + (to.x - from.x) * t), q.y - (from.y + (to.y - from.y) * t)) > 1.5) continue;
      q.status("dazed", 1, 1.2 * c.duration, p.id);
      fx("sparks", q.position, VOLTA);
    }
    p.teleport(to.x, to.y);
    fx("trail", from, VOLTA, { to });
    fx("burst", to, VOLTA, { scale: 0.7 });
    sfx("taser", from, 0.6);
    return true;
  },
  // E · Arc Probe: a 12 m line; the first enemy on it is stunned a second.
  (p, c) => {
    const hit = foesNear(p, p.x, p.y, 12).find((q) => inCone(p, q, 12, 0.14) && sight(p.position, q.position));
    const end = hit?.position ?? reach(p, 12);
    fx("beam", p.position, VOLTA, { to: end });
    sfx("taser", p.position);
    if (hit) {
      hit.status("stunned", 1, 1, p.id);
      hit.damage(15 * c.power, p.id, "shock");
      fx("burst", end, VOLTA, { scale: 0.7 });
    }
    return true;
  },
  // F · Tide Orb: water that soaks.
  (p) => {
    if (p.throwProjectile("tide-orb", "tide-orb") === null) return false;
    sfx("water", p.position, 0.5);
    return true;
  },
  // X · Stormcaller: the staff, 8 s.
  (p, c) => {
    if (!lend(p, "stormcaller-staff", 8 * c.duration)) return false;
    fx("burst", p.position, VOLTA, { scale: 1.6 });
    fx("shockwave", p.position, VOLTA, { scale: 1.2 });
    sfx("thunder", p.position);
    return true;
  },
]);
defineInnate("volta", {
  hit: (p, q, _damage, source) => {
    if (!source.startsWith("mod-")) return;
    const m = memOf(p), n = (m.hits[q.id] ?? 0) + 1;
    m.hits[q.id] = n;
    saveMem(p, m);
    if (n % 4 !== 0 || !q.alive) return;
    q.damage(15, p.id, "shock");
    q.status("dazed", 1, 0.8, p.id);
    fx("beam", p.position, VOLTA, { to: q.position });
    fx("sparks", q.position, VOLTA);
  },
});
