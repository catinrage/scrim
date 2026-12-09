/**
 * Scrim: Battle Royale — Last-Survivor FFA built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * Uses `runStormZone` (multi-phase shrinking safe zone with live Surface Radar rings + map decals),
 * interactive 3D loot supply crates (`world.spawnEntity({ shape: "crate", interactable: true })`),
 * registry-driven weapon drops (`items.list()`), FFA hostility, and zero mid-match respawns.
 */
import { announce, bot, dice, every, hook, items, match, math, on, player, players, rules, seconds, store, world } from "scrim";
import { runStormZone, scoreEnemyKill, useDmSpawns } from "scrim/std";

const INTERMISSION_S = Math.max(2, match.option("intermission") ?? 10);
const LOOT_CRATES = 18;

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(false);

// Free-for-all: every player is hostile to everyone else
for (const a of match.teams()) {
  for (const b of match.teams()) {
    match.setRelation(a.index, b.index, "enemy");
  }
}

useDmSpawns();

// Build a registry-driven loot table of firearms, grenades & medical items
function lootPool(): string[] {
  const pool: string[] = [];
  for (const id of items.list()) {
    const def = items.def(id);
    if (!def) continue;
    const cat = typeof def.category === "string" ? def.category : "";
    if (cat === "primary" || cat === "secondary" || cat === "grenade" || cat === "consumable") pool.push(id);
  }
  return pool.length > 0 ? pool : match.defaultKit();
}

// Start with bare starter kit so scavenging crates matters
hook("spawn", () => {
  const base = match.defaultKit();
  const starter = base.length > 1 ? [base[1]!] : base;
  return { kit: starter, protection: 2.0 };
});

// Zero respawns — last soldier standing wins
hook("respawnDelay", () => ({ delay: -1 }));

const storm = runStormZone({
  color: "#3ec8ff",
});

function spawnLootCrates(): void {
  for (const old of world.entitiesByTag("br-crate")) old.remove();
  const map = world.map();
  let placed = 0;
  for (let tries = 0; tries < LOOT_CRATES * 8 && placed < LOOT_CRATES; tries++) {
    const x = dice.range(3, map.width - 3);
    const y = dice.range(3, map.height - 3);
    if (!world.isWalkable(x, y)) continue;
    const crate = world.spawnEntity({
      x,
      y,
      shape: "crate",
      tag: "br-crate",
      label: "",
      color: "#f4b247",
      state: "sealed",
      radius: 0.55,
      height: 0.9,
      interactable: true,
      prompt: "Open Supply Crate",
      interactRadius: 2.2,
      interactTime: 0.8,
      lightRadius: 4.5,
      lightIntensity: 0.55,
      everywhere: false,
    });
    if (crate) placed++;
  }
}

function scatterAndEquipPlayers(): void {
  const map = world.map();
  const base = match.defaultKit();
  const starter = base.length > 1 ? [base[1]!] : base;
  const placed: { x: number; y: number }[] = [];
  for (const p of players.all({ alive: true })) {
    if (p.isSummon) continue;
    let bestX = p.x;
    let bestY = p.y;
    let bestDist = -1;
    for (let i = 0; i < 24; i++) {
      const cx = dice.range(3, map.width - 3);
      const cy = dice.range(3, map.height - 3);
      if (!world.isWalkable(cx, cy)) continue;
      let nearest = 9999;
      for (const o of placed) {
        const d = math.hypot(cx - o.x, cy - o.y);
        if (d < nearest) nearest = d;
      }
      if (nearest > bestDist) {
        bestDist = nearest;
        bestX = cx;
        bestY = cy;
      }
    }
    p.teleport(bestX, bestY);
    placed.push({ x: bestX, y: bestY });
    p.strip();
    for (const id of starter) p.give(id);
  }
}

function beginBrMatch(matchNum: number): void {
  const now = seconds();
  const total = players.all().filter((p) => !p.isSummon).length;
  store.set("br:state", { phase: "play", match: matchNum, endedAt: -1 });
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
    title: "Battle Royale",
    goal: `${total} Alive`,
    banner: "",
    ffa: true,
  });
  storm.reset();
  spawnLootCrates();
  scatterAndEquipPlayers();
}

if (!store.has("br:state")) beginBrMatch(1);

on("reset", () => beginBrMatch(1));

on("entityInteract", (e) => {
  if (e.tag !== "br-crate") return;
  const crate = world.entity(e.entityId);
  const opener = player(e.soldierId);
  if (!crate || !opener || !opener.alive) return;
  const pool = lootPool();
  const gun = dice.pick(pool);
  if (gun) opener.give(gun);
  opener.armour = Math.min(100, opener.armour + 50);
  opener.heal(25);
  opener.tell(`Looted ${gun ?? "supplies"} + Armour!`);
  crate.remove();
});

on("death", (e) => {
  if (match.state().phase === "play") scoreEnemyKill(e, { teamScore: false });
});

// Bots move inside the safe zone and push toward center as storm closes (1 Hz)
every(1, () => {
  if (match.state().phase !== "play") return;
  const z = storm.state();
  const living = players.all({ alive: true }).filter((p) => !p.isSummon);
  match.setState({ goal: `${living.length} Alive · Zone ${z.phase}` });
  for (const b of living) {
    if (!b.isBot) continue;
    const dist = math.hypot(b.x - z.targetX, b.y - z.targetY);
    if (dist > Math.max(4, z.targetRadius * 0.85)) {
      bot.moveTo(b.id, z.targetX, z.targetY, { sprint: true });
    }
  }
});

hook("postStep", (step) => {
  const st = match.state();
  if (st.phase === "over") {
    if (st.endedAt >= 0 && step.time - st.endedAt >= INTERMISSION_S) {
      const next = st.match + 1;
      match.clearScores();
      match.resetRound(true);
      beginBrMatch(next);
      match.emitMode("start", -1, next);
    }
    return;
  }
  if (st.phase !== "play") return;
  const all = players.all().filter((p) => !p.isSummon);
  if (all.length < 2) return;
  const alive = all.filter((p) => p.alive);
  if (alive.length <= 1) {
    const winner = alive.length === 1 ? alive[0]!.id : -1;
    if (winner >= 0) announce(`${alive[0]!.name} wins the Battle Royale!`);
    match.end(winner, "survivor");
  }
});
