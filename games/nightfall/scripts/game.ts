/**
 * Scrim: Nightfall — PvE Nocturnal Horde Survival built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * Uses `actors.define`, `runWaveSurvival`, `runEconomy` (with live Surface Buy Menu on B), midnight rain
 * lighting, and custom escalating Hollow / Stalker / Brute waves.
 */
import { actors, announce, graphics, match, rules } from "scrim";
import { runEconomy, runWaveSurvival, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", false);
match.setTimeOfDay(23.0, 0.35);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(false);

graphics.setAtmosphere({
  fogColor: "#0e1522",
  fogDensity: 0.22,
  ambientTint: "#6e88b8",
  transition: 0.5,
});

useSandboxLoadout(["flare", "bandage"]);

// Register distinct Hollow horror archetypes via public actors API
const hollowWalker = actors.define("nf-hollow", {
  extends: "soldier",
  name: "Hollow",
  hp: 90,
  speed: 1.06,
  radius: 0.36,
  darkSight: 24,
});
const hollowRunner = actors.define("nf-stalker", {
  extends: "soldier",
  name: "Stalker",
  hp: 65,
  speed: 1.32,
  radius: 0.32,
  darkSight: 28,
});
const hollowBrute = actors.define("nf-brute", {
  extends: "soldier",
  name: "Dread Brute",
  hp: 260,
  speed: 0.85,
  radius: 0.48,
  crowdRadius: 0.54,
  darkSight: 22,
});

const economy = runEconomy({
  startMoney: 1000,
  maxMoney: 16000,
  killReward: 0, // Wave rewards pay per-archetype
  toggleKey: "KeyB",
  canBuy: (who) => who.team === 0 && who.alive,
});

runWaveSurvival({
  title: "Nightfall",
  maxWaves: 10,
  prepTime: 8,
  intermission: 10,
  survivorTeam: 0,
  enemyTeam: 1,
  waves: (wave) => {
    const walkers = 3 + wave * 2;
    const runners = wave >= 2 ? Math.floor(wave * 1.2) : 0;
    const brutes = wave >= 4 ? Math.floor((wave - 2) / 2) : 0;
    const list = [
      { actor: hollowWalker, name: "Hollow", count: walkers, weapon: "hollow-claws", hpMax: 85 + wave * 10, reward: 150 },
    ];
    if (runners > 0) {
      list.push({ actor: hollowRunner, name: "Stalker", count: runners, weapon: "hollow-claws", hpMax: 60 + wave * 6, reward: 220 });
    }
    if (brutes > 0) {
      list.push({ actor: hollowBrute, name: "Brute", count: brutes, weapon: "hollow-claws", hpMax: 240 + wave * 35, reward: 500 });
    }
    return list;
  },
  onWaveClear: (wave) => {
    economy.awardRound(0);
    announce(`Dawn draws nearer — Wave ${wave} survived! Press B for Armory.`);
  },
  onVictory: () => announce("Dawn breaks! The survivors endured Nightfall!"),
  onDefeat: () => announce("Nightfall claimed the squad..."),
});
