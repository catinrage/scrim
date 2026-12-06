/**
 * @title Knife Arena
 * @blurb Knives and flashbangs only — boosted movement speed, fast respawns, and kill-streak callouts.
 * @mode dm
 * @map dust-yard
 *
 * Close-quarters melee chaos: every player spawns with a knife and flashbang at boosted sprint speed and respawns in
 * a flash. String kills together for streak callouts, bonus flashbangs, and battle heals; first to the kill target wins.
 *
 * Rules: `ka.speed` (movement speed multiplier), `ka.respawn` (respawn seconds), `ka.target` (kills to win).
 */
import { announce, audio, centerPrint, command, defineRule, effects, hook, match, on, player, players, say, show, store, type Player } from "scrim";

const KIT = ["knife", "flash"] as const;

const speedRule = defineRule("ka.speed", { value: 1.32, min: 1.0, max: 2.0, help: "Movement speed multiplier in Knife Arena." });
const respawnRule = defineRule("ka.respawn", { value: 1.5, min: 0.5, max: 10, help: "Respawn delay in seconds in Knife Arena." });
const targetRule = defineRule("ka.target", { value: 25, min: 5, max: 100, help: "Kills required to win Knife Arena." });

const streakOf = (p: Player): number => (p.data.get("streak") as number | undefined) ?? 0;
const bestOf = (p: Player): number => (p.data.get("best") as number | undefined) ?? 0;
const scoreOf = (p: Player): number => (p.data.get("score") as number | undefined) ?? 0;

show("streak", "public");
show("score", "public");

function tunePlayer(p: Player): void {
  p.tune({ speed: speedRule.value, draw: 0.65 });
}

function armPlayer(p: Player): void {
  if (!p.alive) return;
  p.strip();
  for (const item of KIT) p.give(item);
  tunePlayer(p);
}

function resetAll(): void {
  store.set("winner", undefined);
  for (const p of players.all()) {
    p.data.set("streak", 0);
    p.data.set("best", 0);
    p.data.set("score", 0);
    armPlayer(p);
  }
}

resetAll();

speedRule.onChange(() => {
  for (const p of players.all()) tunePlayer(p);
});

hook("beforeSpawnFinalize", () => ({ kit: [...KIT] }));
hook("beforePickup", () => null);
hook("beforeDrop", () => null);
hook("beforeRespawnDelay", () => ({ delay: respawnRule.value }));
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

on("spawn", (e) => {
  const p = player(e.soldierId);
  if (!p) return;
  tunePlayer(p);
});

on("death", (e) => {
  if (e.summon !== undefined || e.switched || store.get("winner") !== undefined) return;
  const victim = player(e.victimId);
  const killer = player(e.killerId);

  if (victim) {
    const ended = streakOf(victim);
    victim.data.set("streak", 0);
    if (ended >= 3 && killer && !killer.is(victim)) {
      announce(`${killer.name} shut down ${victim.name}'s ${ended}-kill streak!`);
    }
  }

  if (!killer || (victim && killer.is(victim))) return;

  const nextStreak = streakOf(killer) + 1;
  const nextScore = scoreOf(killer) + 1;
  killer.data.set("streak", nextStreak);
  killer.data.set("score", nextScore);
  if (nextStreak > bestOf(killer)) killer.data.set("best", nextStreak);

  if (killer.alive) {
    killer.heal(25);
    if (!killer.has("flash")) killer.give("flash");
  }

  if (nextStreak === 3) {
    announce(`${killer.name} is on a 3-kill Blade Streak!`);
    killer.centerPrint("BLADE STREAK (3)");
    effects.emit("aura", { x: killer.x, y: killer.y, scale: 1.4, color: "#f5c542" });
    audio.play("bell", { x: killer.x, y: killer.y, to: killer.id });
  } else if (nextStreak === 5) {
    announce(`${killer.name} is UNSTOPPABLE (5-kill streak)!`);
    centerPrint(`${killer.name} — UNSTOPPABLE!`);
    effects.emit("shockwave", { x: killer.x, y: killer.y, scale: 1.8, color: "#ff7b3b" });
    audio.play("charge", { x: killer.x, y: killer.y });
  } else if (nextStreak >= 8 && nextStreak % 3 === 2) {
    announce(`${killer.name} is a BLADE MASTER (${nextStreak}-kill streak)!`);
    centerPrint(`${killer.name} — ${nextStreak} STREAK!`);
    effects.emit("burst", { x: killer.x, y: killer.y, scale: 2.0, color: "#ff4455" });
    audio.play("scream", { x: killer.x, y: killer.y });
  }

  if (nextScore >= targetRule.value) {
    store.set("winner", killer.id);
    say(`${killer.name} dominates the Knife Arena with ${nextScore} kills!`);
    centerPrint(`${killer.name} wins Knife Arena`);
    match.end(killer.team);
  }
});

on("reset", () => {
  resetAll();
});

command(
  "!streak",
  (who) => (who ? `Blade streak: ${streakOf(who)} (best: ${bestOf(who)}, kills: ${scoreOf(who)}/${targetRule.value}).` : undefined),
  "Show your current and best Knife Arena streak.",
);

command(
  "ka.reset",
  () => {
    resetAll();
    say("Knife Arena scores and streaks have been reset.");
    return "knife arena reset";
  },
  "Reset Knife Arena streaks and re-arm all players.",
);
