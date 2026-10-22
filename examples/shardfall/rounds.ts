/**
 * Shardfall's rounds on the mode's (Elimination: a wiped team loses the round): the hero pick before the first, a
 * prepare before each (the shop open, everyone held in their sanctum), then the live round — the shard telegraphed,
 * falling at 20 s, charged by standing in its circle alone. Charged, or the other team down: the round is won. Out of
 * time: the team with more charge, then more alive, takes it. And the economy round it: shards (◆) for a win, a loss
 * (more for a losing streak), a kill, an assist, the shard.
 */
import { centerPrint, match, math, say, store, tick, world, type Json, type MapRegion, type Player } from "scrim";
import { ECONOMY, HEROES, SHARD_RADIUS, SHARDFALL_TIMES as T } from "./catalogue";
import { addUlt, innateOf, itemSum, rearm, retune, unlend } from "./kit";
import { roundShield } from "./items";
import { botHero, botShop } from "./bots";
import { dawnBreaks, forgetClouds } from "./heroes-controllers";
import { forgetSnares } from "./heroes-sentinels";
import { fx, kitOf, memOf, now, phase, roster, sfx, touch, type Phase } from "./state";

/** Team colours of the shard's light (the sandbox's sides: Raiders, Task Force). */
const TEAM_COLOR = ["#ff7556", "#7eaaff"], GOLD = "#ffd36a";

export interface Shard {
  /** "wait" (not yet), "warn" (its ring on the ground: falling), "down" (charging), "taken". */
  s: "wait" | "warn" | "down" | "taken";
  /** When it falls (match seconds). */
  at: number;
  /** Each team's charge (0..1); who charges it now (-1 nobody, 2 both: contested). */
  c: [number, number];
  who: number;
  x: number;
  y: number;
}
let zone: MapRegion | null = null;
export const setZone = (r: MapRegion): void => void (zone = r);
const shard = (): Shard => store.get("shard") as unknown as Shard;
export const shardDown = (): Shard | null => (shard()?.s === "down" ? shard() : null);
const setPhase = (p: Phase, seconds: number): void => { store.set("phase", p); store.set("ends", now() + seconds); };
const ends = (): number => Number(store.get("ends") ?? 0);
const teamName = (team: number): string => match.teams().find((t) => t.index === team)?.name ?? "Team";

// ------------------------------------------------------------------ the economy

function pay(p: Player, amount: number, why: string): void {
  const k = kitOf(p);
  k.gold = Math.min(9000, k.gold + amount);
  touch(p);
  if (!p.isBot && amount > 0) p.tell(`+${amount} ◆ · ${why}`);
}
/** Each team's run of lost rounds. */
const streaks = (): number[] => (store.get("streaks") as number[] | undefined) ?? [0, 0];

/** The round's pay, for the round `winner` took (-1: drawn). */
function payRound(winner: number): void {
  const s = streaks();
  for (const t of [0, 1]) s[t] = winner === t ? 0 : Math.min(ECONOMY.lossStreakMost, s[t]! + 1);
  store.set("streaks", s);
  for (const p of roster()) {
    if (winner === p.team) pay(p, ECONOMY.win, "round won");
    else pay(p, ECONOMY.loss + ECONOMY.lossStreak * Math.max(0, s[p.team]! - 1), "round lost");
  }
}
export function onKill(killer: Player | null, victim: Player, assister: Player | null): void {
  if (killer && !killer.is(victim) && killer.team !== victim.team) pay(killer, ECONOMY.kill, `${victim.name} killed`);
  if (assister && assister.team !== victim.team) pay(assister, ECONOMY.assist, "assist");
}

// ------------------------------------------------------------------ the rounds

/** A round's freeze began (the mode brought everyone back): pick heroes (the first) or prepare. */
export function begin(): void {
  const first = !store.get("started");
  store.set("started", true);
  dawnBreaks();
  forgetClouds();
  forgetSnares();
  const last = store.get("last") as number | undefined;
  if (first) for (const p of roster()) { kitOf(p).gold = ECONOMY.start; touch(p); }
  else if (last !== undefined) payRound(last);
  store.set("last", undefined);
  store.set("result", "");
  store.set("shard", { s: "wait", at: 0, c: [0, 0], who: -1, x: zone!.x, y: zone!.y } as unknown as Json);
  for (const p of roster()) ready(p, !first);
  setPhase(first ? "select" : "prepare", first ? T.select : T.prepare);
  if (!first) for (const p of roster()) if (p.isBot) botShop(p);
}

/** `p` at a round's start: whole, its abilities back, its shields, held in its sanctum until the round is live. */
export function ready(p: Player, ult: boolean): void {
  const m = memOf(p);
  m.buffs = {};
  m.fell = undefined;
  m.hits = {};
  unlend(p);
  rearm(p);
  roundShield(p);
  innateOf(p)?.round?.(p);
  if (ult) addUlt(p, 1 + itemSum(kitOf(p), "ultimate"));
  retune(p);
  if (p.alive) { p.hp = p.hpMax; p.freeze(); }
}

/** The prepare is over: the round is live. */
function start(): void {
  setPhase("live", T.round);
  const s = shard();
  s.at = now() + T.shardAt;
  store.set("shard", s as unknown as Json);
  if (match.phase === "freeze") match.startRound();
  for (const p of roster()) p.unfreeze();
  centerPrint(`Round ${match.round} · the shard falls in ${T.shardAt} s`);
}

/** The mode ended the round (a team down, or the script's word): the result, and the pay next round. */
export function over(winner: number, why = ""): void {
  if (phase() === "over") return;
  store.set("phase", "over");
  store.set("last", winner);
  const result = winner < 0 ? "Round drawn" : `${teamName(winner)} take the round${why ? ` · ${why}` : ""}`;
  store.set("result", result);
  say(`${result} · ${match.score(0)}:${match.score(1)}`);
  for (const p of roster()) p.unfreeze();
}
function finish(winner: number, why: string): void {
  if (match.phase === "freeze") match.startRound();
  match.endRound(winner, why);
}

/** Heroes for those who have none when the pick ends. */
function pickFor(p: Player, pick: (p: Player, id: string) => string | void): void {
  if (kitOf(p).hero) return;
  const hero = botHero(p) ?? HEROES[0]!;
  pick(p, hero.id);
}

/** The phase's clock, every quarter second: the pick and the prepare count down; the live round runs the shard. */
export function step(pick: (p: Player, id: string) => string | void): void {
  const ph = phase();
  if (ph === "select" || ph === "prepare") {
    if (ph === "select") for (const p of roster()) if (p.isBot && !kitOf(p).hero && (now() > ends() - 2 || ((tick() + p.id * 37) % 160 < 16))) pickFor(p, pick);
    if (now() < ends()) return;
    for (const p of roster()) pickFor(p, pick);
    if (ph === "select") for (const p of roster()) if (p.isBot) botShop(p);
    start();
    return;
  }
  if (ph !== "live") return;
  runShard();
  if (phase() === "live" && now() >= ends()) {
    const s = shard(), alive = [0, 1].map((t) => roster().filter((p) => p.alive && p.team === t).length);
    const winner = s.c[0] !== s.c[1] ? (s.c[0] > s.c[1] ? 0 : 1) : alive[0] !== alive[1] ? (alive[0]! > alive[1]! ? 0 : 1) : -1;
    finish(winner, s.c[0] !== s.c[1] ? "more of the shard charged" : "time");
  }
}

function runShard(): void {
  const s = shard(), at = { x: s.x, y: s.y };
  if (s.s === "wait" && now() >= s.at - T.shardWarning) {
    s.s = "warn";
    sfx("meteor", at);
    centerPrint("The shard is falling");
  }
  if (s.s === "warn") {
    fx("telegraph", at, GOLD, { scale: SHARD_RADIUS + (s.at - now()) * 1.5 });
    if (now() >= s.at) {
      s.s = "down";
      world.blast(at.x, at.y, SHARD_RADIUS, 40);
      fx("nova", at, GOLD, { scale: 2.4 });
      fx("burst", at, GOLD, { scale: 3 });
      sfx("boom", at);
      centerPrint("The shard has fallen · charge it");
    }
  }
  if (s.s === "down") {
    const inside = [0, 1].map((t) => roster().filter((p) => p.alive && p.team === t && math.hypot(p.x - at.x, p.y - at.y) <= SHARD_RADIUS).length);
    s.who = inside[0]! > 0 && inside[1]! > 0 ? 2 : inside[0]! > 0 ? 0 : inside[1]! > 0 ? 1 : -1;
    if (s.who === 0 || s.who === 1) {
      const n = inside[s.who]!;
      s.c[s.who] = Math.min(1, s.c[s.who]! + (0.25 / T.charge) * (1 + 0.25 * (n - 1)));
    }
    const color = s.who === 0 || s.who === 1 ? TEAM_COLOR[s.who]! : GOLD;
    if (tick() % 32 < 16) fx("sigil", at, color, { scale: SHARD_RADIUS });
    fx("motes", at, color, { scale: 1.6 });
    if (s.who === 2) fx("sparks", at, GOLD, { scale: 1.5 });
    if (s.who === 0 || s.who === 1) {
      if (s.c[s.who]! >= 1) {
        const team = s.who;
        s.s = "taken";
        store.set("shard", s as unknown as Json);
        for (const p of roster().filter((p) => p.team === team)) { pay(p, ECONOMY.shard, "the shard"); addUlt(p, 1); }
        fx("nova", at, color, { scale: 3 });
        fx("burst", at, color, { scale: 3 });
        sfx("bell", at);
        finish(team, "the shard charged");
        return;
      }
    }
  }
  store.set("shard", s as unknown as Json);
}

/** What every client's HUD reads (client/looks/mode-hud-shardfall.ts): the phase, its clock, the shard, the result. */
export function publish(): void {
  const s = shard();
  store.set("sf", { phase: phase(), ends: ends(), round: match.round, result: String(store.get("result") ?? ""),
    shard: s ? { s: s.s, at: s.at, c0: s.c[0], c1: s.c[1], who: s.who, x: s.x, y: s.y } : null } as unknown as Json);
}
