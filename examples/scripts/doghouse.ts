/**
 * Doghouse: a knife, a private item cell, then a teleport into a team elimination arena.
 * Survivors keep their weapons and remaining ammo for the next round.
 * Run from the repository: bun run server --config=examples/doghouse/server.json
 * The map is bundled with the game; all game-specific behaviour is this server-side script.
 */
import { centerPrint, defineRule, dice, hook, items, match, on, player, players, rules, say, store, tick, world, type CarriedItem, type Json, type Player } from "scrim";

const map = world.map();
const entries = [0, 1].map((team) => map.regions.find((r) => r.name === `Doghouse entry ${team}`));
if (match.mode !== "tdm" || entries.some((r) => !r) || map.spawns.length !== 2) throw new Error("Doghouse needs Team Deathmatch on a map with two cell groups and Doghouse entry regions.");

const readyTime = defineRule("dh.ready_time", { value: 12, min: 3, max: 60, help: "Seconds in a weapon cell before automatic deployment." });
const roundTime = defineRule("dh.round_time", { value: 120, min: 15, max: 600, help: "Seconds of fighting before a drawn round." });
const GUNS = ["glock-18", "usp-s", "p250", "deagle", "mp9", "mp7", "p90", "nova", "xm1014", "galil", "ak47", "m4a1s", "ssg08", "awp", "m249"];

function combatItem(id: string): boolean {
  const category = items.def(id)?.category;
  return id !== "knife" && ["primary", "secondary", "heavy", "melee"].includes(String(category));
}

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
  fallback: string;
  pickup: number;
}

const cells = (): Cell[] => (store.get("cells") as unknown as Cell[] | undefined) ?? [];
const phase = (): string => (store.get("phase") as string | undefined) ?? "arming";
const stage = (p: Player): string => (p.data.get("stage") as string | undefined) ?? "waiting";
const round = (): number => (store.get("round") as number | undefined) ?? 0;
const roster = (): Player[] => players.all().filter((p) => !p.isSummon);
const active = (): Player[] => roster().filter((p) => p.data.get("round") === round() && stage(p) !== "waiting");
const armed = (p: Player): boolean => p.items().some((i) => combatItem(i.item) && i.count > 0);

rules.set("infiniteAmmo", false);
rules.set("noReloads", false);
rules.set("friendlyFire", false);
rules.set("building", false);
rules.set("armour", false);
rules.set("fogOfWar", false);
rules.set("spectate", 0);
rules.set("freeCamera", true);
rules.set("playAfterEnd", true);
rules.set("botsScavenge", true);

/** Use a free cell, preferring this side's bank. A lopsided team can use the other bank too. */
function lodge(p: Player, waiting = false): void {
  const all = cells();
  const used = new Set(players.alive().filter((q) => !q.is(p) && q.data.get("round") === round() && (stage(q) === "cell" || stage(q) === "waiting")).map((q) => q.data.get("cell")));
  const first = map.spawns[0]!.length;
  const available = all.map((_, i) => i).filter((i) => !used.has(i));
  const own = available.filter((i) => (i < first ? 0 : 1) === p.team);
  const index = dice.pick(own.length > 0 ? own : available);
  if (index === undefined) throw new Error("Doghouse has no free weapon cell.");
  const cell = all[index]!;
  // Discard the base mode's starter kit on first entry only, before any Doghouse weapons have been earned.
  if (p.data.get("lodged") === undefined) p.strip();
  if (!p.items().some((i) => items.def(i.item)?.category === "melee")) p.give("knife");
  p.armour = 0;
  p.protection = 0;
  p.teleport(cell.x, cell.y);
  p.aim = 0;
  p.data.set("cell", index);
  p.data.set("round", round());
  p.data.set("stage", waiting ? "waiting" : "cell");
  p.data.set("lodged", tick());
  const name = items.def(cell.weapon)?.name ?? cell.weapon;
  p.centerPrint(waiting ? "Doghouse · You play next round" : armed(p) ? `Cell ${index + 1} · ${name} · E to swap, yellow pad to enter` : `Cell ${index + 1} · ${name} · Take it, then walk to the yellow pad`);
}

/** TDM rebuilds spawn kits between matches; restore the survivor's actual guns and ammo, once, from replayed data. */
function restoreGear(p: Player): void {
  const carry = (p.data.get("carry") as unknown as CarriedItem[] | undefined) ?? [];
  for (const item of carry) {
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
  rules.set("joinInProgress", true);
  for (const c of cells()) world.entity(c.pickup)?.remove();
  store.set("round", round() + 1);
  store.set("phase", "arming");
  store.set("readyAt", tick() + Math.round(readyTime.value * 64));
  const deck = lootDraw(map.spawns.flat().length);
  const draws = map.spawns.flat().map((s, i) => {
    const weapon = deck[i]!;
    return { x: s.x, y: s.y, weapon, fallback: dice.pick(GUNS)!, pickup: world.spawnItem(weapon, s.x + 1, s.y) };
  });
  store.set("cells", draws as unknown as Json);
  // Old assignments must all leave before the first player chooses a cell in this round.
  for (const p of roster()) p.data.set("round", 0);
  for (const p of roster().filter((p) => p.alive)) { restoreGear(p); lodge(p); }
  say(`Doghouse · Round ${round()}: 96 cells of weapons and equipment. Gear-only draws include a combat weapon.`);
}

/** Accept a gear draw too; a fresh player always leaves with something to fight with. */
function takeDraw(p: Player, c: Cell): void {
  world.entity(c.pickup)?.remove();
  if (!p.has(c.weapon)) p.give(c.weapon);
  if (!armed(p)) p.give(c.fallback);
}

function finish(winner: number): void {
  store.set("phase", "over");
  if (winner >= 0) {
    const key = `wins:${winner}`;
    store.set(key, ((store.get(key) as number | undefined) ?? 0) + 1);
  }
  const name = match.teams().find((t) => t.index === winner)?.name;
  const text = winner < 0 ? "Doghouse · Draw" : `Doghouse · ${name} win`;
  say(`${text} · ${store.get("wins:0") ?? 0}:${store.get("wins:1") ?? 0}`);
  match.end(winner);
}

hook("beforeSpawnFinalize", (event) => {
  const p = player(event.soldierId);
  if (p?.isSummon) return;
  // Capture before native kits replace inventory, including swaps on the final intermission tick.
  if (p && phase() === "over") p.data.set("carry", p.alive ? p.items() as unknown as Json : undefined);
  return { kit: ["knife"], protection: 0 };
});
hook("beforeRespawnDelay", () => ({ delay: -1 }));
// Native TDM clocks and kill limits cannot cut an elimination round short.
hook("beforeMatchEnd", (p) => (p.reason === "script" ? undefined : null));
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

on("pickup", (e) => {
  const p = player(e.soldierId);
  if (!p?.alive || stage(p) !== "cell") return;
  const c = cells()[p.data.get("cell") as number];
  if (c?.pickup === e.dropId) {
    if (!armed(p)) p.give(c.fallback);
    p.centerPrint("Item ready · Walk onto the yellow pad to enter");
  }
});
on("spawn", (e) => {
  const p = player(e.soldierId);
  if (p && !p.isSummon && phase() !== "over" && p.data.get("round") !== round()) lodge(p, phase() === "live");
});
on("mode", (e) => {
  if (e.what === "start") begin();
});

hook("afterStep", () => {
  if (phase() === "over") return;
  for (const p of roster().filter((p) => p.alive)) {
    if (stage(p) !== "cell") continue;
    const c = cells()[p.data.get("cell") as number];
    if (!c) continue;
    // Melee draws fill the existing knife slot: a fresh bot must accept the swap explicitly.
    if (p.isBot && tick() >= (p.data.get("lodged") as number) + 64) {
      if (!armed(p)) takeDraw(p, c);
      deploy(p);
      continue;
    }
    // A full weapon slot never auto-swaps. Walking onto the pad keeps that loadout; E from nearby swaps as usual.
    const dx = p.x - (c.x + 2);
    const dy = p.y - c.y;
    if (dx * dx + dy * dy <= 0.25) {
      if (!armed(p)) takeDraw(p, c);
      deploy(p);
      continue;
    }
    if (tick() >= (store.get("readyAt") as number)) {
      if (!armed(p)) {
        takeDraw(p, c);
      }
      deploy(p);
    }
  }
  const entrants = active();
  if (phase() === "arming") {
    const teams = new Set(entrants.filter((p) => p.alive).map((p) => p.team));
    if (teams.size < 2 || entrants.some((p) => p.alive && stage(p) !== "arena")) return;
    store.set("phase", "live");
    rules.set("joinInProgress", false);
    store.set("liveAt", tick());
    centerPrint("Doghouse · Fight! Last team standing wins");
    return;
  }
  const alive = new Set(entrants.filter((p) => p.alive).map((p) => p.team));
  if (alive.size < 2) finish(alive.size === 1 ? [...alive][0]! : -1);
  else if (tick() - (store.get("liveAt") as number) >= Math.round(roundTime.value * 64)) finish(-1);
});

begin();
