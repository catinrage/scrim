/**
 * Shadow Ops — Stealth Infiltration showcase package ("scrim" v1.19 + "scrim/std" + Scrim Surface UI).
 *
 * Showcases real-world Scrim modding:
 * - Silent melee backstab takedown (`beforeDamage` rear-arc facing check with `math.cos`/`math.sin`)
 * - Crouch silence & suppressed audio (`beforeFootstep`, `beforeNoise`, alert state machine)
 * - Patrolling & investigating AI guards (`bot.moveTo`, `bot.hold`, `bot.setRole`)
 * - Interactive 3D Intel Terminals & Extraction Pad (`world.spawnEntity`, `attachTo`, `entityInteract`)
 * - Sandboxed Scrim Surface stealth HUD replicated via `tables.set("shadow_ops", ...)` and `ui.broadcast`
 */
import {
  announce,
  audio,
  bot,
  dice,
  every,
  graphics,
  hook,
  match,
  math,
  on,
  player,
  players,
  rules,
  seconds,
  store,
  tables,
  ui,
  vfx,
  world,
  type Json,
  type Player,
} from "scrim";
import { scoreEnemyKill } from "scrim/std";

const SHADOW_TEAM = 0;
const GUARD_TEAM = 1;

const INTEL_GOAL = Math.max(1, Math.round(match.option("intelGoal") ?? 2));
const ROUND_TIME_S = Math.max(30, Math.round(match.option("roundTime") ?? 240));
const INTERMISSION_S = Math.max(2, Math.round(match.option("intermission") ?? 8));

const MELEE_WEAPONS = new Set(["knife", "machete"]);
const SUPPRESSED_WEAPONS = new Set(["usp-s", "mp5sd"]);
const BACKSTAB_DOT_THRESHOLD = -0.35; // ~140 deg rear arc behind target facing vector
const BACKSTAB_LETHAL_DAMAGE = 250;

type AlertLevel = "hidden" | "suspicious" | "compromised";

interface TakedownEntry {
  readonly id: number;
  readonly killer: string;
  readonly victim: string;
  readonly weapon: string;
  readonly silent: boolean;
  readonly at: number;
}

interface ShadowOpsState {
  phase: "play" | "over";
  matchNum: number;
  startedAt: number;
  endedAt: number;
  secured: number;
  takedowns: number;
  alert: AlertLevel;
  alertUntil: number;
  noiseLevel: number;
  lastAlertX: number;
  lastAlertY: number;
  lastAlertReason: string;
}

rules.set("infiniteAmmo", false);
rules.set("fogOfWar", true);
rules.set("spawnProtection", 0);
match.setDropOnDeath(false);
match.setHurry(false);

graphics.setAtmosphere({
  fogColor: "#08101c",
  fogDensity: 0.22,
  ambientTint: "#17253d",
  sunTint: "#344b72",
});

// Subtle emerald smoke puff for silent melee backstab takedowns
vfx.define("shadow-takedown", {
  layers: [
    {
      kind: "particles",
      count: 16,
      shape: "smoke",
      speed: [0.8, 3.2],
      gravity: 0.5,
      drag: 3.4,
      life: [0.22, 0.55],
      sizeStart: 0.22,
      sizeEnd: 0.04,
      colorStart: "#26e6a8",
      colorEnd: "#0d2624",
      emissive: 1.8,
      z: 0.9,
    },
    { kind: "light", color: "#26e6a8", radius: 5.5, intensity: 2.2, duration: 0.22, z: 1.0 },
  ],
});

const takedownFeed: TakedownEntry[] = [];
let takedownSeq = 0;
let pendingBackstab: { readonly attackerId: number; readonly targetId: number; readonly weapon: string; readonly at: number } | null = null;
const guardWaypointIdx = new Map<number, number>();
let patrolWaypoints: { readonly x: number; readonly y: number; readonly angle: number }[] = [];

function kitFor(team: number): string[] {
  if (team === SHADOW_TEAM) return ["knife", "usp-s", "mp5sd", "smoke", "duty-flashlight"];
  return ["usp-s", "duty-flashlight", "knife"];
}

function equipSoldier(who: Player | null): void {
  if (!who || !who.alive || who.isSummon) return;
  who.protection = 0;
  who.strip();
  for (const item of kitFor(who.team)) who.give(item);
}

function loadState(): ShadowOpsState {
  const raw = store.get("shadow_ops:state") as Record<string, unknown> | undefined;
  if (!raw) {
    return {
      phase: "play",
      matchNum: 1,
      startedAt: seconds(),
      endedAt: -1,
      secured: 0,
      takedowns: 0,
      alert: "hidden",
      alertUntil: 0,
      noiseLevel: 0,
      lastAlertX: 0,
      lastAlertY: 0,
      lastAlertReason: "",
    };
  }
  return raw as unknown as ShadowOpsState;
}

function syncTables(st: ShadowOpsState): void {
  const carrying = world
    .entities("custom")
    .some((e) => e.tag.startsWith("shadow-intel-") && e.carrier >= 0);
  const guardsAlive = players.alive(GUARD_TEAM).length;
  const agentsAlive = players.alive(SHADOW_TEAM).length;
  const timeLeft = Math.max(0, Math.ceil(ROUND_TIME_S - (seconds() - st.startedAt)));

  tables.set("shadow_ops", "status", {
    phase: st.phase,
    alert: st.alert,
    alertRemaining: Math.max(0, Math.round((st.alertUntil - seconds()) * 10) / 10),
    noiseLevel: Math.round(st.noiseLevel),
    secured: st.secured,
    goal: INTEL_GOAL,
    carrying,
    takedowns: st.takedowns,
    guardsAlive,
    agentsAlive,
    timeLeft,
    reason: st.lastAlertReason,
  });
  tables.set("shadow_ops", "feed", takedownFeed as unknown as Json);
}

function saveState(st: ShadowOpsState): void {
  store.set("shadow_ops:state", { ...st });
  syncTables(st);
}

function setAlert(next: AlertLevel, x: number, y: number, reason: string, noiseBump: number): void {
  const st = loadState();
  if (st.phase !== "play") return;
  const now = seconds();
  const rank: Record<AlertLevel, number> = { hidden: 0, suspicious: 1, compromised: 2 };
  const escalated = rank[next] > rank[st.alert];
  if (rank[next] >= rank[st.alert]) {
    st.alert = next;
    st.alertUntil = now + (next === "compromised" ? 16 : 8);
    st.lastAlertX = x;
    st.lastAlertY = y;
    st.lastAlertReason = reason;
  }
  st.noiseLevel = Math.min(100, st.noiseLevel + noiseBump);
  saveState(st);

  if (escalated) {
    if (next === "compromised") {
      audio.play("bell", { x, y, volume: 0.75 });
      graphics.flash("#ff4444", 0.22, 0.28);
      announce(`COMPROMISED — ${reason}!`);
      match.setState({ hurry: true, goal: `COMPROMISED · ${st.secured}/${INTEL_GOAL} Intel` });
    } else {
      announce(`SUSPICIOUS — ${reason}`);
    }
  }

  // Dispatch nearby Iron Watch bots to investigate or converge
  const guards = players
    .alive(GUARD_TEAM)
    .filter((g) => g.isBot)
    .sort((a, b) => math.hypot(a.x - x, a.y - y) - math.hypot(b.x - x, b.y - y));
  const dispatchCount = next === "compromised" ? guards.length : Math.min(2, guards.length);
  for (let i = 0; i < dispatchCount; i++) {
    const g = guards[i]!;
    bot.moveTo(g.id, x, y, { sprint: next === "compromised" });
  }
}

function spawnObjectives(): void {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("shadow-")) old.remove();
  }
  const map = world.map();
  const intelSpots = map.placements.filter((p) => p.kind === "safe" || p.kind === "loot");
  const extractSpots = map.placements.filter((p) => p.kind === "extraction");

  const chosen: { x: number; y: number }[] = [];
  for (const p of intelSpots) {
    if (chosen.length >= 3) break;
    if (world.isWalkable(p.x, p.y)) chosen.push({ x: p.x, y: p.y });
  }
  for (let tries = 0; tries < 40 && chosen.length < 3; tries++) {
    const x = dice.range(map.width * 0.3, map.width * 0.85);
    const y = dice.range(map.height * 0.2, map.height * 0.8);
    if (world.isWalkable(x, y)) chosen.push({ x, y });
  }
  chosen.forEach((pt, idx) => {
    world.spawnEntity({
      x: pt.x,
      y: pt.y,
      shape: "crate",
      tag: `shadow-intel-${idx}`,
      label: `Intel Core ${idx + 1}`,
      color: "#26e6a8",
      state: "locked",
      radius: 0.52,
      height: 0.9,
      interactable: true,
      prompt: "Hack & Grab Intel Core",
      interactRadius: 2.3,
      interactTime: 1.6,
      lightRadius: 5.0,
      lightIntensity: 0.7,
      everywhere: true,
    });
  });

  const ext = extractSpots[0] ?? map.spawns[SHADOW_TEAM]?.[0] ?? { x: 4, y: 4 };
  world.spawnEntity({
    x: ext.x,
    y: ext.y,
    shape: "pad",
    tag: "shadow-extract",
    label: "Exfil Pad",
    color: "#26e6a8",
    state: "ready",
    radius: 3.0,
    interactable: false,
    lightRadius: 6.5,
    lightIntensity: 0.65,
    everywhere: true,
  });

  const posts = map.placements.filter((p) => p.kind === "guard-post" && world.isWalkable(p.x, p.y));
  patrolWaypoints =
    posts.length > 0
      ? posts.map((p, i) => ({ x: p.x, y: p.y, angle: (i * 1.57) % 6.28 }))
      : chosen.map((c, i) => ({ x: c.x, y: c.y, angle: i * 2.1 }));

  const guards = players.alive(GUARD_TEAM);
  guards.forEach((g, idx) => {
    const post = patrolWaypoints[idx % Math.max(1, patrolWaypoints.length)];
    if (post && world.isWalkable(post.x, post.y)) {
      g.teleport(post.x, post.y);
      guardWaypointIdx.set(g.id, idx % patrolWaypoints.length);
      if (g.isBot) {
        bot.setRole(g.id, "defend");
        bot.hold(g.id, post.x, post.y, post.angle);
      }
    }
  });
}

function beginOp(matchNum: number): void {
  takedownFeed.length = 0;
  guardWaypointIdx.clear();
  const now = seconds();
  const st: ShadowOpsState = {
    phase: "play",
    matchNum,
    startedAt: now,
    endedAt: -1,
    secured: 0,
    takedowns: 0,
    alert: "hidden",
    alertUntil: 0,
    noiseLevel: 0,
    lastAlertX: 0,
    lastAlertY: 0,
    lastAlertReason: "",
  };
  match.setScore(SHADOW_TEAM, 0);
  match.setScore(GUARD_TEAM, 0);
  match.setState({
    phase: "play",
    match: matchNum,
    round: 0,
    startedAt: now,
    endedAt: -1,
    scoreLimit: INTEL_GOAL,
    timeLimit: ROUND_TIME_S,
    intermission: INTERMISSION_S,
    winner: -1,
    endedBy: "",
    frozen: false,
    botsThink: true,
    hurry: false,
    title: "Shadow Ops",
    goal: `Extract ${INTEL_GOAL} Intel Cores`,
    banner: "",
    ffa: false,
  });
  for (const p of players.alive()) equipSoldier(p);
  spawnObjectives();
  saveState(st);
}

function finishOp(winner: number, reason: string, banner: string): void {
  const st = loadState();
  if (st.phase === "over") return;
  st.phase = "over";
  st.endedAt = seconds();
  saveState(st);
  match.setState({
    phase: "over",
    endedAt: st.endedAt,
    winner,
    endedBy: reason,
    frozen: true,
    botsThink: false,
    hurry: false,
    banner,
  });
  announce(banner);
}

hook("beforeSpawnFinalize", (p) => ({
  kit: kitFor(p.team),
  protection: 0,
}));

hook("beforeRespawnDelay", () => ({ delay: -1 }));

// Crouched Shadow Cell infiltrators move silently
hook("beforeFootstep", (p) => {
  const who = player(p.soldierId);
  if (who && who.team === SHADOW_TEAM && who.crouch >= 0.5) return null;
});

// Suppressed gunfire stays quiet; loud noises near Iron Watch raise suspicion/compromise
hook("beforeNoise", (p) => {
  if (SUPPRESSED_WEAPONS.has(p.source)) {
    const by = player(p.by);
    if (by && by.team === SHADOW_TEAM) {
      const nearbyGuard = players.near(p.x, p.y, 11, { team: GUARD_TEAM, alive: true })[0];
      if (nearbyGuard) setAlert("suspicious", p.x, p.y, "Suppressed fire nearby", 22);
    }
    return { reach: p.reach * 0.45, loud: p.loud * 0.45 };
  }
  const by = player(p.by);
  if (by && by.team === SHADOW_TEAM && p.loud >= 0.5) {
    const closeGuard = players.near(p.x, p.y, 16, { team: GUARD_TEAM, alive: true })[0];
    setAlert(closeGuard ? "compromised" : "suspicious", p.x, p.y, closeGuard ? "Loud gunfire detected" : "Suspicious noise", closeGuard ? 65 : 35);
  }
});

// Silent melee backstab takedown: pure beforeDamage intervention detecting rear-arc knife/machete blows.
// Side effects (takedown feed, SyncTables, audio, VFX, UI broadcast) run cleanly in `on("hit")` once the hit lands.
hook("beforeDamage", (p) => {
  if (!MELEE_WEAPONS.has(p.source) && p.damageType !== "melee") return;
  const attacker = player(p.attackerId);
  const target = player(p.targetId);
  if (!attacker || !target || !attacker.alive || !target.alive) return;
  if (!match.enemies(attacker.team, target.team)) return;

  const dx = attacker.x - target.x;
  const dy = attacker.y - target.y;
  const dist = math.hypot(dx, dy);
  if (dist < 0.001) return;

  // Negative dot product with target's forward aim vector means attacker is behind the target
  const facingDot = (dx / dist) * math.cos(target.aim) + (dy / dist) * math.sin(target.aim);
  if (facingDot >= BACKSTAB_DOT_THRESHOLD) return;

  pendingBackstab = {
    attackerId: attacker.id,
    targetId: target.id,
    weapon: p.source || "knife",
    at: seconds(),
  };

  return { damage: Math.max(p.damage * 4, BACKSTAB_LETHAL_DAMAGE) };
});

// Only Shadow Cell can hack locked intel; guards can secure dropped intel
hook("beforeInteract", (p) => {
  const ent = world.entity(p.entityId);
  const who = player(p.soldierId);
  if (!ent || !who || ent.kind !== "custom" || !ent.tag.startsWith("shadow-intel-")) return;
  if (ent.carrier >= 0) return null;
  if (who.team === GUARD_TEAM && ent.state !== "dropped") return null;
});

on("entityInteract", (e) => {
  if (!e.tag.startsWith("shadow-intel-")) return;
  const st = loadState();
  if (st.phase !== "play") return;
  const core = world.entity(e.entityId);
  const who = player(e.soldierId);
  if (!core || !who || !who.alive || core.carrier >= 0) return;

  if (who.team === SHADOW_TEAM) {
    const alreadyCarrying = world
      .entities("custom")
      .some((c) => c.tag.startsWith("shadow-intel-") && c.carrier === who.id);
    if (alreadyCarrying) {
      who.tell("Already carrying an Intel Core — reach the Exfil Pad first.");
      return;
    }
    core.attachTo(who.id, "back");
    core.setState("carried");
    core.setInteract({ interactable: false });
    audio.play("pickup", { x: who.x, y: who.y, to: who.id, volume: 0.7 });
    announce(`${who.name} acquired an Intel Core — extract to Exfil Pad!`);
    setAlert("suspicious", who.x, who.y, "Intel terminal accessed", 30);
  } else if (who.team === GUARD_TEAM && core.state === "dropped") {
    core.setState("locked");
    core.setInteract({ interactable: true, prompt: "Hack & Grab Intel Core", time: 1.6 });
    announce(`${who.name} re-locked dropped Intel Core.`);
    syncTables(st);
  }
});

on("hit", (e) => {
  const st = loadState();
  if (st.phase !== "play") return;
  const isSilentBackstab =
    pendingBackstab !== null &&
    pendingBackstab.targetId === e.targetId &&
    pendingBackstab.attackerId === e.attackerId &&
    Math.abs(seconds() - pendingBackstab.at) < 0.08;
  if (isSilentBackstab && pendingBackstab) {
    const weapon = pendingBackstab.weapon;
    pendingBackstab = null;
    const attacker = player(e.attackerId);
    const victim = player(e.targetId);
    st.takedowns++;
    takedownSeq++;
    const entry: TakedownEntry = {
      id: takedownSeq,
      killer: attacker?.name ?? "Agent",
      victim: victim?.name ?? "Guard",
      weapon,
      silent: true,
      at: seconds(),
    };
    takedownFeed.unshift(entry);
    if (takedownFeed.length > 6) takedownFeed.length = 6;
    saveState(st);
    attacker?.centerPrint("SILENT TAKEDOWN");
    if (attacker) audio.play("pickup", { x: e.x, y: e.y, to: attacker.id, volume: 0.65 });
    vfx.emit("shadow-takedown", { x: e.x, y: e.y, z: 0.9, scale: 0.9 });
    ui.broadcast("takedown", {
      id: entry.id,
      killer: entry.killer,
      victim: entry.victim,
      weapon: entry.weapon,
      silent: true,
      count: st.takedowns,
    });
    return;
  }
  if (e.damage >= 5) {
    setAlert("compromised", e.x, e.y, "Guard engaged in combat", 55);
  }
});

on("death", (e) => {
  const st = loadState();
  if (st.phase !== "play") return;
  scoreEnemyKill(e, { teamScore: false });
  for (const core of world.entities("custom")) {
    if (!core.tag.startsWith("shadow-intel-") || core.carrier >= 0) continue;
    if (core.state === "carried") {
      core.setState("dropped");
      core.setInteract({ interactable: true, prompt: "Grab / Lock Intel Core", time: 1.0 });
    }
  }
  syncTables(st);
});

// 0.5s heartbeat: extraction check, win conditions, alert/noise decay, and intermission reset
every(0.5, () => {
  const st = loadState();
  const now = seconds();

  if (st.phase === "over") {
    if (now - st.endedAt >= INTERMISSION_S) {
      match.resetRound(true);
      beginOp(st.matchNum + 1);
    }
    return;
  }

  // Noise meter & alert state decay when undetected
  if (st.noiseLevel > 0) st.noiseLevel = Math.max(0, st.noiseLevel - 6);
  if (st.alert !== "hidden" && now >= st.alertUntil) {
    st.alert = st.alert === "compromised" ? "suspicious" : "hidden";
    if (st.alert === "suspicious") {
      st.alertUntil = now + 6;
      st.lastAlertReason = "Guards sweeping perimeter";
    } else {
      st.lastAlertReason = "";
      match.setState({ hurry: false, goal: `Extract ${INTEL_GOAL} Intel Cores` });
    }
  }

  // Check extraction pad delivery
  const pad = world.entitiesByTag("shadow-extract")[0];
  if (pad) {
    for (const core of world.entities("custom")) {
      if (!core.tag.startsWith("shadow-intel-") || core.carrier < 0) continue;
      const carrier = player(core.carrier);
      if (!carrier || !carrier.alive) continue;
      if (math.hypot(carrier.x - pad.x, carrier.y - pad.y) <= 3.1) {
        core.remove();
        st.secured++;
        match.setScore(SHADOW_TEAM, st.secured);
        audio.play("pickup", { x: pad.x, y: pad.y, volume: 0.85 });
        announce(`Intel Core secured (${st.secured}/${INTEL_GOAL})!`);
        ui.broadcast("intel_secured", { secured: st.secured, goal: INTEL_GOAL, by: carrier.name });
      }
    }
  }

  saveState(st);

  if (st.secured >= INTEL_GOAL) {
    finishOp(SHADOW_TEAM, "intel-extracted", "SHADOW CELL WINS — INTEL EXTRACTED");
    return;
  }
  const agentsAlive = players.alive(SHADOW_TEAM).length;
  const guardsAlive = players.alive(GUARD_TEAM).length;
  if (players.count({ team: SHADOW_TEAM }) > 0 && agentsAlive === 0) {
    finishOp(GUARD_TEAM, "agents-eliminated", "IRON WATCH WINS — INFILTRATION STOPPED");
    return;
  }
  if (players.count({ team: GUARD_TEAM }) > 0 && guardsAlive === 0) {
    finishOp(SHADOW_TEAM, "guards-cleared", "SHADOW CELL WINS — SECTOR CLEARED");
    return;
  }
  if (now - st.startedAt >= ROUND_TIME_S) {
    finishOp(GUARD_TEAM, "time-expired", "IRON WATCH WINS — EXFIL WINDOW CLOSED");
  }
});

// Calm guard patrol cycle while alert is "hidden"
every(3.0, () => {
  const st = loadState();
  if (st.phase !== "play" || st.alert !== "hidden" || patrolWaypoints.length === 0) return;
  for (const g of players.alive(GUARD_TEAM)) {
    if (!g.isBot) continue;
    const nextIdx = ((guardWaypointIdx.get(g.id) ?? g.id) + 1) % patrolWaypoints.length;
    guardWaypointIdx.set(g.id, nextIdx);
    const wp = patrolWaypoints[nextIdx]!;
    bot.setRole(g.id, "defend");
    bot.moveTo(g.id, wp.x, wp.y, { sprint: false });
  }
});

if (!store.has("shadow_ops:state")) beginOp(1);
on("reset", () => beginOp(1));
