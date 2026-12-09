/**
 * Scrim: Capture the Flag — first-party objective game built 100% on the public SDK ("scrim" + "scrim/std")
 * using generic scriptable 3D entities (`world.spawnEntity({ shape: "flag", ... })`), carrier attachment,
 * SyncTables, and the 100% Scrim Surface Standard HUD.
 */
import { announce, bot, every, hook, match, math, on, players, rules, seconds, store, tables, world } from "scrim";
import { runScoreMatch, scoreEnemyKill, useSandboxLoadout } from "scrim/std";

const TEAM_COLORS = ["#e04c3c", "#3f8de0", "#3ec97a", "#e8b438"] as const;
const TOUCH_DIST = 1.45;
const RETURN_AFTER_S = 20;

interface FlagRecord {
  team: number;
  entityId: number;
  homeX: number;
  homeY: number;
  state: "home" | "carried" | "dropped";
  carrierId: number;
  droppedAt: number;
}

rules.set("infiniteAmmo", false);
match.setHud("default");
match.setDropOnDeath(true);
match.setHurry(true);

useSandboxLoadout();

function findFlagHome(teamIndex: number): { x: number; y: number } {
  const map = world.map();
  const region = map.regions.find((r) => r.kind === "flag" && r.team === teamIndex);
  if (region) return { x: region.x, y: region.y };
  const spawns = map.spawns[teamIndex] ?? map.spawns[0] ?? [];
  if (spawns.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const p of spawns) {
      sx += p.x;
      sy += p.y;
    }
    return { x: sx / spawns.length, y: sy / spawns.length };
  }
  return { x: map.width * (teamIndex === 0 ? 0.25 : 0.75), y: map.height * 0.5 };
}

function loadFlags(): FlagRecord[] {
  const raw = store.get("ctf:flags");
  return Array.isArray(raw) ? (raw as unknown as FlagRecord[]) : [];
}

function saveFlags(flags: FlagRecord[]): void {
  store.set(
    "ctf:flags",
    flags.map((f) => ({
      team: f.team,
      entityId: f.entityId,
      homeX: f.homeX,
      homeY: f.homeY,
      state: f.state,
      carrierId: f.carrierId,
      droppedAt: f.droppedAt,
    })),
  );
  for (const f of flags) {
    tables.set("ctf", `flag_${f.team}`, {
      team: f.team,
      state: f.state,
      carrierId: f.carrierId,
      homeX: f.homeX,
      homeY: f.homeY,
    });
  }
}

function spawnAllFlags(): void {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("ctf-flag-")) old.remove();
  }
  const teams = match.teams();
  const flags: FlagRecord[] = [];
  for (const t of teams) {
    const home = findFlagHome(t.index);
    const color = TEAM_COLORS[t.index % TEAM_COLORS.length]!;
    const ent = world.spawnEntity({
      x: home.x,
      y: home.y,
      shape: "flag",
      tag: `ctf-flag-${t.index}`,
      label: `${t.name} Flag`,
      color,
      state: "home",
      team: t.index,
      radius: 0.45,
      height: 1.6,
      lightRadius: 5.5,
      lightIntensity: 0.65,
      everywhere: true,
    });
    if (ent) {
      flags.push({
        team: t.index,
        entityId: ent.id,
        homeX: home.x,
        homeY: home.y,
        state: "home",
        carrierId: -1,
        droppedAt: -1,
      });
    }
  }
  saveFlags(flags);
}

function returnFlagHome(f: FlagRecord): void {
  const ent = world.entity(f.entityId);
  if (ent) {
    ent.detach(f.homeX, f.homeY);
    ent.moveTo(f.homeX, f.homeY);
    ent.setState("home");
  }
  f.state = "home";
  f.carrierId = -1;
  f.droppedAt = -1;
}

function teamName(teamIndex: number): string {
  return match.teams().find((t) => t.index === teamIndex)?.name ?? `Team ${teamIndex + 1}`;
}

runScoreMatch({
  title: "Capture the Flag",
  scoreLimit: 3,
  timeLimit: 600,
  intermission: 10,
  ffa: false,
  scoreKills: false,
  onStart: () => spawnAllFlags(),
});

// Track personal K/A/D without giving team points for kills (only flag captures score for teams).
on("death", (e) => {
  if (match.state().phase === "play") scoreEnemyKill(e, { teamScore: false });
  const flags = loadFlags();
  let changed = false;
  for (const f of flags) {
    if (f.state === "carried" && f.carrierId === e.victimId) {
      const ent = world.entity(f.entityId);
      if (ent) {
        ent.detach();
        ent.setState("dropped");
      }
      f.state = "dropped";
      f.carrierId = -1;
      f.droppedAt = seconds();
      announce(`${teamName(f.team)} flag dropped!`);
      changed = true;
    }
  }
  if (changed) saveFlags(flags);
});

// Deterministic 1 Hz CTF Bot AI using the public `bot` tactical command API.
every(1, () => {
  if (match.state().phase !== "play") return;
  const flags = loadFlags();
  if (flags.length < 2) return;
  const bots = players.all({ alive: true, bots: true }).filter((b) => !b.isSummon);

  for (const b of bots) {
    const myTeam = b.team;
    const ownFlag = flags.find((f) => f.team === myTeam);
    const enemyFlag = flags.find((f) => match.enemies(myTeam, f.team));
    if (!ownFlag || !enemyFlag) continue;

    // 1. Carrying the enemy flag -> sprint straight home!
    if (enemyFlag.state === "carried" && enemyFlag.carrierId === b.id) {
      bot.moveTo(b.id, ownFlag.homeX, ownFlag.homeY, { sprint: true });
      continue;
    }
    // 2. Own flag is dropped -> recover it!
    if (ownFlag.state === "dropped") {
      const ent = world.entity(ownFlag.entityId);
      if (ent) {
        bot.moveTo(b.id, ent.x, ent.y, { sprint: true });
        continue;
      }
    }
    // 3. Friendly carrier has the enemy flag -> escort them back home!
    if (enemyFlag.state === "carried" && enemyFlag.carrierId >= 0) {
      bot.follow(b.id, enemyFlag.carrierId, 3.5);
      continue;
    }
    // 4. Split attackers vs one base defender deterministically by soldier id
    if (b.id % 3 === 0) {
      bot.hold(b.id, ownFlag.homeX, ownFlag.homeY);
    } else {
      const target = world.entity(enemyFlag.entityId);
      if (target) bot.moveTo(b.id, target.x, target.y, { sprint: true });
    }
  }
});

hook("postStep", (step) => {
  if (match.state().phase !== "play") return;
  const flags = loadFlags();
  if (flags.length === 0) return;
  const living = players.all({ alive: true }).filter((p) => !p.isSummon);
  let changed = false;

  for (const f of flags) {
    const ent = world.entity(f.entityId);
    if (!ent) continue;

    // 1. Validate carrier still alive & present
    if (f.state === "carried") {
      const carrier = living.find((p) => p.id === f.carrierId);
      if (!carrier) {
        ent.detach();
        ent.setState("dropped");
        f.state = "dropped";
        f.carrierId = -1;
        f.droppedAt = step.time;
        changed = true;
        continue;
      }
      // Check capture at carrier's own home base (while own flag is home)
      const carrierTeam = carrier.team;
      const ownFlag = flags.find((o) => o.team === carrierTeam);
      if (ownFlag && ownFlag.state === "home") {
        const distHome = math.hypot(carrier.x - ownFlag.homeX, carrier.y - ownFlag.homeY);
        if (distHome <= TOUCH_DIST) {
          match.setScore(carrier.team, match.score(carrier.team) + 1);
          announce(`${carrier.name} captured the ${teamName(f.team)} flag!`);
          returnFlagHome(f);
          changed = true;
        }
      }
      continue;
    }

    // 2. Auto-return dropped flag after timeout
    if (f.state === "dropped" && f.droppedAt >= 0 && step.time - f.droppedAt >= RETURN_AFTER_S) {
      returnFlagHome(f);
      announce(`${teamName(f.team)} flag returned!`);
      changed = true;
      continue;
    }

    // 3. Touch pickup (enemy) or instant return (teammate on dropped flag)
    for (const p of living) {
      const dist = math.hypot(p.x - ent.x, p.y - ent.y);
      if (dist > TOUCH_DIST) continue;
      if (!match.enemies(p.team, f.team)) {
        if (f.state === "dropped") {
          returnFlagHome(f);
          announce(`${p.name} returned the ${teamName(f.team)} flag!`);
          changed = true;
          break;
        }
      } else if (match.enemies(p.team, f.team)) {
        // Only carry one flag at a time
        if (flags.some((o) => o.carrierId === p.id)) continue;
        if (ent.attachTo(p.id, "back")) {
          ent.setState("carried");
          f.state = "carried";
          f.carrierId = p.id;
          f.droppedAt = -1;
          announce(`${p.name} took the ${teamName(f.team)} flag!`);
          changed = true;
          break;
        }
      }
    }
  }

  if (changed) saveFlags(flags);
});

// Deterministic 1 Hz CTF Bot AI using the public `bot` tactical command API.
every(1, () => {
  if (match.state().phase !== "play") return;
  const flags = loadFlags();
  if (flags.length < 2) return;
  const bots = players.all({ alive: true, bots: true }).filter((b) => !b.isSummon);

  for (const b of bots) {
    const myTeam = b.team;
    const ownFlag = flags.find((f) => f.team === myTeam);
    const enemyFlag = flags.find((f) => match.enemies(myTeam, f.team));
    if (!ownFlag || !enemyFlag) continue;

    // 1. Carrying the enemy flag -> sprint straight home!
    if (enemyFlag.state === "carried" && enemyFlag.carrierId === b.id) {
      bot.moveTo(b.id, ownFlag.homeX, ownFlag.homeY, { sprint: true });
      continue;
    }
    // 2. Own flag is dropped -> recover it!
    if (ownFlag.state === "dropped") {
      const ent = world.entity(ownFlag.entityId);
      if (ent) {
        bot.moveTo(b.id, ent.x, ent.y, { sprint: true });
        continue;
      }
    }
    // 3. Friendly carrier has the enemy flag -> escort them back home!
    if (enemyFlag.state === "carried" && enemyFlag.carrierId >= 0) {
      bot.follow(b.id, enemyFlag.carrierId, 3.5);
      continue;
    }
    // 4. Split attackers vs one base defender deterministically by soldier id
    if (b.id % 3 === 0) {
      bot.hold(b.id, ownFlag.homeX, ownFlag.homeY);
    } else {
      const target = world.entity(enemyFlag.entityId);
      if (target) bot.moveTo(b.id, target.x, target.y, { sprint: true });
    }
  }
});
