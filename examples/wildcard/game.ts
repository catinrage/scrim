/**
 * Wildcard: a shuffle-bag of team elimination games on the Wildcard mode, a game of rounds built on Elimination. The
 * mode owns the rounds (no respawn inside one; everyone back for the next; the last team standing wins); this script
 * deals each round's game, holds the freeze for its countdown and ends rounds its own clock and overtime run out on.
 */
import { audio, centerPrint, command, defineRule, dice, effects, every, hook, items, match, math, on, player, players, rules, say, show, store, tick, timer, world, type Player } from "scrim";
import { CARDS, type Card } from "./catalogue";
import { botDirector, botControl } from "./bots";
import { GAME_KEYS, GAMES, PLAYER_KEYS, sendHome, type Game, type Table } from "./games";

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
/** Every game's kit (a game of its own rules may choose it: Roulette's wheel), and a knife with it: everyone always
 * carries one (given first, so the game's own weapon is raised). */
const kit = (c: Card) => {
  const k = (c === card() ? game().kit?.() : undefined) ?? kits.get(c.id) ?? c.kit;
  return k.includes("knife") ? k : ["knife", ...k];
};
export const roster = () => players.all().filter(p => !p.isSummon);
const phase = () => String(store.get("phase") ?? "prepare");
const round = () => match.round;
const card = (): Card => CARDS.find(c => c.id === store.get("card")) ?? CARDS[0]!;
/** The rules of the game in play beyond its kit (games.ts; none for most). */
const game = (): Game => GAMES[card().id] ?? {};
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

/** The map's regions by name, looked up once (a game asks for its arena many times a second). */
const regions = new Map(map.regions.map(r => [r.name, r] as const));
const arenaOf = (c: Card) => regions.get(`Wildcard:${c.id}`)!;
/** Where pad `pad` of `team`'s bay is in the game in play. */
function padAt(team: number, pad: number) {
  const region = regions.get(`Wildcard:${card().id}:${team}`)!;
  return { x: region.x + (pad % 2 === 0 ? -.8 : .8), y: region.y + (Math.floor(pad / 2) - 1.5) * 3 };
}

function seat(p: Player): void {
  const c = card();
  const used = new Set(players.ofTeam(p.team).filter(q => !q.is(p) && entered(q)).map(q => q.data.get("pad")));
  const pad = Array.from({ length: 8 }, (_, i) => i).find(i => !used.has(i));
  if (pad === undefined) { p.data.set("waiting", true); p.freeze(); return; }
  p.data.set("round", round()); p.data.set("waiting", false); p.data.set("pad", pad);
  const radius = p.data.get("radius");
  if (typeof radius === "number") { p.resize(radius); p.data.set("radius", undefined); }
  p.strip(); p.tune({ hpMax: c.hp, speed: c.speed, reload: c.reload ?? 1, draw: .65, dealt: 1, taken: 1, hide: null, stealth: null });
  p.hp = c.hp; p.armour = 0; p.protection = 0;
  for (const item of kit(c)) if (!p.give(item)) throw new Error(`Cannot equip ${item} for ${p.name}.`);
  const at = padAt(p.team, pad); p.teleport(at.x, at.y);
  p.aim = p.team === 0 ? 0 : Math.PI;
  p.freeze();
  effects.emit("ring", { x: p.x, y: p.y, scale: .7 });
  game().seated?.(table, p);
}

/** What the game in play may ask of the round (games.ts `Table`). */
const table: Table = {
  get card() { return card(); },
  get arena() { const r = arenaOf(card()); return { x: r.x, y: r.y }; },
  living: () => living(),
  entered: p => entered(p),
  finish: (winner, why) => finish(winner, why),
  teamName: team => teamName(team),
  padOf: p => padAt(p.team, Number(p.data.get("pad") ?? 0)),
};

/** The match rules every game plays by, and a game's own over them (card `rules`). */
const BASE_RULES = { infiniteAmmo: true, noReloads: false, friendlyFire: false, building: false, armour: false,
  fogOfWar: false, spectate: 0, freeCamera: true, botsScavenge: false, vehicles: false, tools: false, regen: false };
function applyRules(c: Card): void {
  for (const [key, value] of Object.entries({ ...BASE_RULES, ...c.rules })) if (rules.get(key) !== value) rules.set(key, value);
}

/**
 * What every client's HUD shows of the game in play (client/looks/mode-hud-wildcard.ts reads it): the card dealt — its
 * place in the deck, name, arena and rule — the script's phase and when its clock runs out (match seconds), and the
 * last result. A player's own `waiting` (joined mid-fight: plays next round) is its own to know.
 */
show("deal", "public");
show("waiting", "owner");
function publish(): void {
  const c = card(), at = phase() === "overtime" ? Number(store.get("overtime")) + 30 * 64 : Number(store.get("deadline"));
  const note = fighting() ? game().note?.(table) ?? "" : "";
  store.set("deal", { index: CARDS.indexOf(c), name: c.name, arena: c.arena, rule: c.detail, phase: phase(), ends: at / 64, result: String(store.get("result") ?? ""), note });
}

/** A round's freeze began (the mode reset the world and brought everyone back): deal its game and seat everyone. */
function begin(): void {
  // The last game's keeping goes, and everyone a game turned goes back to its own side, before the next is dealt.
  for (const key of GAME_KEYS) store.set(key, undefined);
  sendHome();
  for (const p of roster()) for (const key of PLAYER_KEYS) if (key !== "radius") p.data.set(key, undefined);
  const c = select();
  store.set("card", c.id); store.set("phase", "prepare"); applyRules(c);
  store.set("deadline", tick() + Math.round(ready.value * 64)); store.set("countdown", -1);
  match.setTimeOfDay(c.hour, .4);
  for (const p of roster()) { p.data.set("round", 0); p.data.set("steer", undefined); }
  for (const p of roster().filter(p => p.alive)) seat(p);
  say(`Round ${round()}: ${c.name} at ${c.arena}. ${c.detail}`);
  game().deal?.(table);
  publish();
}

/** The countdown is over: the mode's round goes live (the freeze is held for it until now). */
function start(): void {
  store.set("phase", "live"); store.set("deadline", tick() + Math.round(card().seconds * duration.value * 64));
  match.startRound();
  for (const p of living()) { p.unfreeze(); p.protection = 0; audio.play("toggle", { x: p.x, y: p.y, to: p.id, volume: .45 }); }
  centerPrint(`${card().name} · FIGHT`);
  game().start?.(table); publish();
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

for (const [key, value] of Object.entries(BASE_RULES)) rules.set(key, value);
// The freeze lasts until the countdown says go (`start`); the dead stay down until the next round by the mode's own rule.
hook("beforeRoundPhase", p => p.from === "freeze" && phase() !== "live" ? null : undefined);
hook("beforeSpawnFinalize", () => ({ kit: kit(card()), protection: 0 }));
hook("beforeFire", p => !fighting() || !player(p.soldierId) || !entered(player(p.soldierId)!) ? null : undefined);
hook("beforeDamage", e => {
  const p = player(e.targetId);
  if (!fighting() || p && !entered(p)) return null;
  if (game().damage?.(table, e) === null) return null;
  if (card().oneShot && kit(card()).includes(e.source) && e.source !== "knife") return { damage: 1000 };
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
// A game's own rules hear the fight's blows, deaths and shots (games.ts).
on("hit", e => { if (fighting()) game().hit?.(table, e); });
on("death", e => { if (fighting()) game().death?.(table, e); });
on("shot", e => { if (fighting()) game().shot?.(table, e); });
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
    const arena = arenaOf(card());
    const safeRadius = phase() === "overtime" ? Math.max(2.5, 19 - (tick() - Number(store.get("overtime"))) / 64 * .65) : undefined;
    game().tick?.(table);
    if (match.phase !== "live") { publish(); return; }
    const plan = game().intent;
    botDirector(card(), living(), arena.x, arena.y, safeRadius, plan && ((p, enemies) => plan(table, p, enemies)));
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
