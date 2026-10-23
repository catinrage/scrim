/**
 * The games that play by more than their kit: each card's own rules, under its id. The table (game.ts) asks a game
 * at the moments of a round — its kit as it seats a player, the deal, the fight's start, four times a second while
 * it lasts, and the blows and deaths of it — and the bot director asks it where a bot should be (bots.ts `Intent`).
 * Whatever a game keeps lives in `store` and `player.data` (the keys below), so a match replays exactly.
 */
import { audio, centerPrint, dice, effects, items, match, math, player, players, say, store, tick, type Player, type ScrimEvents, type Vec } from "scrim";
import type { Card } from "./catalogue";
import type { Intent } from "./bots";
import { hotPotato } from "./potato";

/** What a game may ask of the table it is played on (game.ts). */
export interface Table {
  readonly card: Card;
  /** The arena's centre. */
  readonly arena: Vec;
  /** The round's players still standing (seated this round). */
  living(): Player[];
  /** Was `p` seated for this round (not waiting for the next)? */
  entered(p: Player): boolean;
  /** End the round: `winner` takes it (-1 draws). */
  finish(winner: number, why: string): void;
  teamName(team: number): string;
  /** Where `p` was seated this round (its own pad). */
  padOf(p: Player): Vec;
}

/** A Wildcard game's own rules (every part optional: a game with none plays by its card's kit alone). */
export interface Game {
  /** The kit a player is seated with now (default: the card's). */
  kit?(): readonly string[];
  /** A player was seated (fresh kit, on its pad). */
  seated?(t: Table, p: Player): void;
  /** Everyone is seated, before the countdown. */
  deal?(t: Table): void;
  /** The fight begins. */
  start?(t: Table): void;
  /** Four times a second while the fight lasts. */
  tick?(t: Table): void;
  hit?(t: Table, e: ScrimEvents["hit"]): void;
  death?(t: Table, e: ScrimEvents["death"]): void;
  shot?(t: Table, e: ScrimEvents["shot"]): void;
  /** A blow about to land (the `beforeDamage` hook's answer: null cancels it). */
  damage?(t: Table, e: { readonly targetId: number; readonly attackerId: number; readonly source: string; readonly damageType: string }): null | undefined;
  /** Where bot `p` should be (default: after the nearest enemy, fighting whoever it sees). */
  intent?(t: Table, p: Player, enemies: readonly Player[]): Intent | undefined;
  /** A line under the card while the fight lasts. */
  note?(t: Table): string;
}

/** The `store` and `player.data` keys the games keep, cleared at every deal. */
export const GAME_KEYS = ["hill", "kingpins", "spin", "spinAt", "jail", "bombs"] as const;
export const PLAYER_KEYS = ["rung", "seen", "radius"] as const;

const nameOf = (id: string) => String(items.def(id)?.name ?? id);
/** Everything `p` carries traded for its knife and `item` (raised). */
function arm(p: Player, item: string): void { p.strip(); p.give("knife"); p.give(item); }
/** The killer of a death in play, alive and on the other side of it; null for anything else. */
function killerOf(t: Table, e: ScrimEvents["death"]): { killer: Player; victim: Player } | null {
  const victim = player(e.victimId), killer = player(e.killerId);
  if (!victim || !killer || !killer.alive || !t.entered(killer) || !t.entered(victim)) return null;
  return match.enemies(killer.team, victim.team) ? { killer, victim } : null;
}
const near = (p: Player, at: Vec) => (p.x - at.x) * (p.x - at.x) + (p.y - at.y) * (p.y - at.y);

const LADDER = ["glock-18", "mp9", "nova", "ak47", "ssg08", "negev"];
const armsRace: Game = {
  death(t, e) {
    const k = killerOf(t, e); if (!k) return;
    const rung = Math.min(LADDER.length - 1, Number(k.killer.data.get("rung") ?? 0) + 1);
    if (rung === Number(k.killer.data.get("rung") ?? 0)) return;
    k.killer.data.set("rung", rung); arm(k.killer, LADDER[rung]!);
    k.killer.centerPrint(`Arms Race · ${nameOf(LADDER[rung]!)}`);
    audio.play("pickup", { x: k.killer.x, y: k.killer.y, to: k.killer.id, volume: .6 });
  },
};

const HILL = 3.5, HOLD = 12;
const hill = () => (store.get("hill") as number[] | undefined) ?? [0, 0];
const kingOfTheHill: Game = {
  tick(t) {
    const on = t.living().filter(p => near(p, t.arena) <= HILL * HILL), teams = new Set(on.map(p => p.team));
    const held = hill();
    if (teams.size === 1) {
      // A second a second for each of them on it (up to four): crowding the hill takes it sooner.
      const team = on[0]!.team; held[team] = (held[team] ?? 0) + .25 * Math.min(4, on.length); store.set("hill", held);
      if (held[team]! >= HOLD) { t.finish(team, "hill"); return; }
    }
    // The ring's edge, brighter while someone holds it alone.
    if (tick() % 32 < 16) for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      effects.emit("ring", { x: t.arena.x + math.cos(a) * HILL, y: t.arena.y + math.sin(a) * HILL, scale: teams.size === 1 ? .4 : .25 });
    }
  },
  // A spot on the hill of its own (spread round the centre): it fights whoever it sees on the way, and keeps walking
  // up; once there, the ordinary AI fights for it.
  intent: (t, p) => {
    const a = (p.id * 2.39996) % (Math.PI * 2);
    return { goal: { x: t.arena.x + math.cos(a) * 1.6, y: t.arena.y + math.sin(a) * 1.6 }, push: near(p, t.arena) > (HILL - 1) * (HILL - 1) };
  },
  note: t => `Hill · ${[0, 1].map(team => `${t.teamName(team)} ${Math.floor(Math.min(1, hill()[team]! / HOLD) * 100)}%`).join(" · ")}`,
};

const KINGPIN_HP = 350;
const kingpins = () => ((store.get("kingpins") as number[] | undefined) ?? []).map(id => player(id)).filter((p): p is Player => p !== null);
const kingpin: Game = {
  deal(t) {
    const chosen: number[] = [];
    for (const team of [0, 1]) {
      const p = dice.pick(t.living().filter(q => q.team === team)); if (!p) continue;
      chosen.push(p.id);
      arm(p, "negev"); p.tune({ hpMax: KINGPIN_HP, speed: t.card.speed * .85 }); p.hp = KINGPIN_HP;
      p.data.set("radius", p.radius); p.resize(p.radius * 1.3);
      p.centerPrint("Kingpin · You are the Kingpin. Stay alive.");
    }
    store.set("kingpins", chosen);
    say(`Kingpins: ${kingpins().map(p => `${p.name} (${t.teamName(p.team)})`).join(" · ")}`);
  },
  tick() { if (tick() % 64 < 16) for (const p of kingpins()) if (p.alive) effects.emit("ring", { x: p.x, y: p.y, scale: .55 }); },
  death(t, e) {
    const fallen = kingpins().find(p => p.id === e.victimId); if (!fallen) return;
    centerPrint(`Kingpin down · ${fallen.name}`);
    t.finish(fallen.team === 0 ? 1 : 0, "kingpin");
  },
  // The Kingpin holds back by its own pad; everyone else hunts the other Kingpin.
  intent: (t, p) => {
    const kings = kingpins().filter(k => k.alive);
    if (kings.some(k => k.is(p))) return { goal: t.padOf(p) };
    const prey = kings.find(k => match.enemies(k.team, p.team));
    return prey ? { goal: prey.position } : undefined;
  },
  note: t => kingpins().map(p => `${t.teamName(p.team)}: ${p.name}${p.alive ? "" : " ✕"}`).join(" · "),
};

const bloodlust: Game = {
  hit(t, e) {
    const a = player(e.attackerId);
    if (a && a.alive && a.id !== e.targetId && t.entered(a) && e.damage > 0) a.heal(e.damage);
  },
  // Four points a second, never below one: a fight is the only way to stay in it.
  tick(t) { for (const p of t.living()) if (p.hp > 1) p.hp = Math.max(1, p.hp - 1); },
};

const CLOAK = 5, REVEAL = 96;
const phantoms: Game = {
  start(t) { for (const p of t.living()) p.tune({ hide: CLOAK, stealth: .75 }); },
  shot(t, e) {
    const p = player(e.soldierId); if (!p || !t.entered(p)) return;
    p.tune({ hide: null, stealth: null }); p.data.set("seen", tick() + REVEAL);
  },
  tick(t) {
    for (const p of t.living()) {
      const seen = p.data.get("seen");
      if (typeof seen === "number" && tick() >= seen) { p.tune({ hide: CLOAK, stealth: .75 }); p.data.set("seen", undefined); }
    }
  },
};

const WHEEL = ["deagle", "awp", "nova", "p90", "negev", "rpg7", "flamethrower", "chainsaw", "ak47", "sawedoff", "laser-rifle", "machete", "ssg08", "m249"];
const SPIN = 8 * 64;
function spin(): string {
  const now = store.get("spin") as string | undefined, next = dice.pick(WHEEL.filter(id => id !== now))!;
  store.set("spin", next); return next;
}
const roulette: Game = {
  kit: () => [(store.get("spin") as string | undefined) ?? spin()],
  start() { store.set("spinAt", tick() + SPIN); },
  tick(t) {
    if (tick() < Number(store.get("spinAt"))) return;
    const id = spin(); store.set("spinAt", tick() + SPIN);
    for (const p of t.living()) arm(p, id);
    centerPrint(`Roulette · ${nameOf(id)}`);
    audio.play("toggle", { x: t.arena.x, y: t.arena.y, volume: .8 });
  },
  note: () => `${nameOf(String(store.get("spin") ?? ""))} · next spin in ${Math.max(0, Math.ceil((Number(store.get("spinAt")) - tick()) / 64))} s`,
};

const jailed = () => (store.get("jail") as number[] | undefined) ?? [];
const jailbreak: Game = {
  death(t, e) {
    const victim = player(e.victimId); if (!victim || !t.entered(victim)) return;
    const jail = [...jailed(), victim.id];
    const k = killerOf(t, e);
    // The killer's longest-held teammate breaks out, back on its own pad.
    const side = k?.killer.team;
    const free = k && jail.map(id => player(id)).find(q => q && !q.alive && q.team === side);
    if (free && free.respawn()) {
      jail.splice(jail.indexOf(free.id), 1);
      const pad = t.padOf(free); free.teleport(pad.x, pad.y); free.aim = free.team === 0 ? 0 : Math.PI; free.protection = 1;
      effects.emit("ring", { x: pad.x, y: pad.y, scale: .7 });
      free.centerPrint(`Jailbreak · ${k!.killer.name} broke you out`);
    }
    store.set("jail", jail);
  },
  note: t => `Jail · ${[0, 1].map(team => `${t.teamName(team)} ${jailed().filter(id => player(id)?.team === team).length}`).join(" · ")}`,
};

const oneInTheChamber: Game = {
  seated(_t, p) { p.ammo("deagle", 1, 0); },
  death(t, e) {
    const k = killerOf(t, e); if (!k) return;
    const gun = k.killer.items().find(i => i.item === "deagle");
    k.killer.ammo("deagle", (gun?.mag ?? 0) + 1, 0);
    k.killer.centerPrint("One in the Chamber · +1 round");
  },
};

const turncoat: Game = {
  death(t, e) {
    if (match.phase !== "live") return;
    const k = killerOf(t, e); if (!k) return;
    const { killer, victim } = k;
    if (victim.data.get("home") === undefined) victim.data.set("home", victim.team);
    // It gets up where it fell, on the side that dropped it.
    if (!victim.setTeam(killer.team) || !victim.respawn()) return;
    victim.teleport(e.x, e.y); victim.protection = 1;
    effects.emit("ring", { x: e.x, y: e.y, scale: .8 });
    victim.centerPrint(`Turncoat · You fight for ${t.teamName(killer.team)} now`);
  },
};

/** Each game with rules of its own, by its card's id. */
export const GAMES: Readonly<Record<string, Game>> = {
  "arms-race": armsRace, "king-of-the-hill": kingOfTheHill, kingpin, bloodlust, phantoms, roulette, jailbreak,
  "one-chamber": oneInTheChamber, "hot-potato": hotPotato, turncoat,
};

/** Every player back on its own side (Turncoat's turned players), before a new deal seats them. */
export function sendHome(): void {
  for (const p of players.all()) {
    const home = p.data.get("home");
    if (typeof home === "number" && p.team !== home) p.setTeam(home);
    p.data.set("home", undefined);
  }
}
