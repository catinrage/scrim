/// <reference path="../../types/scrim.d.ts" />
/** Deadwatch: a complete server-side custom game, using only the public scrim SDK. */
import { command, dice, every, hook, items, match, on, player, players, saved, screen, store, tick, timer, world, type GameScreen, type Json, type Player, type ScreenOffer } from "scrim";
import { BOUNTY, HEALTH, infectedKind, LOOT_POOLS, MAX_SALVAGE, PREP_SECONDS, STARTER_GUNS, START_SALVAGE, START_SECONDS, wavePlan } from "./balance";
import { OFFERS, offerPrice, type Offer } from "./catalogue";

type Phase = "prepare" | "active" | "over";
interface Mob { id: number; kind: string; at: number; x: number; y: number; moved: number }
interface Run {
  owner: number; phase: Phase; wave: number; cleared: number; balance: number; earned: number; kills: number;
  started: number; ended: number; deadline: number; total: number; spawned: number; nextSpawn: number;
  mobs: Mob[]; loot: number[]; levels: Record<string, number>; serial: number;
  notice: NonNullable<GameScreen["notice"]>; cue: NonNullable<GameScreen["cue"]>;
  lastBuy: number; lastHud: number; lastCountdown: number;
}
const get = (): Run | undefined => store.get("run") as unknown as Run | undefined;
const put = (r: Run): void => store.set("run", r as unknown as Json);
const human = (): Player | undefined => players.all({ bots: false })[0];
const notify = (r: Run, text: string, tone: "good" | "danger" | "neutral", cue = ""): void => {
  r.notice = { serial: ++r.serial, text, tone };
  if (cue) r.cue = { serial: r.serial, id: cue };
};
const credit = (r: Run, amount: number): void => { r.balance = Math.min(MAX_SALVAGE, r.balance + amount); r.earned += amount; };
const levelOf = (r: Run, o: Offer): number => o.upgrade ? (r.levels[o.upgrade] ?? 0) : 0;
function locked(r: Run, p: Player, o: Offer): string {
  if (r.phase !== "prepare") return "Between waves only";
  if (r.cleared < o.wave) return `Clear wave ${o.wave}`;
  if (o.upgrade && levelOf(r, o) >= 5) return "Maximum level";
  if (o.service === "heal" && p.hp >= p.hpMax) return "Health full";
  if (o.item) {
    const it = p.items().find((i) => i.item === o.item);
    const stack = Number(items.def(o.item)?.stack ?? 1);
    if (it && it.count >= stack) return "Already carrying";
  }
  return r.balance < offerPrice(o, levelOf(r, o)) ? "Need more salvage" : "";
}
function publish(r: Run): void {
  const p = player(r.owner);
  if (!p) return;
  const alive = r.mobs.filter((m) => player(m.id)?.alive).length;
  const offers: ScreenOffer[] = OFFERS.map((o) => ({ id: o.id, name: o.upgrade ? `${o.name} · ${levelOf(r, o)}/5` : o.name, detail: o.detail, group: o.group, price: offerPrice(o, levelOf(r, o)), ...(o.item ? { item: o.item } : {}), locked: locked(r, p, o) }));
  const elapsed = Math.floor(((r.ended || tick()) - r.started) / 64);
  screen.set(p, {
    title: "DEADWATCH", phase: r.phase, stage: r.phase === "prepare" ? r.wave + 1 : r.wave, stageLabel: "Wave",
    remaining: Math.max(0, r.total - r.spawned + alive), total: r.total, deadline: r.deadline,
    balance: r.balance, currency: "Salvage", objective: r.phase === "prepare" ? "Resupply, collect loot and prepare your route." : r.phase === "over" ? "The quarantine claimed another survivor." : "Keep moving. Clear every infected to open the uplink.",
    notice: r.notice, cue: r.cue,
    markers: r.phase === "prepare" ? r.loot.flatMap((id) => {
      const e = world.entity(id); return e ? [{ x: e.x, y: e.y, label: String(items.def(e.def)?.name ?? "Supply"), kind: "supply" as const }] : [];
    }) : r.phase === "active" ? (world.map().spawns[1] ?? []).map((g) => ({ ...g, label: "Breach", kind: "breach" as const })) : [],
    shop: { title: "Quartermaster", command: "!deadwatch buy", offers },
    actions: r.phase === "prepare" ? [{ label: "Start next wave", command: "!deadwatch ready" }] : r.phase === "over" ? [{ label: "Start a new run", command: "!deadwatch retry" }] : [],
    ...(r.phase === "over" ? { summary: [{ label: "Waves cleared", value: String(r.cleared) }, { label: "Infected killed", value: String(r.kills) }, { label: "Time survived", value: `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}` }, { label: "Salvage earned", value: String(r.earned) }, { label: "Personal best", value: `Wave ${Number(saved.get("best") ?? 0)}` }] } : {}),
  });
  r.lastHud = tick();
  put(r);
}
function clearActors(r: Run): void {
  for (const m of r.mobs) players.remove(m.id);
  r.mobs = [];
}
function loot(r: Run): void {
  // Retain at most one supply rotation and a bounded number of kill drops.
  for (const id of r.loot) world.entity(id)?.remove();
  r.loot = [];
  for (const region of world.map().regions.filter((z) => z.name.startsWith("Loot:"))) {
    const name = region.name.slice(5) as keyof typeof LOOT_POOLS;
    const pool = LOOT_POOLS[name] ?? LOOT_POOLS.Munitions;
    const id = world.spawnItem(dice.pick(pool)!, region.x, region.y);
    if (id >= 0) r.loot.push(id);
  }
  // Every break guarantees medical supplies and ammunition, regardless of random rolls.
  for (const [item, dx] of [["ammo-box", -1.5], ["medkit", 1.5]] as const) {
    const base = world.map().spawns[0]?.[0];
    if (base) { const id = world.spawnItem(item, base.x + dx, base.y + 3); if (id >= 0) r.loot.push(id); }
  }
}
function begin(p: Player): void {
  const old = get();
  if (old) clearActors(old);
  match.cleanArena();
  p.tune({ hpMax: null, speed: null, dealt: null, reload: null, draw: null });
  if (!p.alive) p.respawn();
  p.setTeam(0);
  p.strip();
  p.give("knife"); p.give("p2000"); p.give("flashlight"); p.give("bandage");
  const starter = dice.pick(STARTER_GUNS)!;
  p.give(starter);
  p.ammo(starter, starter === "nova" ? 8 : 30, starter === "nova" ? 32 : 90);
  p.hp = p.hpMax; p.armour = 0; p.protection = 0; p.kills = 0; p.deaths = 0;
  const spawn = world.map().spawns[0]?.[0];
  if (spawn) p.teleport(spawn.x, spawn.y);
  const r: Run = { owner: p.id, phase: "prepare", wave: 0, cleared: 0, balance: START_SALVAGE, earned: 0, kills: 0, started: tick(), ended: 0, deadline: tick() + START_SECONDS * 64, total: wavePlan(1).total, spawned: 0, nextSpawn: 0, mobs: [], loot: [], levels: {}, serial: 1, notice: { serial: 1, text: `Starter kit: ${String(items.def(starter)?.name ?? starter)}. Press B to open the quartermaster.`, tone: "neutral" }, cue: { serial: 1, id: "survival-ready" }, lastBuy: -100, lastHud: 0, lastCountdown: -1 };
  loot(r); publish(r);
}
function startWave(r: Run): void {
  r.wave++; r.phase = "active"; r.deadline = 0; r.spawned = 0;
  const plan = wavePlan(r.wave);
  r.total = plan.total; r.nextSpawn = tick(); r.lastCountdown = -1;
  notify(r, plan.boss ? `Wave ${r.wave} · REAPER BREACH` : `Wave ${r.wave} · Breach in progress`, "danger", plan.boss ? "survival-boss" : "survival-wave");
  publish(r);
}
function complete(r: Run): void {
  r.cleared = r.wave; r.phase = "prepare"; r.deadline = tick() + PREP_SECONDS * 64;
  const bonus = 150 + Math.min(1000, r.wave * 35);
  credit(r, bonus);
  if (r.cleared > Number(saved.get("best") ?? 0)) saved.set("best", r.cleared);
  const p = player(r.owner);
  if (p?.alive) { p.heal(15); p.give("bandage"); }
  loot(r);
  notify(r, `Wave ${r.wave} cleared · +${bonus} salvage · Supply caches refreshed`, "good", "survival-clear");
  publish(r);
}
function over(r: Run): void {
  r.phase = "over"; r.ended = tick(); r.deadline = 0;
  for (const m of r.mobs) player(m.id)?.freeze();
  notify(r, `Run ended · ${r.cleared} waves cleared`, "danger", "survival-over");
  publish(r);
}
function spawn(r: Run, p: Player): void {
  const plan = wavePlan(r.wave);
  const active = r.mobs.filter((m) => player(m.id)?.alive).length;
  if (active >= plan.active || r.spawned >= r.total || tick() < r.nextSpawn) return;
  const gates = (world.map().spawns[1] ?? []).filter((g) => (g.x - p.x) * (g.x - p.x) + (g.y - p.y) * (g.y - p.y) > 100);
  if (gates.length === 0) return;
  const at = dice.pick(gates)!;
  const kind = infectedKind(r.wave, r.spawned, dice.random());
  store.set("spawning", true);
  const mob = players.spawn(1, kind, kind.slice(9).toUpperCase(), at.x, at.y);
  store.set("spawning", false);
  r.nextSpawn = tick() + Math.round(plan.interval * 64);
  if (!mob) return;
  const hp = Math.round(HEALTH[kind]! * plan.health);
  mob.tune({ hpMax: hp, dealt: plan.damage }); mob.hp = hp; mob.protection = 0;
  mob.strip(["hollow-claws"]); mob.status("rising", 1, 0.65);
  r.mobs.push({ id: mob.id, kind, at: tick(), x: at.x, y: at.y, moved: tick() });
  r.spawned++;
}
function tidy(r: Run, p: Player): void {
  r.mobs = r.mobs.filter((m) => {
    const mob = player(m.id);
    if (!mob) return false;
    if (!mob.alive) { if (tick() - m.at > 4 * 64) { players.remove(m.id); return false; } return true; }
    const moved = (mob.x - m.x) * (mob.x - m.x) + (mob.y - m.y) * (mob.y - m.y);
    if (moved > 1) { m.x = mob.x; m.y = mob.y; m.moved = tick(); }
    else if (tick() - m.moved > 20 * 64 && (mob.x - p.x) * (mob.x - p.x) + (mob.y - p.y) * (mob.y - p.y) > 36) {
      // Recover a stranded path at a distant entrance. Never teleport an attacker already near the survivor.
      const gate = (world.map().spawns[1] ?? []).find((g) => (g.x - p.x) * (g.x - p.x) + (g.y - p.y) * (g.y - p.y) > 225);
      if (gate) mob.teleport(gate.x, gate.y);
      m.x = mob.x; m.y = mob.y; m.moved = tick();
    }
    return true;
  });
}
function purchase(r: Run, p: Player, id: string): void {
  const offer = OFFERS.find((o) => o.id === id);
  if (!offer) { notify(r, "Unknown supply. Choose an item in the quartermaster.", "danger", "survival-denied"); publish(r); return; }
  const reason = locked(r, p, offer);
  if (reason) { notify(r, reason, "danger", "survival-denied"); publish(r); return; }
  // Requests are applied serially on the server; a key-repeat cannot buy more than four times a second.
  if (tick() - r.lastBuy < 16) { notify(r, "Uplink busy. Try again in a moment.", "neutral"); publish(r); return; }
  const level = levelOf(r, offer), cost = offerPrice(offer, level);
  if (offer.item && !p.give(offer.item)) return;
  if (offer.service === "ammo") p.refill();
  if (offer.service === "heal") { p.heal(p.hpMax); p.clearStatus("bleeding"); }
  if (offer.upgrade) {
    r.levels[offer.upgrade] = level + 1;
    if (offer.upgrade === "vitality") { p.tune({ hpMax: 100 + (level + 1) * 25 }); p.heal(25); }
    if (offer.upgrade === "handling") p.tune({ reload: 1 + (level + 1) * 0.14, draw: 1 / (1 + (level + 1) * 0.14) });
    if (offer.upgrade === "damage") p.tune({ dealt: 1 + (level + 1) * 0.12 });
  }
  r.balance -= cost; r.lastBuy = tick();
  notify(r, `${offer.name} acquired · −${cost} salvage`, "good", "survival-purchase");
  publish(r);
}

if (match.mode !== "deadwatch") throw new Error("Deadwatch requires its deadwatch mode and an arena with survivor and infected spawns.");
hook("join", (p) => p.isBot ? (store.get("spawning") === true ? undefined : null) : players.all({ bots: false }).length > 0 ? null : { team: 0 });
hook("teamChange", () => null);
hook("respawnDelay", () => ({ delay: -1 }));
hook("suicide", () => null);
command("!deadwatch", (p, args) => {
  if (!p) return;
  const r = get();
  if (!r || r.owner !== p.id) return "This run belongs to another survivor.";
  if (args[0] === "retry" && r.phase === "over") { begin(p); return; }
  if (!p.alive) return "Your run is over. Start a new run.";
  if (args[0] === "buy") purchase(r, p, args[1] ?? "");
  else if (args[0] === "ready" && r.phase === "prepare") startWave(r);
}, "Deadwatch: buy <item>, ready, retry");
on("death", (e) => {
  const r = get();
  if (!r || r.phase === "over") return;
  if (e.victimId === r.owner) { over(r); return; }
  const mob = r.mobs.find((m) => m.id === e.victimId);
  if (!mob) return;
  mob.at = tick();
  r.kills++;
  credit(r, (BOUNTY[mob.kind] ?? 25) + (e.headshot ? 10 : 0));
  if (r.loot.length < 22 && dice.chance(0.18)) {
    const dead = player(mob.id);
    if (dead) { const id = world.spawnItem(dice.pick(["bandage", "he", "ammo-box"])!, dead.x, dead.y); if (id >= 0) r.loot.push(id); }
  }
  publish(r);
});
on("reset", () => { store.set("run", undefined); });
timer("director", () => {
  const p = human(), r = get();
  if (!p) { if (r) { clearActors(r); store.set("run", undefined); } return; }
  if (!r || r.owner !== p.id) { begin(p); return; }
  if (r.phase === "over") return;
  if (!p.alive) { over(r); return; }
  tidy(r, p);
  if (r.phase === "prepare") {
    if (tick() >= r.deadline) { startWave(r); return; }
    const left = Math.ceil((r.deadline - tick()) / 64);
    if (left <= 5 && left !== r.lastCountdown) { r.lastCountdown = left; r.cue = { serial: ++r.serial, id: "survival-tick" }; }
  } else {
    spawn(r, p);
    if (r.spawned >= r.total && !r.mobs.some((m) => player(m.id)?.alive)) { complete(r); return; }
  }
  if (tick() - r.lastHud >= 16) publish(r); else put(r);
});
every(0.25, "director");
