/**
 * Scrim Standard Library — Reusable PvE Wave Survival Kit (`runWaveSurvival`).
 *
 * Built strictly on the public `"scrim"` SDK (`players.spawn`, `bot.attack`, `match`, `hook`, `on`, `every`).
 * Powers Nightfall and any custom zombie/horde survival mode.
 */
import { bot } from "./bot";
import { announce } from "./chat";
import { dice, math, seconds } from "./core";
import { on } from "./events";
import { hook } from "./hooks";
import { match } from "./match";
import { player, players } from "./players";
import { store } from "./store";
import { every } from "./timers";
import { tables } from "./ui";
import { world } from "./world";

/** One enemy group spawned during a survival wave. */
export interface WaveEnemySpec {
  readonly actor: string;
  readonly name: string;
  readonly count: number;
  readonly weapon?: string;
  readonly hpMax?: number;
  readonly speed?: number;
  readonly reward?: number;
}

/** Configuration for `runWaveSurvival`. */
export interface WaveSurvivalConfig {
  readonly title: string;
  readonly maxWaves?: number;
  readonly prepTime?: number;
  readonly intermission?: number;
  readonly survivorTeam?: number;
  readonly enemyTeam?: number;
  readonly waves: (waveNum: number) => readonly WaveEnemySpec[];
  readonly onWaveStart?: (waveNum: number) => void;
  readonly onWaveClear?: (waveNum: number) => void;
  readonly onVictory?: () => void;
  readonly onDefeat?: () => void;
}

interface WaveState {
  phase: "prep" | "wave" | "over";
  wave: number;
  match: number;
  phaseAt: number;
  endedAt: number;
  spawnedIds: number[];
  remaining: number;
}

/**
 * Run a deterministic PvE wave-survival lifecycle:
 * prep countdown -> wave spawn -> enemies hunt survivors -> wave clear revive & bonus -> victory / defeat -> restart.
 */
export function runWaveSurvival(config: WaveSurvivalConfig): () => void {
  const maxWaves = Math.max(1, Math.round(match.option("rounds") ?? config.maxWaves ?? 10));
  const prepTime = Math.max(2, match.option("freezeTime") ?? config.prepTime ?? 8);
  const intermission = Math.max(2, match.option("intermission") ?? config.intermission ?? 10);
  const survivorTeam = config.survivorTeam ?? 0;
  const enemyTeam = config.enemyTeam ?? 1;

  const load = (): WaveState | null => {
    const raw = store.get("std:waves") as Record<string, unknown> | undefined;
    if (!raw || typeof raw.phase !== "string") return null;
    return {
      phase: raw.phase as WaveState["phase"],
      wave: Number(raw.wave ?? 1),
      match: Number(raw.match ?? 1),
      phaseAt: Number(raw.phaseAt ?? 0),
      endedAt: Number(raw.endedAt ?? -1),
      spawnedIds: Array.isArray(raw.spawnedIds) ? (raw.spawnedIds as number[]).slice() : [],
      remaining: Number(raw.remaining ?? 0),
    };
  };

  const save = (w: WaveState): void => {
    store.set("std:waves", { ...w, spawnedIds: [...w.spawnedIds] });
    tables.set("std_waves", "state", {
      phase: w.phase,
      wave: w.wave,
      maxWaves,
      remaining: w.remaining,
    });
  };

  const clearSpawned = (w: WaveState): void => {
    for (const id of w.spawnedIds) players.remove(id);
    w.spawnedIds = [];
  };

  const findEdgeSpot = (): { x: number; y: number } => {
    const map = world.map();
    const enemySpawns = map.spawns[enemyTeam];
    if (enemySpawns && enemySpawns.length > 0) {
      const pick = dice.pick(enemySpawns)!;
      return { x: pick.x, y: pick.y };
    }
    for (let i = 0; i < 24; i++) {
      const x = dice.range(2, map.width - 2);
      const y = dice.range(2, map.height - 2);
      if (world.isWalkable(x, y)) return { x, y };
    }
    return { x: map.width * 0.8, y: map.height * 0.5 };
  };

  const startPrep = (matchNum: number, waveNum: number): void => {
    const now = seconds();
    const w: WaveState = {
      phase: "prep",
      wave: waveNum,
      match: matchNum,
      phaseAt: now,
      endedAt: -1,
      spawnedIds: [],
      remaining: 0,
    };
    save(w);
    match.setState({
      phase: "prep",
      match: matchNum,
      round: waveNum,
      startedAt: now,
      endedAt: -1,
      scoreLimit: maxWaves,
      timeLimit: prepTime,
      intermission,
      winner: -1,
      endedBy: "",
      frozen: false,
      botsThink: true,
      hurry: false,
      title: config.title,
      goal: `Wave ${waveNum} / ${maxWaves}`,
      banner: "",
      ffa: false,
    });
    // Revive fallen survivors between waves
    for (const p of players.ofTeam(survivorTeam)) {
      if (!p.alive) p.respawn();
      else p.heal(40);
    }
    announce(`Wave ${waveNum} begins in ${Math.round(prepTime)}s — gear up!`);
  };

  const launchWave = (w: WaveState): void => {
    const specs = config.waves(w.wave);
    const ids: number[] = [];
    let idx = 0;
    for (const spec of specs) {
      for (let i = 0; i < spec.count; i++) {
        const spot = findEdgeSpot();
        const spawned = players.spawn(enemyTeam, spec.actor, `${spec.name} ${++idx}`, spot.x, spot.y);
        if (!spawned) continue;
        if (spec.hpMax || spec.speed) {
          spawned.tune({
            ...(spec.hpMax ? { hpMax: spec.hpMax } : {}),
            ...(spec.speed ? { speed: spec.speed } : {}),
          });
          if (spec.hpMax) spawned.hp = spec.hpMax;
        }
        if (spec.weapon) spawned.give(spec.weapon);
        if (spec.reward) spawned.data.set("std:waveReward", spec.reward);
        ids.push(spawned.id);
      }
    }
    const now = seconds();
    w.phase = "wave";
    w.phaseAt = now;
    w.spawnedIds = ids;
    w.remaining = ids.length;
    save(w);
    match.setState({
      phase: "live",
      round: w.wave,
      startedAt: now,
      timeLimit: 0,
      goal: `Wave ${w.wave} / ${maxWaves} · ${ids.length} left`,
    });
    announce(`Wave ${w.wave} — ${ids.length} hostiles incoming!`);
    config.onWaveStart?.(w.wave);
  };

  if (!load()) {
    startPrep(1, 1);
  }

  // Survivors stay down during an active wave until wave clear
  const offRespawn = hook("respawnDelay", (p) => {
    const s = player(p.soldierId);
    if (s && s.team === survivorTeam) return { delay: -1 };
    return { delay: -1 };
  });

  const offDeath = on("death", (e) => {
    const w = load();
    if (!w || w.phase !== "wave") return;
    const victim = player(e.victimId);
    if (victim && victim.team === enemyTeam) {
      const reward = Number(victim.data.get("std:waveReward") ?? 150);
      const killer = player(e.killerId);
      if (killer && killer.team === survivorTeam) {
        killer.kills = killer.kills + 1;
        if (reward > 0) killer.money = killer.money + reward;
      }
      players.remove(victim.id);
      w.spawnedIds = w.spawnedIds.filter((id) => id !== victim.id);
      w.remaining = w.spawnedIds.length;
      save(w);
      match.setState({ goal: `Wave ${w.wave} / ${maxWaves} · ${w.remaining} left` });
    }
  });

  const offReset = on("reset", () => {
    const prev = load();
    if (prev) clearSpawned(prev);
    startPrep(1, 1);
  });

  const aiTimer = every(1, () => {
    const w = load();
    if (!w || w.phase !== "wave") return;
    const survivors = players.ofTeam(survivorTeam).filter((p) => p.alive && !p.isSummon);
    if (survivors.length === 0) return;
    for (const id of w.spawnedIds) {
      const enemy = player(id);
      if (!enemy || !enemy.alive) continue;
      let nearest = survivors[0]!;
      let bestD = math.hypot(nearest.x - enemy.x, nearest.y - enemy.y);
      for (let i = 1; i < survivors.length; i++) {
        const s = survivors[i]!;
        const d = math.hypot(s.x - enemy.x, s.y - enemy.y);
        if (d < bestD) {
          bestD = d;
          nearest = s;
        }
      }
      bot.moveTo(enemy.id, nearest.x, nearest.y, { sprint: true });
      bot.attack(enemy.id, nearest.id);
    }
  });

  const offStep = hook("postStep", (step) => {
    const w = load();
    if (!w) return;
    if (w.phase === "prep") {
      if (step.time - w.phaseAt >= prepTime) launchWave(w);
      return;
    }
    if (w.phase === "wave") {
      const aliveSurvivors = players.ofTeam(survivorTeam).filter((p) => p.alive && !p.isSummon);
      if (aliveSurvivors.length === 0) {
        w.phase = "over";
        w.endedAt = step.time;
        clearSpawned(w);
        save(w);
        if (match.end(enemyTeam, "eliminated")) config.onDefeat?.();
        return;
      }
      // Prune dead/missing spawned ids
      w.spawnedIds = w.spawnedIds.filter((id) => {
        const e = player(id);
        return e !== null && e.exists && e.alive;
      });
      w.remaining = w.spawnedIds.length;
      if (w.remaining === 0) {
        match.setScore(survivorTeam, w.wave);
        config.onWaveClear?.(w.wave);
        if (w.wave >= maxWaves) {
          w.phase = "over";
          w.endedAt = step.time;
          save(w);
          if (match.end(survivorTeam, "survived")) config.onVictory?.();
        } else {
          announce(`Wave ${w.wave} cleared!`);
          startPrep(w.match, w.wave + 1);
        }
      }
      return;
    }
    if (w.phase === "over") {
      if (w.endedAt >= 0 && step.time - w.endedAt >= intermission) {
        const nextMatch = w.match + 1;
        match.clearScores();
        match.resetRound(true);
        startPrep(nextMatch, 1);
        match.emitMode("start", -1, nextMatch);
      }
    }
  });

  return () => {
    offRespawn();
    offDeath();
    offReset();
    offStep();
    aiTimer.cancel();
    const cur = load();
    if (cur) clearSpawned(cur);
    tables.clear("std_waves");
  };
}
