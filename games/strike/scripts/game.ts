/**
 * Scrim: Strike — Tactical Bomb Defusal built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * Combines `runRoundMatch`, `runEconomy` (with interactive Scrim Surface Buy Menu on B), and
 * interactive 3D bomb sites (`world.spawnEntity`) with channeled E plant (3 s), 40 s bomb fuse
 * countdown with escalating beeps, channeled E defuse (5 s), and real radial detonation (`world.blast`).
 */
import { announce, audio, bot, every, hook, match, on, player, players, rules, seconds, store, tables, world } from "scrim";
import { runEconomy, runRoundMatch } from "scrim/std";

const ATTACKER_TEAM = 0;
const DEFENDER_TEAM = 1;
const PLANT_TIME_S = 3.0;
const DEFUSE_TIME_S = 5.0;
const FUSE_TIME_S = 40.0;

interface BombRecord {
  planted: boolean;
  siteName: string;
  x: number;
  y: number;
  plantedAt: number;
  entityId: number;
  defused: boolean;
  detonated: boolean;
}

rules.set("infiniteAmmo", false);
rules.set("spawnProtection", 0);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(false);

const economy = runEconomy({
  startMoney: 800,
  maxMoney: 16000,
  killReward: 300,
  roundWinReward: 3250,
  roundLossBase: 1400,
  roundLossStep: 500,
  toggleKey: "KeyB",
  canBuy: (who) => {
    const phase = match.state().phase;
    return who.alive && (phase === "freeze" || phase === "live");
  },
});

function basePistolKit(team: number): string[] {
  const pistol = team === ATTACKER_TEAM ? "glock-18" : "usp-s";
  const base = match.defaultKit();
  // Keep melee + tactical slot from default kit, replacing primary/sidearm with pistol start
  const melee = base.find((id) => id !== base[0] && id !== base[1]);
  return melee ? [pistol, melee] : [pistol];
}

// Equip pistol start on initial spawn or when dead last round; surviving winners keep bought gear
hook("spawn", (p) => {
  const who = player(p.soldierId);
  const team = who ? who.team : p.team;
  return { kit: basePistolKit(team), protection: 0 };
});

function loadBomb(): BombRecord {
  const raw = store.get("strike:bomb") as Record<string, unknown> | undefined;
  if (!raw) return { planted: false, siteName: "", x: 0, y: 0, plantedAt: -1, entityId: -1, defused: false, detonated: false };
  return raw as unknown as BombRecord;
}

function saveBomb(b: BombRecord): void {
  store.set("strike:bomb", { ...b });
  tables.set("strike", "bomb", { ...b });
}

function spawnBombSites(): void {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("strike-site-") || old.tag === "strike-bomb") old.remove();
  }
  const map = world.map();
  const sites = map.regions.filter((r) => r.kind === "site");
  const list =
    sites.length > 0
      ? sites.map((s, i) => ({ name: s.name || (i === 0 ? "A" : "B"), x: s.x, y: s.y }))
      : [
          { name: "A", x: map.width * 0.65, y: map.height * 0.3 },
          { name: "B", x: map.width * 0.65, y: map.height * 0.7 },
        ];
  for (const s of list) {
    world.spawnEntity({
      x: s.x,
      y: s.y,
      shape: "pad",
      tag: `strike-site-${s.name}`,
      label: `Site ${s.name}`,
      color: "#f3b63a",
      state: "open",
      radius: 2.6,
      interactable: true,
      prompt: `Plant Bomb (${s.name})`,
      interactRadius: 2.8,
      interactTime: PLANT_TIME_S,
      lightRadius: 5,
      lightIntensity: 0.45,
      everywhere: true,
    });
  }
  saveBomb({ planted: false, siteName: "", x: 0, y: 0, plantedAt: -1, entityId: -1, defused: false, detonated: false });
}

// Only attackers can plant on sites; only defenders can defuse the planted bomb
hook("interact", (p) => {
  const ent = world.entity(p.entityId);
  const who = player(p.soldierId);
  if (!ent || !who || ent.kind !== "custom") return;
  if (ent.tag.startsWith("strike-site-")) {
    if (who.team !== ATTACKER_TEAM || loadBomb().planted || match.state().phase !== "live") return null;
  } else if (ent.tag === "strike-bomb") {
    if (who.team !== DEFENDER_TEAM || !loadBomb().planted || match.state().phase !== "live") return null;
  }
});

on("entityInteract", (e) => {
  if (match.state().phase !== "live") return;
  const who = player(e.soldierId);
  if (!who || !who.alive) return;
  const bomb = loadBomb();

  // Attacker finishes planting on a site
  if (e.tag.startsWith("strike-site-") && who.team === ATTACKER_TEAM && !bomb.planted) {
    const siteName = e.tag.replace("strike-site-", "");
    for (const s of world.entities("custom")) {
      if (s.tag.startsWith("strike-site-")) s.setInteract({ interactable: false });
    }
    const planted = world.spawnEntity({
      x: who.x,
      y: who.y,
      shape: "bomb",
      tag: "strike-bomb",
      label: `Bomb · ${siteName}`,
      color: "#ff4433",
      state: "planted",
      radius: 0.4,
      interactable: true,
      prompt: "Defuse Bomb",
      interactRadius: 2.0,
      interactTime: DEFUSE_TIME_S,
      lightRadius: 6,
      lightIntensity: 0.9,
      everywhere: true,
    });
    if (!planted) return;
    saveBomb({
      planted: true,
      siteName,
      x: planted.x,
      y: planted.y,
      plantedAt: seconds(),
      entityId: planted.id,
      defused: false,
      detonated: false,
    });
    economy.pay(who, 300);
    audio.play("bell", { x: planted.x, y: planted.y, volume: 0.85 });
    announce(`Bomb planted at Site ${siteName}! (${FUSE_TIME_S}s)`);
    return;
  }

  // Defender finishes defusing the planted bomb
  if (e.tag === "strike-bomb" && who.team === DEFENDER_TEAM && bomb.planted && !bomb.defused && !bomb.detonated) {
    bomb.defused = true;
    saveBomb(bomb);
    const ent = world.entity(bomb.entityId);
    if (ent) {
      ent.setState("defused");
      ent.setColor("#3ec97a");
      ent.setInteract({ interactable: false });
    }
    economy.pay(who, 300);
    announce(`${who.name} defused the bomb! Task Force wins the round!`);
    match.setScore(DEFENDER_TEAM, match.score(DEFENDER_TEAM) + 1);
    economy.awardRound(DEFENDER_TEAM);
    match.resetRound(true);
    spawnBombSites();
  }
});

function equipPistolRound(who: ReturnType<typeof player>): void {
  if (!who || !who.alive || who.isSummon) return;
  const kit = basePistolKit(who.team);
  who.strip();
  // Give melee first so the starting pistol stays equipped in hand
  for (let i = kit.length - 1; i >= 0; i--) who.give(kit[i]!);
}

function prepareRoundFreeze(round: number): void {
  spawnBombSites();
  if (round === 1) {
    for (const p of players.all({ alive: true })) equipPistolRound(p);
  }
  // Auto-buy sensible rifles for bots if they have money
  for (const b of players.all({ alive: true, bots: true })) {
    if (b.money >= 2900) {
      const gun = b.team === ATTACKER_TEAM ? "ak47" : "m4a4";
      if (b.give(gun)) b.money = b.money - 2900;
    } else if (b.money >= 1200) {
      if (b.give("mp9")) b.money = b.money - 1200;
    }
    if (b.money >= 650 && b.armour < 100) {
      b.armour = 100;
      b.money = b.money - 650;
    }
  }
  economy.syncAll();
}

runRoundMatch({
  title: "Strike",
  scoreLimit: 13,
  maxRounds: 24,
  freezeTime: 6,
  roundTime: 115,
  endDelay: 5,
  intermission: 10,
  onFreeze: (round) => prepareRoundFreeze(round),
  onRoundStart: (round) => {
    if (world.entities("custom").every((e) => !e.tag.startsWith("strike-site-"))) prepareRoundFreeze(round);
    else economy.syncAll();
  },
  onRoundEnd: (_round, winner) => {
    economy.awardRound(winner);
  },
  onMatchEnd: () => {
    economy.resetAll();
  },
});

// Bomb fuse tick + simple tactical bot site movement (1 Hz)
every(1, () => {
  if (match.state().phase !== "live") return;
  const bomb = loadBomb();
  if (bomb.planted && !bomb.defused && !bomb.detonated) {
    const left = Math.max(0, FUSE_TIME_S - (seconds() - bomb.plantedAt));
    const ent = world.entity(bomb.entityId);
    if (ent) ent.setState(`${Math.ceil(left)}s`);
    audio.play("toggle", { x: bomb.x, y: bomb.y, volume: left <= 10 ? 0.9 : 0.45 });
    if (left <= 0) {
      bomb.detonated = true;
      saveBomb(bomb);
      world.blast(bomb.x, bomb.y, 12, 350, -1);
      announce(`Bomb detonated at Site ${bomb.siteName}! Raiders win the round!`);
      match.setScore(ATTACKER_TEAM, match.score(ATTACKER_TEAM) + 1);
      economy.awardRound(ATTACKER_TEAM);
      match.resetRound(true);
      spawnBombSites();
      return;
    }
    // Defenders rush to retake the planted bomb
    for (const b of players.all({ team: DEFENDER_TEAM, alive: true, bots: true })) {
      bot.moveTo(b.id, bomb.x, bomb.y, { sprint: true });
    }
  } else {
    const sites = world.entities("custom").filter((e) => e.tag.startsWith("strike-site-"));
    if (sites.length > 0) {
      for (const b of players.all({ alive: true, bots: true })) {
        const pick = sites[b.id % sites.length]!;
        if (b.team === ATTACKER_TEAM) bot.moveTo(b.id, pick.x, pick.y, { sprint: true });
        else bot.hold(b.id, pick.x, pick.y);
      }
    }
  }
});
