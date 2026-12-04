/**
 * Shardfall: a 5v5 hero shooter of short rounds on the Shardfall mode (Elimination's rounds) and the Meridian map.
 * Ten heroes, each with an innate, three abilities (Q, E, F) and an ultimate (X); a shop of eighteen items (B); one
 * shard that falls each round. The design: DESIGN.md. This file wires the parts: the heroes' guns and bodies, the
 * pick, the hooks a fight runs through, the events that pay and charge, and the quarter-second step.
 */
import { command, every, hook, items, match, math, on, player, rules, show, store, timer, world, type Player } from "scrim";
import "./heroes-duelists";
import "./heroes-initiators";
import "./heroes-controllers";
import "./heroes-sentinels";
import { heroActor, heroById, HEROES } from "./catalogue";
import { addUlt, BINDS, cast, expire, innateOf, rearm, recharge, registerKeys, retune, ultCost } from "./kit";
import { gunDealt, gunHit, regenerate, registerShop, roundShield, unbroken } from "./items";
import { botCasts, botRoutes, botStep, casting } from "./bots";
import { trackClouds } from "./heroes-controllers";
import { springSnares } from "./heroes-sentinels";
import { unveil } from "./heroes-duelists";
import { begin, onKill, over, publish, setZone, shardDown, step } from "./rounds";
import { cheat, demo, enemies, fx, kitOf, live, mates, memOf, now, phase, roster, saveKit, saveMem, sfx } from "./state";
import { demoFell, demoStep, registerDemo } from "./demo";
import { SHARD_RADIUS } from "./catalogue";

const map = world.map();
const zone = map.regions.find((r) => r.name === "Shardfall:shard");
if (match.mode !== "shardfall" && !demo || !zone) throw new Error("Shardfall needs its mode and the Meridian (meridian) map.");
setZone(zone);

/** Each hero's gun: a variant of a shipped weapon, its own name and numbers. */
const GUNS = new Map(HEROES.map((h) => {
  const { extends: base, name, ...numbers } = h.gun;
  return [h.id, items.define(`sf-${h.id}`, { extends: base, name, ...numbers })] as const;
}));
const gunOf = (p: Player): string => GUNS.get(kitOf(p).hero) ?? "";
const kitItems = (p: Player): string[] => (kitOf(p).hero ? ["knife", gunOf(p)] : ["knife"]);

/** `p` takes hero `id`: its body, its gun, its kit. Before the first round; or any time it has none (a late joiner). */
function pick(p: Player, id: string, force = false): string | void {
  const hero = heroById(id), k = kitOf(p);
  if (!hero) return `Heroes: ${HEROES.map((h) => h.id).join(", ")}`;
  if (k.hero === id) return;
  if (k.hero && phase() !== "select" && !force && !demo) return "Heroes are picked before the first round.";
  if (!force && roster().some((q) => mates(p, q) && kitOf(q).hero === id)) return `${hero.name} is taken on your team.`;
  k.hero = id;
  k.cost = ultCost(k);
  saveKit(p, k);
  p.become(heroActor(id));
  rearm(p);
  roundShield(p);
  innateOf(p)?.round?.(p);
  retune(p);
  if (p.alive) {
    p.strip();
    for (const item of kitItems(p)) p.give(item);
    p.hp = p.hpMax;
    fx("burst", p.position, hero.color, { scale: 1.2 });
    fx("aura", p.position, hero.color, { scale: 1.2 });
    sfx("raise", p.position, 0.5);
  }
}

for (const [key, value] of Object.entries({ infiniteAmmo: false, noReloads: false, friendlyFire: false, building: false, armour: false, fogOfWar: true,
  spectate: 1, vehicles: false, tools: false, regen: false, botsScavenge: false })) rules.set(key, value);

show("sf", "public");
show("hero", "public");
show("kit", "owner");
registerKeys();
registerShop();
registerDemo(pick);
command("!hero", (who, [id]) => (who ? pick(who, String(id ?? "")) : "For players."), "Pick your Shardfall hero by its id.");
// A game of one person (the rest bots) need not wait out the pick once that person has a hero.
command("!skip", (who) => {
  if (!who || phase() !== "select") return "The pick is over.";
  if (roster().some((q) => !q.isBot && !q.is(who))) return "Only in a game of your own: the others are still picking.";
  if (!kitOf(who).hero) return "Pick a hero first.";
  store.set("ends", now());
}, "End the hero pick now (a game of your own).");
// The operator's (rcon: tests, the screenshot harness): a cast for a player, the pick or prepare cut short.
command("sf.cast", (who, [id, slot]) => {
  const p = player(Number(id));
  if (who) return "This command is for the server operator (rcon).";
  if (p) cast(p, Number(slot), true);
}, "Cast ability slot 0..3 (Q E F X) for player id, free (operator only).");
command("sf.go", (who) => { if (who) return "This command is for the server operator (rcon)."; store.set("ends", now()); }, "End the hero pick or the prepare now (operator only).");
command("sf.hero", (who, [id, hero]) => {
  const p = player(Number(id));
  if (who) return "This command is for the server operator (rcon).";
  return p ? pick(p, String(hero ?? ""), true) : "No such player.";
}, "Give player id a hero (operator only).");
command("sf.abilities", (who, [on]) => { if (who) return "This command is for the server operator (rcon)."; casting.set(on !== "0"); }, "Bots cast abilities: 1 or 0 (operator only).");
command("!shardfall", (who) => who?.tell("Shardfall · 5v5. Q, E, F: abilities. X: ultimate. B: shop. Charge the shard, or wipe the other team."), "How to play.");

// ------------------------------------------------------------------ the hooks a fight runs through

// The pick and the prepare hold the round's freeze until the step says go.
// The demo's round is never over (a side wiped or not): its fallen come back instead (demo.ts).
hook("beforeRoundPhase", (p) => (p.from === "freeze" && phase() !== "live" || demo && p.from === "live" ? null : undefined));
hook("beforeMatchEnd", () => (demo ? null : undefined));
hook("beforeSpawnFinalize", (p) => { const who = player(p.soldierId); return who ? { kit: kitItems(who), protection: 0 } : undefined; });
hook("beforeFire", () => (live() ? undefined : null));
hook("beforeDrop", () => null);
hook("beforePickup", () => null);
hook("beforeBuy", () => null);
hook("beforeDamage", (e) => {
  if (!live()) return null;
  const t = player(e.targetId), a = player(e.attackerId);
  if (t && cheat(t, "god")) return null;
  let x = 1;
  const inn = t && innateOf(t);
  if (t && inn?.taken) x *= inn.taken(t, e.damageType);
  if (a && t && enemies(a, t) && e.source === gunOf(a)) x *= gunDealt(a, t, e.headshot);
  if (x === 0) return null;
  return x === 1 ? undefined : { damage: e.damage * x };
});
// A shield takes what it can of a blow before health does.
hook("beforeHurt", (e) => {
  const t = player(e.targetId);
  if (!t || e.hp <= 0) return;
  const k = kitOf(t);
  if (k.shield <= 0) return;
  const take = Math.min(k.shield, e.hp);
  k.shield -= take;
  saveKit(t, k);
  return { hp: e.hp - take };
});
hook("beforeStatusApply", (e) => {
  const t = player(e.targetId);
  if (!t) return;
  if (BINDS.includes(e.status) && unbroken(t)) return null;
  if (innateOf(t)?.immune?.includes(e.status)) return null;
});
hook("beforeBotAction", (e) => botStep(e));

// ------------------------------------------------------------------ what happens

on("hit", (e) => {
  const a = player(e.attackerId), t = player(e.targetId);
  if (t) {
    const mt = memOf(t);
    mt.combat = now();
    saveMem(t, mt);
    unveil(t);
  }
  if (!a || !t || !enemies(a, t)) return;
  const ma = memOf(a);
  ma.combat = now();
  saveMem(a, ma);
  if (e.source === gunOf(a)) gunHit(a, t, e.damage);
  innateOf(a)?.hit?.(a, t, e.damage, e.source);
});
on("shot", (e) => { const p = player(e.soldierId); if (p) unveil(p); });
on("death", (e) => {
  const v = player(e.victimId);
  if (!v || v.isSummon) return;
  const k = player(e.killerId), assist = e.assisterId === undefined ? null : player(e.assisterId);
  const mv = memOf(v);
  mv.fell = { x: e.x, y: e.y, at: now() };
  mv.lent = undefined;
  saveMem(v, mv);
  if (live()) addUlt(v, 1);
  if (k && enemies(k, v)) { addUlt(k, 1); innateOf(k)?.kill?.(k, v); }
  onKill(k, v, assist);
  demoFell(v);
});
on("spawn", (e) => {
  const p = player(e.soldierId);
  if (!p || p.isSummon) return;
  const k = kitOf(p);
  if (k.hero && p.actor !== heroActor(k.hero)) p.become(heroActor(k.hero));
  retune(p);
  if (!live()) p.freeze();
});
on("round", (e) => {
  if (e.what === "freeze") begin();
  else if (e.what === "won") over(e.team, e.note === "elimination" ? "" : e.note);
});

// ------------------------------------------------------------------ the quarter-second step

timer("step", () => {
  step(pick);
  demoStep();
  const shard = shardDown();
  for (const p of roster()) {
    const m = memOf(p);
    m.still = math.hypot(p.x - m.lastX, p.y - m.lastY) < 0.05 ? m.still + 0.25 : 0;
    m.lastX = p.x;
    m.lastY = p.y;
    saveMem(p, m);
    if (!p.alive) continue;
    recharge(p);
    expire(p);
    if (live()) { regenerate(p); innateOf(p)?.tick?.(p); }
  }
  if (live()) { trackClouds(); springSnares(); }
  botCasts(shard);
  botRoutes(shard, SHARD_RADIUS);
  publish();
});
every(0.25, "step");
match.cleanArena();
if (match.phase === "freeze") begin();
