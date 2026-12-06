/**
 * @title Hyper Arena
 * @blurb Fast-paced low-gravity chaos — boosted speed, rapid reloads, soaring grenades, leap dashes, and streak bonuses.
 * @mode dm
 * @map dust-yard
 *
 * High-velocity arcade chaos: every player moves faster, reloads in half the time, launches low-gravity grenades
 * across the map, and rides explosion shockwaves. Press Q for a Hyper Leap impulse burst and chain kills for
 * Overdrive and Hypernova streak bonuses.
 *
 * Rules: `hyper.speed`, `hyper.reload`, `hyper.fire_rate`, `hyper.target`.
 */
import { announce, audio, centerPrint, command, defineRule, dice, effects, every, hook, input, match, math, on, player, players, say, show, store, timer, type Player } from "scrim";

const PRIMARIES = ["p90", "mp9", "xm1014", "m4a1s", "ak47"] as const;

const speedRule = defineRule("hyper.speed", { value: 1.42, min: 1.1, max: 2.0, help: "Base movement speed multiplier in Hyper Arena." });
const reloadRule = defineRule("hyper.reload", { value: 2.2, min: 1.0, max: 4.0, help: "Reload speed multiplier in Hyper Arena." });
const fireRateRule = defineRule("hyper.fire_rate", { value: 1.18, min: 1.0, max: 2.0, help: "Fire rate multiplier in Hyper Arena." });
const targetRule = defineRule("hyper.target", { value: 30, min: 5, max: 100, help: "Kills required to win Hyper Arena." });

show("streak", "public");
show("score", "public");

const streakOf = (p: Player): number => (p.data.get("streak") as number | undefined) ?? 0;
const scoreOf = (p: Player): number => (p.data.get("score") as number | undefined) ?? 0;

function pickKit(): string[] {
  const primary = dice.pick(PRIMARIES) ?? "p90";
  return [primary, "deagle", "he", "flash", "knife"];
}

function applyHyperTune(p: Player): void {
  const streak = streakOf(p);
  const bonusSpeed = streak >= 3 ? 0.14 : 0;
  const bonusRate = streak >= 5 ? 0.14 : 0;
  p.tune({
    speed: speedRule.value + bonusSpeed,
    reload: reloadRule.value,
    fireRate: fireRateRule.value + bonusRate,
    draw: 0.55,
  });
}

function resetArena(): void {
  store.set("winner", undefined);
  for (const p of players.all()) {
    p.data.set("streak", 0);
    p.data.set("score", 0);
    applyHyperTune(p);
    if (p.alive) {
      p.strip();
      for (const item of pickKit()) p.give(item);
    }
  }
}

timer("hyper_resupply", () => {
  if (store.get("winner") !== undefined) return;
  for (const p of players.alive()) {
    if (!p.has("he")) p.give("he");
  }
});

every(10, "hyper_resupply");
resetArena();

for (const r of [speedRule, reloadRule, fireRateRule]) {
  r.onChange(() => {
    for (const p of players.all()) applyHyperTune(p);
  });
}

input.registerAction(
  "hyper_leap",
  { label: "Hyper Leap", defaultKey: "KeyQ", cooldown: 2.5 },
  (who) => {
    if (!who.alive) return;
    const boost = 14;
    who.applyImpulse(math.cos(who.aim) * boost, math.sin(who.aim) * boost);
    effects.emit("blink", { x: who.x, y: who.y, scale: 1.2, color: "#5cd6ff" });
    audio.play("gust", { x: who.x, y: who.y });
  },
);

hook("beforeSpawnFinalize", () => ({ kit: pickKit() }));
hook("beforeRespawnDelay", () => ({ delay: 1.5 }));
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

// Low-gravity soaring projectiles: boost horizontal and vertical launch velocities.
hook("beforeProjectileLaunch", (p) => ({
  vx: p.vx * 1.35,
  vy: p.vy * 1.35,
  vz: p.vz * 1.55,
}));

on("spawn", (e) => {
  const p = player(e.soldierId);
  if (!p) return;
  applyHyperTune(p);
  p.armour = 50;
});

// Explosive low-gravity knockback on nearby players when blasts go off.
on("explode", (e) => {
  const pushRadius = Math.max(4, e.radius * 1.6);
  effects.emit("shockwave", { x: e.x, y: e.y, scale: Math.min(4, pushRadius * 0.45), color: "#ff9b42" });
  for (const p of players.near(e.x, e.y, pushRadius, { alive: true })) {
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const dist = math.hypot(dx, dy);
    if (dist < 0.05) continue;
    const falloff = 1 - dist / pushRadius;
    const force = Math.min(18, 6 + falloff * 14);
    p.applyImpulse((dx / dist) * force, (dy / dist) * force);
  }
});

on("death", (e) => {
  if (e.summon !== undefined || e.switched || store.get("winner") !== undefined) return;
  const victim = player(e.victimId);
  const killer = player(e.killerId);

  if (victim) {
    victim.data.set("streak", 0);
    applyHyperTune(victim);
  }
  if (!killer || (victim && killer.is(victim))) return;

  const nextStreak = streakOf(killer) + 1;
  const nextScore = scoreOf(killer) + 1;
  killer.data.set("streak", nextStreak);
  killer.data.set("score", nextScore);

  if (killer.alive) {
    killer.heal(30);
    killer.refill();
    if (!killer.has("he")) killer.give("he");
    applyHyperTune(killer);
  }

  if (nextStreak === 3) {
    announce(`${killer.name} entered OVERDRIVE (3-kill streak)!`);
    killer.centerPrint("OVERDRIVE! +Speed");
    effects.emit("aura", { x: killer.x, y: killer.y, scale: 1.5, color: "#5cd6ff" });
    audio.play("charge", { x: killer.x, y: killer.y, to: killer.id });
  } else if (nextStreak === 5) {
    if (killer.alive) killer.armour = 100;
    announce(`${killer.name} triggered HYPERNOVA (5-kill streak)!`);
    centerPrint(`${killer.name} — HYPERNOVA!`);
    effects.emit("burst", { x: killer.x, y: killer.y, scale: 2.0, color: "#ff7b3b" });
    audio.play("thunder", { x: killer.x, y: killer.y });
  } else if (nextStreak === 8) {
    announce(`${killer.name} is APEX (${nextStreak}-kill streak)!`);
    centerPrint(`${killer.name} — APEX!`);
  }

  if (nextScore >= targetRule.value) {
    store.set("winner", killer.id);
    say(`${killer.name} conquers Hyper Arena with ${nextScore} kills!`);
    centerPrint(`${killer.name} wins Hyper Arena`);
    match.end(killer.team);
  }
});

on("reset", () => {
  resetArena();
});

command(
  "!hyper",
  (who) => (who ? `Hyper Arena — Kills: ${scoreOf(who)}/${targetRule.value} · Streak: ${streakOf(who)} · Press Q for Hyper Leap.` : undefined),
  "Show your Hyper Arena stats.",
);
