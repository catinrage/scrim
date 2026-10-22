/**
 * Shardfall's bots: the game's own combat AI fights; this gives it a hero's head. A bot picks a hero its team lacks the
 * role of, buys along its role's build, casts each ability on a plain rule (an enemy seen in reach, an ally hurt, the
 * shard down, a fallen friend), and makes for the shard once it has fallen.
 */
import { defineRule, dice, math, player, players, rules, tick, world, type Json, type Player, type Vec } from "scrim";
import { HEROES, shopItemById, type HeroDef } from "./catalogue";
import { cast } from "./kit";
import { buy } from "./items";
import { dist, enemies, friendsNear, mates, heroOf, kitOf, live, memOf, now, roster } from "./state";

/** When a bot casts each of a hero's abilities (Q, E, F, X). */
type When = "seen" | "close" | "hurt" | "scout" | "shard" | "fallen" | "never";
const WHEN: Readonly<Record<string, readonly [When, When, When, When]>> = {
  vex: ["close", "close", "seen", "close"],
  ignis: ["seen", "seen", "close", "seen"],
  volta: ["close", "close", "seen", "seen"],
  sable: ["scout", "scout", "seen", "scout"],
  rook: ["seen", "close", "seen", "close"],
  nyx: ["shard", "scout", "never", "seen"],
  mara: ["seen", "seen", "seen", "seen"],
  thorne: ["seen", "shard", "hurt", "seen"],
  forge: ["seen", "seen", "seen", "seen"],
  lumen: ["seen", "hurt", "seen", "fallen"],
};
/** What each role buys, in order. */
const BUILDS: Readonly<Record<HeroDef["role"], readonly string[]>> = {
  duelist: ["rapid-rounds", "vigor", "vampiric-rounds", "headhunter", "colossus"],
  initiator: ["quickened", "vigor", "hollow-point", "archmage", "colossus"],
  controller: ["quickened", "steady-hands", "lingering-spell", "archmage", "overflow"],
  sentinel: ["vigor", "arcane-focus", "bulwark", "colossus", "archmage"],
};

/** A hero for bot `p`: of a role its team has least of, not taken. */
export function botHero(p: Player): HeroDef | undefined {
  const team = roster().filter((q) => mates(p, q)).map((q) => kitOf(q).hero);
  const free = HEROES.filter((h) => !team.includes(h.id));
  const roles = (r: HeroDef["role"]) => team.filter((id) => HEROES.find((h) => h.id === id)?.role === r).length;
  const least = Math.min(...free.map((h) => roles(h.role)));
  return dice.pick(free.filter((h) => roles(h.role) === least));
}

/** Spend a bot's shards along its role's build. */
export function botShop(p: Player): void {
  const hero = heroOf(p);
  if (!hero) return;
  for (const id of BUILDS[hero.role]) {
    const k = kitOf(p), item = shopItemById(id);
    if (!item || k.items.includes(id)) continue;
    if (k.gold < item.price) break;
    buy(p, id);
  }
}

/** Seen enemies of `p`, nearest first. */
const seen = (p: Player): Player[] => players.alive().filter((q) => !q.isSummon && enemies(p, q) && p.sees(q)).sort((a, b) => dist(p.position, a.position) - dist(p.position, b.position));

/** Do bots cast their abilities (the operator may stop them: a test of the guns alone). */
export const casting = defineRule<boolean>("sf.bot_abilities", { value: true, help: "Bots cast their heroes' abilities." });

/** Each bot's casts, every half second in turn. */
export function botCasts(shard: Vec | null): void {
  if (!live() || rules.get("botsAi") !== true || !casting.value) return;
  for (const p of roster()) {
    if (!p.isBot || !p.alive || (tick() + p.id * 8) % 32 >= 16) continue;
    const hero = heroOf(p), when = hero && WHEN[hero.id], k = kitOf(p);
    if (!hero || !when) continue;
    const foes = seen(p), near = foes[0] ? dist(p.position, foes[0].position) : Infinity;
    for (let slot = 0; slot < 4; slot++) {
      if (slot < 3 ? k.charges[slot]! <= 0 : k.ult < k.cost) continue;
      const w = when[slot]!;
      const go = w === "seen" ? near <= 18 && dice.chance(slot === 3 ? (foes.length > 1 ? 0.5 : 0.15) : 0.3)
        : w === "close" ? near <= 9 && dice.chance(0.4)
        : w === "hurt" ? friendsNear(p, p.x, p.y, 10).some((a) => a.hp < a.hpMax * 0.6) && dice.chance(0.5)
        : w === "scout" ? !foes.length && now() - memOf(p).combat > 6 && dice.chance(slot === 3 ? 0.08 : 0.05)
        : w === "shard" ? shard !== null && dist(p.position, shard) < 12 && dice.chance(0.3)
        : w === "fallen" ? players.ofTeam(p.team).some((a) => !a.alive && !a.isSummon && memOf(a).fell && dist(p.position, memOf(a).fell!) < 25) && dice.chance(0.5)
        : false;
      if (go) { cast(p, slot); break; }
    }
  }
}

// ------------------------------------------------------------------ to the shard

interface Steer { route: Vec[] }
const SEARCHES = 3, NODES = 1400, WAYPOINTS = 10;

/** Route bots that see nobody to the fallen shard; inside its circle they hold. */
export function botRoutes(shard: Vec | null, radius: number): void {
  if (!shard || rules.get("botsAi") !== true) return;
  let searches = SEARCHES;
  const bots = roster().filter((p) => p.isBot && p.alive);
  const turn = Math.floor(tick() / 16);
  bots.forEach((p, i) => {
    const old = p.data.get("route") as unknown as Steer | undefined;
    if (dist(p.position, shard) <= radius - 0.8 || seen(p).length) { if (old) p.data.set("route", undefined); return; }
    let route = old?.route;
    while (route?.length && dist(route[0]!, p.position) <= 0.7) route = route.slice(1);
    if ((!route?.length || (i + turn) % bots.length < SEARCHES) && searches > 0) {
      searches--;
      route = world.findPath(p.position, shard, NODES)?.slice(0, WAYPOINTS);
    }
    p.data.set("route", route?.length ? ({ route } as unknown as Json) : undefined);
  });
}

/** A bot's step: its own AI, but toward the shard while it sees no enemy. */
export function botStep(e: { soldierId: number }): { moveX: number; moveY: number } | undefined | null {
  const p = player(e.soldierId);
  if (!p) return;
  if (!live()) return null;
  const s = p.data.get("route") as unknown as Steer | undefined, next = s?.route[0];
  if (!next) return;
  const d = Math.max(0.01, math.hypot(next.x - p.x, next.y - p.y));
  return { moveX: (next.x - p.x) / d, moveY: (next.y - p.y) / d };
}
