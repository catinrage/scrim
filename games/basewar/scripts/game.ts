/**
 * Scrim: Base War — Lane & HQ Siege Warfare built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * Uses `world.map().placements` to place each team's Command HQ (`world.spawnEntity({ shape: "beacon" })`)
 * and Forward Control Pads (`shape: "pad"`), `runEconomy` with a custom Command Reinforcement & Gear
 * Buy Menu (`KeyB` — deploy Assault/Sniper/Heavy squads via `players.spawn`, repair HQ, buy rifles),
 * passive pad-scaled income, shield mechanics, and siege/sabotage destruction (`world.blast`).
 */
import { announce, audio, bot, every, hook, match, math, on, player, players, rules, seconds, store, tables, world } from "scrim";
import { runEconomy, scoreEnemyKill } from "scrim/std";

const HQ_MAX_HP = 1000;
const SHIELD_PAD_THRESHOLD = 2;
const PAD_CAPTURE_S = 3;
const INTERMISSION_S = Math.max(2, match.option("intermission") ?? 10);
const TEAM_COLORS = ["#f0564a", "#4a9ff0"];
const TEAM_NAMES = ["Raiders", "Task Force"];

interface PadRecord {
  index: number;
  entityId: number;
  x: number;
  y: number;
  owner: number; // -1 neutral, 0 or 1
  progress: number; // -PAD_CAPTURE_S .. +PAD_CAPTURE_S
}

interface HqRecord {
  team: number;
  entityId: number;
  x: number;
  y: number;
  hp: number;
  shielded: boolean;
}

interface BaseWarState {
  phase: "play" | "over";
  match: number;
  endedAt: number;
  hqs: HqRecord[];
  pads: PadRecord[];
}

rules.set("fogOfWar", false);
rules.set("infiniteAmmo", true);
rules.set("building", true);
rules.set("offscreenDamage", true);
match.setHud("default");
match.setDropOnDeath(false);
match.setHurry(false);

function loadBw(): BaseWarState | null {
  const raw = store.get("bw:state") as Record<string, unknown> | undefined;
  return raw ? (raw as unknown as BaseWarState) : null;
}

function saveBw(bw: BaseWarState): void {
  store.set("bw:state", {
    phase: bw.phase,
    match: bw.match,
    endedAt: bw.endedAt,
    hqs: bw.hqs.map((h) => ({ team: h.team, entityId: h.entityId, x: h.x, y: h.y, hp: h.hp, shielded: h.shielded })),
    pads: bw.pads.map((p) => ({ index: p.index, entityId: p.entityId, x: p.x, y: p.y, owner: p.owner, progress: p.progress })),
  });
  tables.set("basewar", "status", {
    phase: bw.phase,
    hqs: bw.hqs.map((h) => ({ team: h.team, hp: h.hp, maxHp: HQ_MAX_HP, shielded: h.shielded })),
    pads: bw.pads.map((p) => ({ index: p.index, owner: p.owner })),
  });
}

function deploySquadUnit(team: number, kind: "assault" | "sniper" | "heavy"): boolean {
  const bw = loadBw();
  if (!bw || bw.phase !== "play") return false;
  const aliveTeam = players.all({ team, alive: true }).length;
  if (aliveTeam >= 18) return false;
  const hq = bw.hqs.find((h) => h.team === team);
  const spawnX = hq ? hq.x : world.map().width * (team === 0 ? 0.15 : 0.85);
  const spawnY = hq ? hq.y : world.map().height * 0.5;
  const label = kind === "heavy" ? "Heavy" : kind === "sniper" ? "Marksman" : "Trooper";
  const unit = players.spawn(team, "soldier", `${TEAM_NAMES[team] ?? "Squad"} ${label}`, spawnX, spawnY);
  if (!unit) return false;
  if (kind === "heavy") {
    unit.tune({ hpMax: 180 });
    unit.hp = 180;
    unit.armour = 100;
    unit.give("p90");
  } else if (kind === "sniper") {
    unit.give("awp");
  } else {
    unit.give(team === 0 ? "ak47" : "m4a4");
  }
  return true;
}

const economy = runEconomy({
  startMoney: 600,
  maxMoney: 12000,
  killReward: 150,
  roundWinReward: 0,
  roundLossBase: 0,
  toggleKey: "KeyB",
  catalog: [
    { id: "bw-squad-assault", name: "Deploy Assault Trooper", category: "Command", price: 350, refill: true },
    { id: "bw-squad-sniper", name: "Deploy Marksman", category: "Command", price: 550, refill: true },
    { id: "bw-squad-heavy", name: "Deploy Heavy Trooper", category: "Command", price: 750, refill: true },
    { id: "bw-hq-repair", name: "Repair HQ (+200 HP)", category: "Command", price: 500, refill: true },
    { id: "bw-kevlar", name: "Kevlar Vest", category: "Gear", price: 400, armour: 100 },
    { id: "bw-heal", name: "Field Med (+60 HP)", category: "Gear", price: 300, heal: 60 },
    { id: "bw-mp9", name: "MP9", category: "Weapons", price: 700, item: "mp9" },
    { id: "bw-ak47", name: "AK-47", category: "Weapons", price: 1400, item: "ak47" },
    { id: "bw-m4a4", name: "M4A4", category: "Weapons", price: 1400, item: "m4a4" },
    { id: "bw-awp", name: "AWP", category: "Weapons", price: 2200, item: "awp" },
    { id: "bw-rpg7", name: "RPG-7 Launcher", category: "Weapons", price: 2600, item: "rpg7" },
  ],
  onBuy: (who, offer) => {
    const team = who.team;
    if (offer.id === "bw-squad-assault") {
      if (deploySquadUnit(team, "assault")) announce(`${who.name} deployed an Assault Trooper!`);
    } else if (offer.id === "bw-squad-sniper") {
      if (deploySquadUnit(team, "sniper")) announce(`${who.name} deployed a Marksman!`);
    } else if (offer.id === "bw-squad-heavy") {
      if (deploySquadUnit(team, "heavy")) announce(`${who.name} deployed a Heavy Trooper!`);
    } else if (offer.id === "bw-hq-repair") {
      const bw = loadBw();
      const hq = bw?.hqs.find((h) => h.team === team);
      if (bw && hq) {
        hq.hp = Math.min(HQ_MAX_HP, hq.hp + 200);
        saveBw(bw);
        announce(`${who.name} repaired ${TEAM_NAMES[team]} HQ (${hq.hp} HP)!`);
      }
    }
  },
});

function spawnBasesAndPads(): { hqs: HqRecord[]; pads: PadRecord[] } {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("bw-")) old.remove();
  }
  const map = world.map();
  const hqSpots = map.placements.filter((p) => p.kind === "hq");
  const padSpots = map.placements.filter((p) => p.kind === "pad");

  const hqs: HqRecord[] = [];
  for (let team = 0; team < 2; team++) {
    const matchSpot = hqSpots.find((p) => Number(p.params.team ?? -1) === team) ?? hqSpots[team];
    const fallback = map.spawns[team]?.[0] ?? {
      x: team === 0 ? map.width * 0.14 : map.width * 0.86,
      y: map.height * 0.5,
    };
    const pt = matchSpot ?? fallback;
    const ent = world.spawnEntity({
      x: pt.x,
      y: pt.y,
      shape: "beacon",
      tag: `bw-hq-${team}`,
      label: `${TEAM_NAMES[team]} HQ`,
      color: TEAM_COLORS[team]!,
      team,
      state: "SHIELDED",
      radius: 2.2,
      height: 2.0,
      interactable: true,
      prompt: `${TEAM_NAMES[team]} HQ (Repair / Sabotage)`,
      interactRadius: 3.4,
      interactTime: 2.5,
      lightRadius: 9,
      lightIntensity: 0.9,
      everywhere: true,
    });
    hqs.push({ team, entityId: ent ? ent.id : -1, x: pt.x, y: pt.y, hp: HQ_MAX_HP, shielded: true });
  }

  const pads: PadRecord[] = [];
  const chosenPads = padSpots.slice(0, 5);
  if (chosenPads.length === 0) {
    chosenPads.push(
      { kind: "pad", x: map.width * 0.5, y: map.height * 0.3, angle: 0, params: {} },
      { kind: "pad", x: map.width * 0.5, y: map.height * 0.5, angle: 0, params: {} },
      { kind: "pad", x: map.width * 0.5, y: map.height * 0.7, angle: 0, params: {} },
    );
  }
  chosenPads.forEach((p, idx) => {
    const ent = world.spawnEntity({
      x: p.x,
      y: p.y,
      shape: "pad",
      tag: `bw-pad-${idx}`,
      label: `Pad ${idx + 1}`,
      color: "#d4c39a",
      team: -1,
      state: "neutral",
      radius: 2.6,
      interactable: false,
      lightRadius: 5.5,
      lightIntensity: 0.45,
      everywhere: true,
    });
    pads.push({ index: idx, entityId: ent ? ent.id : -1, x: p.x, y: p.y, owner: -1, progress: 0 });
  });

  return { hqs, pads };
}

function beginBaseWar(matchNum: number): void {
  const now = seconds();
  const { hqs, pads } = spawnBasesAndPads();
  const bw: BaseWarState = { phase: "play", match: matchNum, endedAt: -1, hqs, pads };
  saveBw(bw);
  economy.resetAll();
  match.setState({
    phase: "play",
    match: matchNum,
    round: 0,
    startedAt: now,
    endedAt: -1,
    scoreLimit: 0,
    timeLimit: 0,
    intermission: INTERMISSION_S,
    winner: -1,
    endedBy: "",
    frozen: false,
    botsThink: true,
    hurry: false,
    title: "Base War",
    goal: "Capture Pads · Destroy Enemy HQ",
    banner: "",
    ffa: false,
  });
}

if (!loadBw()) beginBaseWar(1);
on("reset", () => beginBaseWar(1));

// Allies can field-repair a damaged HQ; enemies can sabotage it
hook("interact", (p) => {
  const ent = world.entity(p.entityId);
  const who = player(p.soldierId);
  if (!ent || !who || ent.kind !== "custom" || !ent.tag.startsWith("bw-hq-")) return;
  const bw = loadBw();
  const hq = bw?.hqs.find((h) => h.entityId === ent.id);
  if (!hq) return null;
  if (!match.enemies(who.team, hq.team) && hq.hp >= HQ_MAX_HP) return null;
});

function damageHq(bw: BaseWarState, hq: HqRecord, amount: number, attackerTeam: number): boolean {
  const actual = hq.shielded ? Math.round(amount * 0.25) : amount;
  hq.hp = Math.max(0, hq.hp - actual);
  const ent = world.entity(hq.entityId);
  if (ent) ent.setState(hq.shielded ? `SHIELD · ${hq.hp}` : `${hq.hp} HP`);
  if (hq.hp <= 0) {
    world.blast(hq.x, hq.y, 12, 400, -1);
    audio.play("bell", { x: hq.x, y: hq.y, volume: 0.95 });
    bw.phase = "over";
    bw.endedAt = seconds();
    saveBw(bw);
    match.setScore(attackerTeam, 1);
    match.setState({ banner: `${TEAM_NAMES[attackerTeam] ?? "Winners"} DESTROYED THE ENEMY HQ!` });
    match.end(attackerTeam, "hq");
    return true;
  }
  return false;
}

on("entityInteract", (e) => {
  if (!e.tag.startsWith("bw-hq-")) return;
  const bw = loadBw();
  if (!bw || bw.phase !== "play") return;
  const who = player(e.soldierId);
  const ent = world.entity(e.entityId);
  if (!who || !who.alive || !ent) return;
  const hq = bw.hqs.find((h) => h.entityId === ent.id);
  if (!hq) return;
  if (!match.enemies(who.team, hq.team)) {
    if (hq.hp < HQ_MAX_HP) {
      hq.hp = Math.min(HQ_MAX_HP, hq.hp + 120);
      ent.setState(hq.shielded ? `SHIELD · ${hq.hp}` : `${hq.hp} HP`);
      announce(`${who.name} repaired ${TEAM_NAMES[hq.team]} HQ (${hq.hp} HP)!`);
      saveBw(bw);
    }
    return;
  }
  world.blast(hq.x, hq.y, 4.5, 45, who.id);
  announce(`${who.name} sabotaged ${TEAM_NAMES[hq.team]} HQ!`);
  if (!damageHq(bw, hq, 250, who.team)) saveBw(bw);
});

on("death", (e) => {
  const bw = loadBw();
  if (!bw || bw.phase !== "play") return;
  scoreEnemyKill(e, { teamScore: false });
});

// 1 Hz: pad capture, shield state, passive income drip, HQ siege damage & lane bot AI
every(1, () => {
  const bw = loadBw();
  if (!bw) return;
  const now = seconds();
  if (bw.phase === "over") {
    if (bw.endedAt >= 0 && now - bw.endedAt >= INTERMISSION_S) {
      const nextNum = bw.match + 1;
      match.clearScores();
      match.resetRound(true);
      beginBaseWar(nextNum);
      match.emitMode("start", -1, nextNum);
    }
    return;
  }

  const alive = players.all({ alive: true });
  const padCounts = [0, 0];

  // Update Forward Control Pads
  for (const pad of bw.pads) {
    let t0 = 0;
    let t1 = 0;
    for (const p of alive) {
      if (math.hypot(p.x - pad.x, p.y - pad.y) <= 3.2) {
        if (p.team === 0) t0++;
        else if (p.team === 1) t1++;
      }
    }
    if (t0 > 0 && t1 === 0) {
      pad.progress = Math.max(-PAD_CAPTURE_S, pad.progress - 1);
      if (pad.progress <= -PAD_CAPTURE_S && pad.owner !== 0) {
        pad.owner = 0;
        const ent = world.entity(pad.entityId);
        if (ent) { ent.setColor(TEAM_COLORS[0]!); ent.setState("Raiders"); }
        announce(`Raiders captured Pad ${pad.index + 1}!`);
      }
    } else if (t1 > 0 && t0 === 0) {
      pad.progress = Math.min(PAD_CAPTURE_S, pad.progress + 1);
      if (pad.progress >= PAD_CAPTURE_S && pad.owner !== 1) {
        pad.owner = 1;
        const ent = world.entity(pad.entityId);
        if (ent) { ent.setColor(TEAM_COLORS[1]!); ent.setState("Task Force"); }
        announce(`Task Force captured Pad ${pad.index + 1}!`);
      }
    }
    if (pad.owner === 0) padCounts[0]!++;
    else if (pad.owner === 1) padCounts[1]!++;
  }

  // Update HQ shields + proximity siege damage
  for (const hq of bw.hqs) {
    const enemyTeam = hq.team === 0 ? 1 : 0;
    const wasShielded = hq.shielded;
    hq.shielded = (padCounts[enemyTeam] ?? 0) < Math.min(SHIELD_PAD_THRESHOLD, bw.pads.length);
    if (wasShielded && !hq.shielded) {
      announce(`${TEAM_NAMES[hq.team]} HQ shield is DOWN!`);
    }
    const attackersNear = alive.filter((p) => match.enemies(p.team, hq.team) && math.hypot(p.x - hq.x, p.y - hq.y) <= 5.0).length;
    if (attackersNear > 0) {
      if (damageHq(bw, hq, attackersNear * 35, enemyTeam)) return;
    } else {
      const ent = world.entity(hq.entityId);
      if (ent) ent.setState(hq.shielded ? `SHIELD · ${hq.hp}` : `${hq.hp} HP`);
    }
  }

  // Passive income drip (base $40/s + $15/s per controlled pad)
  for (const p of alive) {
    if (p.isSummon) continue;
    const drip = 40 + (padCounts[p.team] ?? 0) * 15;
    economy.pay(p, drip);
  }

  // Scoreboard displays controlled pads while HQs stand
  match.setScore(0, padCounts[0] ?? 0);
  match.setScore(1, padCounts[1] ?? 0);
  saveBw(bw);

  // Lane Bot AI: capture forward pads, then siege enemy HQ once shield drops
  for (const b of alive) {
    if (!b.isBot) continue;
    const myTeam = b.team;
    const enemyTeam = myTeam === 0 ? 1 : 0;
    const enemyHq = bw.hqs.find((h) => h.team === enemyTeam);
    if (enemyHq && !enemyHq.shielded) {
      bot.moveTo(b.id, enemyHq.x, enemyHq.y, { sprint: true });
      continue;
    }
    const targetPads = bw.pads.filter((pad) => pad.owner !== myTeam);
    if (targetPads.length > 0) {
      const pick = targetPads[b.id % targetPads.length]!;
      bot.moveTo(b.id, pick.x, pick.y, { sprint: true });
    } else if (enemyHq) {
      bot.moveTo(b.id, enemyHq.x, enemyHq.y, { sprint: true });
    }
  }
});
