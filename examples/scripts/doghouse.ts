/**
 * Doghouse: a knife and sidearm, a private item cell, then a teleport into a team arena.
 * Survivors keep their weapons and remaining ammo for the next round.
 * The mode is Elimination, the base game of rounds: it keeps the dead down until the next round, judges a team wiped
 * out, and resets the world for each round. This script holds a planted bomb's round open, runs the fight's clock and
 * ends rounds the bomb or the clock decides.
 * Run from the repository: bun run server --config=examples/doghouse/server.json
 * The map is bundled with the game; all game-specific behaviour is this server-side script.
 */
import { centerPrint, defineRule, dice, hook, items, match, on, player, players, rules, say, store, tick, world, type CarriedItem, type Json, type Player } from "scrim";

const map = world.map();
const entries = [0, 1].map((team) => map.regions.find((r) => r.name === `Doghouse entry ${team}`));
if (match.mode !== "elimination" || entries.some((r) => !r) || map.spawns.length !== 2) throw new Error("Doghouse needs Elimination on a map with two cell groups and Doghouse entry regions.");

const readyTime = defineRule("dh.ready_time", { value: 12, min: 3, max: 60, help: "Seconds in a weapon cell before automatic deployment." });
const roundTime = defineRule("dh.round_time", { value: 120, min: 15, max: 600, help: "Seconds of fighting before a drawn round." });
const sidearm = (team: number): string => team === 0 ? "glock-18" : "usp-s";

function lootDraw(count: number): string[] {
  const eligible = items.list().filter((id) => {
    const def = items.def(id);
    const fire = def?.fire;
    return id !== "knife" && def?.droppable && !def.lies && def.category !== "bomb"
      && !(Array.isArray(def.notIn) && def.notIn.includes(match.mode))
      && !(fire && typeof fire === "object" && "kind" in fire && fire.kind === "build");
  });
  const gear = eligible.filter((id) => items.def(id)?.category !== "primary");
  const rifles = eligible.filter((id) => items.def(id)?.category === "primary");
  const deck = dice.shuffle([...dice.shuffle(gear), ...dice.shuffle(rifles)].slice(0, count));
  return Array.from({ length: count }, (_, i) => deck[i % deck.length]!);
}

interface Cell {
  x: number;
  y: number;
  weapon: string;
  pickup: number;
}

const cells = (): Cell[] => (store.get("cells") as unknown as Cell[] | undefined) ?? [];
const phase = (): string => (store.get("phase") as string | undefined) ?? "arming";
const stage = (p: Player): string => (p.data.get("stage") as string | undefined) ?? "waiting";
const round = (): number => match.round;
const roster = (): Player[] => players.all().filter((p) => !p.isSummon);
const active = (): Player[] => roster().filter((p) => p.data.get("round") === round() && stage(p) !== "waiting");

rules.set("infiniteAmmo", false);
rules.set("noReloads", false);
rules.set("friendlyFire", false);
rules.set("building", false);
rules.set("armour", false);
rules.set("fogOfWar", false);
rules.set("spectate", 0);
rules.set("freeCamera", true);
rules.set("botsScavenge", true);

/** Use a free cell, preferring this side's bank. A lopsided team can use the other bank too. */
function lodge(p: Player, waiting = false): void {
  const all = cells();
  const used = new Set(players.alive().filter((q) => !q.is(p) && q.data.get("round") === round() && (stage(q) === "cell" || stage(q) === "waiting")).map((q) => q.data.get("cell")));
  const first = map.spawns[0]!.length;
  const available = all.map((_, i) => i).filter((i) => !used.has(i));
  const own = available.filter((i) => (i < first ? 0 : 1) === p.team);
  // One Raider is guaranteed the marked bomb cell, including when the server starts with an empty roster.
  const bomb = all.findIndex((c) => c.weapon === "c4");
  const index = p.team === 0 && available.includes(bomb) ? bomb : dice.pick(own.length > 0 ? own : available);
  if (index === undefined) throw new Error("Doghouse has no free weapon cell.");
  const cell = all[index]!;
  // Discard the base mode's starter kit on first entry only, before any Doghouse weapons have been earned.
  if (p.data.get("lodged") === undefined) p.strip();
  if (!p.has("knife")) p.give("knife");
  if (!p.items().some((i) => items.def(i.item)?.category === "secondary")) p.give(sidearm(p.team));
  p.armour = 0;
  p.protection = 0;
  p.teleport(cell.x, cell.y);
  p.aim = 0;
  p.data.set("cell", index);
  p.data.set("round", round());
  p.data.set("stage", waiting ? "waiting" : "cell");
  p.data.set("lodged", tick());
  const name = items.def(cell.weapon)?.name ?? cell.weapon;
  p.centerPrint(waiting ? "Doghouse · You play next round" : `Cell ${index + 1} · ${name} · E to take/swap, yellow pad to enter`);
}

/** Each round respawns everyone with a fresh kit; restore the survivor's actual guns and ammo, once, from replayed data. */
function restoreGear(p: Player): void {
  const carry = p.data.get("carry") as unknown as CarriedItem[] | undefined;
  p.data.set("keptGear", carry !== undefined && carry.length > 0);
  if (!carry) return;
  // Replace the native starter kit, rather than mixing it into the survivor's inventory.
  p.strip();
  for (const item of carry) {
    if (items.def(item.item)?.category === "bomb") continue;
    const have = p.items().find((i) => i.item === item.item)?.count ?? 0;
    for (let n = have; n < item.count; n++) p.give(item.item);
    p.ammo(item.item, item.mag, item.reserve);
  }
  p.data.set("carry", undefined);
}

/** Entry pads stay clear of props; spread arrivals over their map-authored region. */
function deploy(p: Player): void {
  const entry = entries[p.team]!;
  const pads = dice.shuffle(Array.from({ length: 32 }, (_, i) => ({ x: entry.x + ((i % 4) - 1.5) * entry.w / 4, y: entry.y + (Math.floor(i / 4) - 3.5) * entry.h / 8 })));
  const at = pads.find((at) => players.near(at.x, at.y, 1, { alive: true }).every((q) => q.is(p))) ?? pads[0]!;
  p.teleport(at.x, at.y);
  p.protection = 0.75;
  p.data.set("stage", "arena");
  p.centerPrint(phase() === "live" ? "Last team standing wins" : "Weapons ready · Waiting for the other cells");
}

/** New cell guns and clean assignments; native cleanup removes arena debris, survivors recover their loadouts. */
function begin(): void {
  for (const c of cells()) world.entity(c.pickup)?.remove();
  store.set("phase", "arming");
  store.set("freezeAt", tick());
  store.set("readyAt", tick() + Math.round(readyTime.value * 64));
  store.set("bombResult", undefined);
  const hour = dice.int(0, 95) / 4;
  match.setTimeOfDay(match.hour !== undefined && Math.abs(hour - match.hour) < 2 ? (hour + 6) % 24 : hour);
  const deck = lootDraw(map.spawns.flat().length - 1);
  const draws = map.spawns.flat().map((s, i) => {
    const weapon = i === 0 ? "c4" : deck[i - 1]!;
    return { x: s.x, y: s.y, weapon, pickup: world.spawnItem(weapon, s.x + 1, s.y) };
  });
  store.set("cells", draws as unknown as Json);
  // Old assignments must all leave before the first player chooses a cell in this round.
  for (const p of roster()) p.data.set("round", 0);
  for (const p of roster().filter((p) => p.alive)) { restoreGear(p); lodge(p); }
  say(`Doghouse · Round ${round()}: choose your cell's item, then enter with what you carry.`);
}

/** A fresh bot accepts only the item that is actually still in its assigned cell. */
function takeDraw(p: Player, c: Cell): void {
  const drop = world.entity(c.pickup);
  if (!drop?.exists) return;
  drop.remove();
  if (!p.has(c.weapon)) p.give(c.weapon);
}

/** End the live round (the mode counts it): `winner` takes it, -1 draws it. */
function finish(winner: number, why: string): void {
  match.endRound(winner, why);
}

/** The mode ended the round (a team wiped out, the bomb, the clock): the break begins. */
function over(winner: number): void {
  store.set("phase", "over");
  const name = match.teams().find((t) => t.index === winner)?.name;
  const text = winner < 0 ? "Doghouse · Draw" : `Doghouse · ${name} win`;
  say(`${text} · ${match.score(0)}:${match.score(1)}`);
}

hook("beforeSpawnFinalize", (event) => {
  const p = player(event.soldierId);
  if (p?.isSummon) return;
  // Capture before native kits replace inventory, including swaps on the final intermission tick.
  if (p && phase() === "over") p.data.set("carry", p.alive ? p.items() as unknown as Json : undefined);
  return { kit: ["knife", sidearm(p?.team ?? 0)], protection: 0 };
});
// The fight's clock is this script's (`dh.round_time`). A planted bomb keeps the round open after the last Raider falls,
// and its result decides the round even when the blast kills both teams.
hook("beforeRoundPhase", (p) => {
  if (p.from !== "live" || p.to !== "over" || (p.reason !== "eliminated" && p.reason !== "time")) return;
  const result = store.get("bombResult");
  if (typeof result === "number") return { winner: result, reason: result === 0 ? "exploded" : "defused" };
  if (p.reason === "time" || world.entities("bomb").some((e) => e.state === "planted")) return null;
});
hook("beforeJoin", () => (roster().length >= map.spawns.flat().length ? null : undefined));
hook("beforeFire", (p) => (phase() !== "live" || (!player(p.soldierId)?.isSummon && stage(player(p.soldierId)!) !== "arena") ? null : undefined));
hook("beforeDamage", (p) => {
  const target = player(p.targetId);
  return phase() !== "live" || (target && !target.isSummon && stage(target) !== "arena") ? null : undefined;
});
hook("beforePickup", (p) => {
  const who = player(p.soldierId);
  if (!who || stage(who) === "waiting") return null;
  if (stage(who) === "cell" && cells()[who.data.get("cell") as number]?.pickup !== p.entityId) return null;
});
// Capture the objective's result before the blast can kill both teams; its native outcome still runs.
hook("beforeObjectiveComplete", (event) => {
  if (phase() !== "live") return null;
  if (event.objective === "explode") store.set("bombResult", 0);
  if (event.objective === "defuse") store.set("bombResult", 1);
});

on("pickup", (e) => {
  const p = player(e.soldierId);
  if (!p?.alive || stage(p) !== "cell") return;
  const c = cells()[p.data.get("cell") as number];
  if (c?.pickup === e.dropId) {
    p.centerPrint("Item ready · Walk onto the yellow pad to enter");
  }
});
on("bomb", (e) => {
  if (e.what === "planted") centerPrint("Bomb planted · Defenders: hold E to defuse");
  if (e.what === "taken" && typeof e.by === "number") player(e.by)?.centerPrint("Bomb ready · Plant at site A with Fire held");
});
on("spawn", (e) => {
  const p = player(e.soldierId);
  if (p && !p.isSummon && phase() !== "over" && p.data.get("round") !== round()) lodge(p, phase() === "live");
});
on("round", (e) => {
  if (e.what === "freeze") begin();
  else if (e.what === "won") over(e.team);
});

hook("afterStep", () => {
  if (phase() === "over") return;
  // Half a second of the mode's freeze, whatever the match was set to: then the cells open.
  if (match.phase === "freeze" && tick() - ((store.get("freezeAt") as number | undefined) ?? 0) >= 32) match.startRound();
  for (const p of roster().filter((p) => p.alive)) {
    if (stage(p) !== "cell") continue;
    const c = cells()[p.data.get("cell") as number];
    if (!c) continue;
    // Melee draws fill the existing knife slot: a fresh bot must accept the swap explicitly.
    if (p.isBot && tick() >= (p.data.get("lodged") as number) + 64) {
      if (p.data.get("keptGear") !== true) takeDraw(p, c);
      deploy(p);
      continue;
    }
    // A full weapon slot never auto-swaps. Walking onto the pad keeps that loadout; E from nearby swaps as usual.
    const dx = p.x - (c.x + 2);
    const dy = p.y - c.y;
    if (dx * dx + dy * dy <= 0.25) {
      deploy(p);
      continue;
    }
    if (tick() >= (store.get("readyAt") as number)) {
      deploy(p);
    }
  }
  const entrants = active();
  if (phase() === "arming") {
    const teams = new Set(entrants.filter((p) => p.alive).map((p) => p.team));
    if (teams.size < 2 || entrants.some((p) => p.alive && stage(p) !== "arena")) return;
    store.set("phase", "live");
    store.set("liveAt", tick());
    centerPrint("Doghouse · Fight! Last team standing wins");
    return;
  }
  const result = store.get("bombResult");
  if (typeof result === "number") { finish(result, result === 0 ? "exploded" : "defused"); return; }
  const planted = world.entities("bomb").some((e) => e.state === "planted");
  // A team is down when none of its entrants stands: one waiting in its cell for the next round keeps no team in play.
  const alive = new Set(entrants.filter((p) => p.alive).map((p) => p.team));
  if (alive.size < 2 && !(planted && !alive.has(0))) finish(alive.size === 1 ? [...alive][0]! : -1, "eliminated");
  else if (!planted && tick() - (store.get("liveAt") as number) >= Math.round(roundTime.value * 64)) finish(-1, "time");
});

begin();
