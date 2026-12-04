/**
 * The initiators: Sable (a wisp that hunts, a pulse that hears through walls, a flash, a moon that shows everyone) and
 * Rook (a concussion charge, a gale, a pearl that drags, a wail). They find enemies and break their hold; what they
 * do is loud, and it has a tell.
 */
import { math, player, players, type Player } from "scrim";
import { defineInnate, defineKit, defineLater, definePulse, later, pulse } from "./kit";
import { enemies, foesNear, fx, inCone, kitOf, saveKit, sfx, sight, target } from "./state";

const SABLE = "#ffb02e", ROOK = "#ff3355";

/** Show `q` to `by`'s team for `seconds`. */
export const reveal = (q: Player, by: Player, seconds: number): void => void q.status("spotted", 1, seconds, by.id);

/** Rook's Battering: what his abilities strike loses 25 of its shield. */
function batter(q: Player): void {
  const k = kitOf(q);
  if (k.shield <= 0) return;
  k.shield = Math.max(0, k.shield - 25);
  saveKit(q, k);
  fx("shield", q.position, ROOK, { scale: 0.8 });
}

definePulse("sable_ring", (i, id) => {
  const p = player(Number(id));
  if (p) fx("ring", p.position, SABLE, { scale: 3 + i * 3 });
});
definePulse("rook_ring", (_i, arg) => {
  const [x, y] = arg as [number, number];
  fx("telegraph", { x, y }, ROOK, { scale: 4 });
});
defineLater("rook_blast", (arg) => {
  const [id, x, y, power, duration] = arg as [number, number, number, number, number];
  const p = player(id);
  if (!p) return;
  const at = { x, y };
  for (const q of foesNear(p, x, y, 4)) {
    if (!sight(at, q.position)) continue;
    q.status("dazed", 1, 1.5 * duration, p.id);
    q.status("deafened", 1, 3, p.id);
    q.damage(12 * power, p.id, "explosive");
    batter(q);
  }
  fx("burst", at, ROOK, { scale: 1.4 });
  fx("shockwave", at, ROOK);
  sfx("boom", at);
});

/** Throw enemies of `p` in its aim's cone (`range` m, `half` rad) back from it at `speed` m/s; `then` each. */
function cone(p: Player, range: number, half: number, speed: number, then: (q: Player) => void): void {
  for (const q of foesNear(p, p.x, p.y, range)) {
    if (!inCone(p, q, range, half) || !sight(p.position, q.position)) continue;
    const a = math.atan2(q.y - p.y, q.x - p.x);
    q.applyImpulse(math.cos(a) * speed, math.sin(a) * speed);
    then(q);
  }
  // The cone drawn: a fan of trails out from the hand.
  for (const d of [-half, -half / 2, 0, half / 2, half]) {
    const a = p.aim + d;
    fx("trail", p.position, "#dcefff", { to: { x: p.x + math.cos(a) * range * 0.8, y: p.y + math.sin(a) * range * 0.8 } });
  }
}

// ------------------------------------------------------------------ Sable

defineKit("sable", [
  // Q · Wisp: an orb that seeks the nearest enemy it sees and marks it.
  (p) => {
    if (p.throwProjectile("wisp-orb", "will-o-wisp") === null) return false;
    fx("motes", p.position, SABLE, { scale: 0.8 });
    sfx("call", p.position, 0.4);
    return true;
  },
  // E · Echo Pulse: enemies within 15 m shown through walls; they learn where she is.
  (p, c) => {
    const found = foesNear(p, p.x, p.y, 15);
    for (const q of found) {
      reveal(q, p, 2 * c.duration);
      fx("sigil", q.position, SABLE, { team: p.team });
    }
    if (found[0]) reveal(p, found[0], 1.5);
    fx("shockwave", p.position, SABLE, { scale: 2.6 });
    pulse("sable_ring", 3, 0.15, p.id);
    sfx("bell", p.position);
    return true;
  },
  // F · Flashbang.
  (p) => {
    if (p.throwProjectile("flash", "flash") === null) return false;
    sfx("flare", p.position, 0.4);
    return true;
  },
  // X · Hunter's Moon: every enemy shown to her team.
  (p, c) => {
    const hold = 6 * c.duration;
    for (const q of players.alive().filter((q) => !q.isSummon && enemies(p, q))) {
      reveal(q, p, hold);
      fx("sigil", q.position, SABLE, { team: p.team, scale: 1.4 });
    }
    fx("burst", p.position, SABLE, { scale: 2 });
    fx("aura", p.position, SABLE, { scale: 2 });
    sfx("call", p.position);
    return true;
  },
]);
defineInnate("sable", { hit: (p, q) => reveal(q, p, 2) });

// ------------------------------------------------------------------ Rook

defineKit("rook", [
  // Q · Concussion Charge: thrown 12 m, a second later it dazes and deafens in 4 m.
  (p, c) => {
    const at = target(p, 12);
    fx("trail", p.position, ROOK, { to: at });
    pulse("rook_ring", 4, 0.25, [at.x, at.y]);
    sfx("charge", p.position, 0.6);
    later(1, "rook_blast", [p.id, at.x, at.y, c.power, c.duration]);
    return true;
  },
  // E · Gale: a shove down a cone.
  (p) => {
    cone(p, 8, 0.5, 16, (q) => { q.status("dazed", 1, 0.5, p.id); batter(q); });
    fx("burst", p.position, "#e8f4ff", { scale: 0.7 });
    sfx("gust", p.position);
    return true;
  },
  // F · Void Pearl: opens and drags everything near it to its heart.
  (p) => {
    if (p.throwProjectile("void-pearl", "void-pearl") === null) return false;
    sfx("warp", p.position, 0.5);
    return true;
  },
  // X · Banshee Wail: a wide cone that dazes, deafens, hurts and throws back.
  (p, c) => {
    cone(p, 12, 0.8, 22, (q) => {
      q.status("dazed", 1, 2 * c.duration, p.id);
      q.status("deafened", 1, 4, p.id);
      q.damage(20 * c.power, p.id, "shock");
      batter(q);
    });
    fx("shockwave", p.position, ROOK, { scale: 2.2 });
    fx("burst", p.position, ROOK, { scale: 1.6 });
    sfx("scream", p.position);
    return true;
  },
]);
