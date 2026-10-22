/**
 * Wildcard: a shuffle-bag of team elimination games on the Wildcard mode, a game of rounds built on Elimination. The
 * mode owns the rounds (no respawn inside one; everyone back for the next; the last team standing wins); this script
 * deals each round's game, holds the freeze for its countdown and ends rounds its own clock and overtime run out on.
 */
import { audio, centerPrint, command, defineRule, dice, effects, every, hook, items, match, math, on, player, players, rules, say, screen, store, tick, timer, world, type Player } from "scrim";
import { CARDS, type Card } from "./catalogue";
import { botDirector, botControl } from "./bots";

const map = world.map();
if (match.mode !== "wildcard" || CARDS.some(c => !map.regions.some(r => r.name === `Wildcard:${c.id}`))) throw new Error("Wildcard needs its mode and The Circuit (wildcard) map.");
const ready = defineRule("wc.ready_time", { value: 4, min: 2, max: 15, help: "Seconds to read the new game before the fight starts." });
const duration = defineRule("wc.time_scale", { value: 1, min: .25, max: 3, help: "Multiplier for Wildcard round durations." });
// Optional content is selected by its advertised mechanics, without depending on a package or its item ids.
const kits = new Map(CARDS.map(c => {
  const profile = c.prefers;
  const preferred = profile && items.list().find(id => {
    const fire = items.def(id)?.fire;
    if (!fire || typeof fire !== "object" || Array.isArray(fire)) return false;
    const action = fire as { readonly kind?: unknown; readonly damageType?: unknown; readonly chain?: unknown };
    return action.kind === profile.fire && action.damageType === profile.damageType && Boolean(action.chain) === profile.chain;
  });
  return [c.id, preferred ? [preferred] : c.kit] as const;
}));
/** Every game's kit, and a knife with it: everyone always carries one (given first, so the game's own weapon is raised). */
const kit = (c: Card) => { const k = kits.get(c.id) ?? c.kit; return k.includes("knife") ? k : ["knife", ...k]; };
export const roster = () => players.all().filter(p => !p.isSummon);
const phase = () => String(store.get("phase") ?? "prepare");
const round = () => match.round;
const card = (): Card => CARDS.find(c => c.id === store.get("card")) ?? CARDS[0]!;
const entered = (p: Player) => p.data.get("round") === round() && p.data.get("waiting") !== true;
const living = () => roster().filter(p => p.alive && entered(p));
const fighting = () => phase() === "live" || phase() === "overtime";
const wins = (team: number) => match.score(team);
const teamName = (team: number) => match.teams().find(t => t.index === team)?.name ?? "Team";

function select(): Card {
  let deck = (store.get("deck") as string[] | undefined) ?? [];
  const forced = CARDS.find(c => c.id === store.get("next"));
  if (forced) { store.set("next", undefined); store.set("deck", deck.filter(id => id !== forced.id)); return forced; }
  if (!deck.length) {
    deck = dice.shuffle(CARDS.map(c => c.id));
    if (deck[0] === store.get("card")) [deck[0], deck[1]] = [deck[1]!, deck[0]!];
  }
  const id = deck.shift()!;
  store.set("deck", deck);
  return CARDS.find(c => c.id === id)!;
}

function seat(p: Player): void {
  const c = card(), region = map.regions.find(r => r.name === `Wildcard:${c.id}:${p.team}`)!;
  const used = new Set(players.ofTeam(p.team).filter(q => !q.is(p) && entered(q)).map(q => q.data.get("pad")));
  const pad = Array.from({ length: 8 }, (_, i) => i).find(i => !used.has(i));
  if (pad === undefined) { p.data.set("waiting", true); p.freeze(); return; }
  p.data.set("round", round()); p.data.set("waiting", false); p.data.set("pad", pad);
  p.strip(); p.tune({ hpMax: c.hp, speed: c.speed, reload: c.reload ?? 1, draw: .65, dealt: 1, taken: 1, hide: null, stealth: null });
  p.hp = c.hp; p.armour = 0; p.protection = 0;
  for (const item of kit(c)) if (!p.give(item)) throw new Error(`Cannot equip ${item} for ${p.name}.`);
  p.teleport(region.x + (pad % 2 === 0 ? -.8 : .8), region.y + (Math.floor(pad / 2) - 1.5) * 3);
  p.aim = p.team === 0 ? 0 : Math.PI;
  p.freeze();
  effects.emit("ring", { x: p.x, y: p.y, scale: .7 });
}

function publish(): void {
  const c = card(), alive = living(), left = Math.max(0, Math.ceil((Number(store.get("deadline")) - tick()) / 64));
  const score = `${teamName(0)} ${wins(0)} : ${wins(1)} ${teamName(1)}`;
  const status = phase() === "prepare" ? `Starts in ${left}s` : phase() === "waiting" ? "Waiting for both teams" : phase() === "over" ? String(store.get("result")) : phase() === "overtime" ? "OVERTIME · Return to the center" : `${left}s · Last team standing`;
  for (const p of roster().filter(p => !p.isBot)) screen.panel(p, "round", {
    anchor: "top", title: c.name,
    text: [`WILDCARD · Round ${round()} · ${c.arena}`, `${score} · ${alive.filter(p => p.team === 0).length} vs ${alive.filter(p => p.team === 1).length} alive`,
      p.data.get("waiting") === true || !p.alive && phase() !== "over" ? "Spectating · You play next round" : status,
      ...(phase() === "prepare" || phase() === "waiting" ? [c.detail] : [])],
  });
}

/** A round's freeze began (the mode reset the world and brought everyone back): deal its game and seat everyone. */
function begin(): void {
  const c = select();
  store.set("card", c.id); store.set("phase", "prepare");
  store.set("deadline", tick() + Math.round(ready.value * 64)); store.set("countdown", -1);
  match.setTimeOfDay(c.hour, .4);
  for (const p of roster()) { p.data.set("round", 0); p.data.set("steer", undefined); }
  for (const p of roster().filter(p => p.alive)) seat(p);
  say(`Round ${round()}: ${c.name} at ${c.arena}. ${c.detail}`);
  publish();
}

/** The countdown is over: the mode's round goes live (the freeze is held for it until now). */
function start(): void {
  store.set("phase", "live"); store.set("deadline", tick() + Math.round(card().seconds * duration.value * 64));
  match.startRound();
  for (const p of living()) { p.unfreeze(); p.protection = 0; audio.play("toggle", { x: p.x, y: p.y, to: p.id, volume: .45 }); }
  centerPrint(`${card().name} · FIGHT`); publish();
}

/** End the live round (the mode counts it): `winner` takes it, -1 draws it. A round in its freeze goes live first. */
function finish(winner: number, why: string): void {
  if (match.phase === "freeze") { store.set("phase", "live"); match.startRound(); }
  match.endRound(winner, why);
}

/** The mode ended the round (a team eliminated, both at once, or this script's word): show the result. */
function over(winner: number): void {
  if (phase() === "over") return;
  store.set("phase", "over");
  const result = winner < 0 ? "Round drawn" : `${teamName(winner)} win`;
  store.set("result", result); say(`${result} · ${wins(0)}:${wins(1)}`);
  for (const p of roster()) p.unfreeze();
  publish();
}

for (const [key, value] of Object.entries({ infiniteAmmo: true, noReloads: false, friendlyFire: false, building: false, armour: false,
  fogOfWar: false, spectate: 0, freeCamera: true, botsScavenge: false, vehicles: false, tools: false, regen: false })) rules.set(key, value);
// The freeze lasts until the countdown says go (`start`); the dead stay down until the next round by the mode's own rule.
hook("beforeRoundPhase", p => p.from === "freeze" && phase() !== "live" ? null : undefined);
hook("beforeSpawnFinalize", () => ({ kit: kit(card()), protection: 0 }));
hook("beforeFire", p => !fighting() || !player(p.soldierId) || !entered(player(p.soldierId)!) ? null : undefined);
hook("beforeDamage", e => {
  const p = player(e.targetId);
  if (!fighting() || p && !entered(p)) return null;
  if (card().oneShot && e.source === "deagle") return { damage: 1000 };
});
hook("beforePickup", () => null);
hook("beforeDrop", () => null);
hook("beforeSeatChange", () => null);
hook("beforeBotAction", e => botControl(e, fighting()));
command("wc.next", (who, [id]) => {
  if (who) return "This command is for the server operator (rcon).";
  if (!CARDS.some(c => c.id === id)) return `Games: ${CARDS.map(c => c.id).join(", ")}`;
  store.set("next", id); return `Next game: ${CARDS.find(c => c.id === id)!.name}`;
}, "Queue the next Wildcard game by id (operator only).");
command("wc.skip", who => { if (who) return "This command is for the server operator (rcon)."; if (phase() !== "over") finish(-1, "skipped"); }, "Draw this round and deal the next game (operator only).");
command("!wildcard", who => who?.tell(`Wildcard · 8v8 elimination. Fresh kit every round, no respawns. ${card().detail}`), "Read this round's rules.");
on("spawn", e => {
  const p = player(e.soldierId); if (!p || p.isSummon || entered(p)) return;
  if (fighting()) { p.data.set("waiting", true); p.freeze(); p.centerPrint("Wildcard · You play next round"); }
  else if (phase() !== "over") { seat(p); publish(); }
});
on("round", e => { if (e.what === "freeze") begin(); else if (e.what === "won") over(e.team); });

timer("director", () => {
  if (phase() === "over") return;
  const alive = living();
  if (!fighting()) {
    const teams = new Set(alive.map(p => p.team));
    if (teams.size < 2) { store.set("phase", "waiting"); publish(); return; }
    if (phase() === "waiting") { store.set("phase", "prepare"); store.set("deadline", tick() + Math.round(ready.value * 64)); }
    const left = Math.max(0, Math.ceil((Number(store.get("deadline")) - tick()) / 64));
    if (!left) { start(); return; }
    if (left <= 3 && store.get("countdown") !== left) {
      store.set("countdown", left);
      for (const p of roster().filter(p => !p.isBot)) audio.play("scope", { x: p.x, y: p.y, to: p.id, volume: .3 });
    }
  } else {
    const arena = map.regions.find(r => r.name === `Wildcard:${card().id}`)!;
    const safeRadius = phase() === "overtime" ? Math.max(2.5, 19 - (tick() - Number(store.get("overtime"))) / 64 * .65) : undefined;
    botDirector(card(), alive, arena.x, arena.y, safeRadius);
    if (tick() >= Number(store.get("deadline"))) {
      if (phase() === "live") {
        store.set("phase", "overtime"); store.set("overtime", tick());
        centerPrint("OVERTIME · Get to the center!");
      }
      const age = (tick() - Number(store.get("overtime"))) / 64;
      const radius = Math.max(2.5, 19 - age * .65);
      if (tick() % 64 < 16) for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12, x = arena.x + math.cos(a) * radius, y = arena.y + math.sin(a) * radius;
        if (world.isWalkable(x, y)) effects.emit("ring", { x, y, scale: .35 });
      }
      for (const p of alive) if ((p.x - arena.x) * (p.x - arena.x) + (p.y - arena.y) * (p.y - arena.y) > radius * radius) p.damage(5, -1, "shock");
      if (age >= 30) {
        const count = [0, 1].map(t => alive.filter(p => p.team === t).length);
        finish(count[0] === count[1] ? -1 : count[0]! > count[1]! ? 0 : 1, "overtime"); return;
      }
    }
  }
  publish();
});
// (Elimination is the mode's: it judges a round once the tick is whole, so simultaneous explosions draw.)
every(.25, "director");
match.cleanArena();
begin();
