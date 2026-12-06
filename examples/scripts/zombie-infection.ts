/**
 * @title Infection
 * @blurb One patient zero with claws and high HP hunts survivors — every kill spreads the infection.
 * @mode tdm
 * @map dust-yard
 *
 * Classic zombie infection: all players begin as armed survivors until Patient Zero turns with heavy HP, boosted
 * speed, and lethal claws. Every survivor eliminated rises on the Infected side. Survivors win by outlasting the
 * clock; the Infected win when no survivor remains standing.
 *
 * Rules: `inf.duration` (survival timer in seconds), `inf.hp` (infected max HP), `inf.speed` (infected speed scale).
 */
import { after, announce, audio, centerPrint, command, defineRule, dice, effects, every, hook, match, on, player, players, rules, say, screen, show, store, timer, type Player } from "scrim";

const SURVIVOR_TEAM = 0;
const INFECTED_TEAM = 1;
const SURVIVOR_KIT = ["mp9", "p250", "flash", "knife"] as const;
const INFECTED_KIT = ["hollow-claws", "knife"] as const;

const durationRule = defineRule("inf.duration", { value: 180, min: 30, max: 600, help: "Seconds survivors must endure to win Infection." });
const infectedHpRule = defineRule("inf.hp", { value: 260, min: 120, max: 1000, help: "Max HP of infected players." });
const infectedSpeedRule = defineRule("inf.speed", { value: 1.24, min: 1.0, max: 1.8, help: "Movement speed multiplier of infected players." });

rules.set("friendlyFire", false);
show("infected", "public");

const isInfected = (p: Player): boolean => p.data.get("infected") === true;

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

function dressSurvivor(p: Player): void {
  p.data.set("infected", false);
  p.setTeam(SURVIVOR_TEAM);
  p.tune({ hpMax: null, speed: null, dealt: null });
  if (!p.alive) return;
  p.strip();
  for (const item of SURVIVOR_KIT) p.give(item);
  p.hp = p.hpMax;
  p.armour = 50;
}

function dressInfected(p: Player, patientZero: boolean): void {
  p.data.set("infected", true);
  p.setTeam(INFECTED_TEAM);
  const maxHp = patientZero ? Math.round(infectedHpRule.value * 1.25) : infectedHpRule.value;
  p.tune({ hpMax: maxHp, speed: infectedSpeedRule.value, dealt: 1.2 });
  if (!p.alive) return;
  p.strip();
  for (const item of INFECTED_KIT) p.give(item);
  p.hp = maxHp;
  p.armour = 0;
}

function updateHud(): void {
  const all = players.all();
  const survivors = all.filter((p) => !isInfected(p));
  const infected = all.length - survivors.length;
  const started = store.get("started") === true;
  const left = (store.get("timeLeft") as number | undefined) ?? durationRule.value;
  const status = !started ? "Outbreak imminent..." : `${survivors.length} Survivors · ${infected} Infected`;
  for (const p of all) {
    const role = isInfected(p) ? "INFECTED — Hunt the survivors" : "SURVIVOR — Hold out until dawn";
    screen.panel(p, "infection", {
      title: `INFECTION · ${formatClock(left)}`,
      anchor: "top",
      text: [role, status],
    });
  }
}

function finishMatch(winningTeam: number, headline: string, banner: string): void {
  if (store.get("winner") !== undefined) return;
  store.set("winner", winningTeam);
  say(headline);
  centerPrint(banner);
  updateHud();
  match.end(winningTeam);
}

function pickPatientZero(): void {
  if (store.get("winner") !== undefined) return;
  const candidates = players.all().filter((p) => !isInfected(p));
  if (candidates.length === 0) return;
  const zero = dice.pick(candidates)!;
  store.set("started", true);
  dressInfected(zero, true);
  effects.emit("shockwave", { x: zero.x, y: zero.y, scale: 2.4, color: "#76ff4a" });
  audio.play("scream", { x: zero.x, y: zero.y });
  announce(`${zero.name} is Patient Zero! The outbreak has begun!`);
  zero.centerPrint("YOU ARE PATIENT ZERO! Infect everyone.");
  for (const s of players.all()) {
    if (!s.is(zero)) s.centerPrint("OUTBREAK! Survive the Infected.");
  }
  updateHud();
}

function checkSurvivorCount(): void {
  if (store.get("started") !== true || store.get("winner") !== undefined) return;
  const all = players.all();
  if (all.length === 0) return;
  const survivors = all.filter((p) => !isInfected(p));
  const infected = all.filter((p) => isInfected(p));

  if (survivors.length === 0 && infected.length > 0) {
    finishMatch(INFECTED_TEAM, "Every survivor has been turned! The Infected win!", "INFECTED WIN");
    return;
  }
  if (infected.length === 0 && survivors.length >= 2) {
    pickPatientZero();
    return;
  }
  if (survivors.length === 1 && store.get("lastWarned") !== true) {
    store.set("lastWarned", true);
    const last = survivors[0]!;
    if (last.alive) {
      last.armour = 100;
      last.heal(50);
    }
    announce(`${last.name} is the LAST SURVIVOR standing!`);
    centerPrint(`LAST SURVIVOR: ${last.name}`);
  }
}

function beginOutbreak(): void {
  store.set("winner", undefined);
  store.set("started", false);
  store.set("lastWarned", false);
  store.set("timeLeft", durationRule.value);
  for (const p of players.all()) dressSurvivor(p);
  say("Infection begins! Patient Zero will turn in 3 seconds...");
  updateHud();
  after(3, "inf_pick_zero");
}

timer("inf_pick_zero", () => {
  if (store.get("started") !== true && store.get("winner") === undefined) pickPatientZero();
});

timer("inf_tick", () => {
  if (store.get("winner") !== undefined) return;
  if (store.get("started") !== true) {
    updateHud();
    return;
  }
  const left = ((store.get("timeLeft") as number | undefined) ?? durationRule.value) - 1;
  store.set("timeLeft", Math.max(0, left));
  if (left === 60 || left === 30 || left === 10) announce(`${left} seconds remaining for the Survivors!`);
  if (left <= 0) {
    const survivors = players.all().filter((p) => !isInfected(p));
    if (survivors.length > 0) {
      finishMatch(SURVIVOR_TEAM, "Time expired! The Survivors endured the outbreak!", "SURVIVORS WIN");
      return;
    }
  }
  updateHud();
});

every(1, "inf_tick");
beginOutbreak();

hook("beforeJoin", () => ({ team: store.get("started") === true ? INFECTED_TEAM : SURVIVOR_TEAM }));
hook("beforeSpawnFinalize", (s) => {
  const p = player(s.soldierId);
  const infected = p ? isInfected(p) : s.team === INFECTED_TEAM;
  return { kit: infected ? [...INFECTED_KIT] : [...SURVIVOR_KIT] };
});
hook("beforePickup", (p) => {
  const who = player(p.soldierId);
  return who && isInfected(who) ? null : undefined;
});
hook("beforeDrop", () => null);
hook("beforeRespawnDelay", () => ({ delay: 2.0 }));
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

on("spawn", (e) => {
  const p = player(e.soldierId);
  if (!p) return;
  if (isInfected(p) || (store.get("started") === true && p.team === INFECTED_TEAM)) {
    p.data.set("infected", true);
    p.tune({ hpMax: infectedHpRule.value, speed: infectedSpeedRule.value, dealt: 1.2 });
    p.hp = p.hpMax;
    p.armour = 0;
  } else {
    p.tune({ hpMax: null, speed: null, dealt: null });
    p.armour = 50;
  }
  updateHud();
});

on("death", (e) => {
  if (e.summon !== undefined || e.switched || store.get("winner") !== undefined) return;
  const victim = player(e.victimId);
  const killer = player(e.killerId);
  if (!victim) return;

  if (!isInfected(victim) && store.get("started") === true) {
    victim.data.set("infected", true);
    victim.setTeam(INFECTED_TEAM);
    effects.emit("smokePuff", { x: victim.x, y: victim.y, scale: 1.6, color: "#76ff4a" });
    const byText = killer && !killer.is(victim) ? ` by ${killer.name}` : "";
    announce(`${victim.name} was infected${byText}!`);
    victim.centerPrint("YOU ARE INFECTED! Hunt the survivors.");
    checkSurvivorCount();
  }
  updateHud();
});

on("leave", () => {
  checkSurvivorCount();
  updateHud();
});

on("reset", () => {
  beginOutbreak();
});

command(
  "!status",
  (who) => {
    if (!who) return undefined;
    const all = players.all();
    const survivors = all.filter((p) => !isInfected(p)).length;
    const left = (store.get("timeLeft") as number | undefined) ?? durationRule.value;
    return `Role: ${isInfected(who) ? "Infected" : "Survivor"} · Survivors: ${survivors}/${all.length} · Time left: ${formatClock(left)}.`;
  },
  "Show Infection role, survivor count, and timer.",
);
