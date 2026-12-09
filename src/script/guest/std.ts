/**
 * Scrim Standard Library (`import { ... } from "scrim/std"`).
 *
 * Built strictly on top of the public `"scrim"` SDK with zero privileged natives.
 * Both Scrim's shipped first-party games (TDM, DM, Elimination, Sandbox) and community
 * custom games import the exact same reusable kits here.
 */
import { seconds } from "./core";
import { on, type ScrimEvents } from "./events";
import { hook } from "./hooks";
import { match } from "./match";
import { player, players } from "./players";
import { store } from "./store";
import { world } from "./world";

/** Build a standard tactical loadout honoring a player's chosen primary weapon (`player.spawnPrimary`). */
export function kitLoadout(primary?: string, base?: readonly string[]): string[] {
  const out = [...(base ?? match.defaultKit())];
  if (typeof primary === "string" && primary !== "" && out.length > 0) out[0] = primary;
  return out;
}

/** Leading side (team index or player id), its score, and whether another side ties it. */
export interface Standing {
  readonly leader: number;
  readonly score: number;
  readonly tied: boolean;
}

/** Find the leading team across `match.teams()`. */
export function teamLead(): Standing {
  const list = match.teams();
  let leader = -1;
  let score = 0;
  let tied = false;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (leader < 0 || t.score > score) {
      leader = t.index;
      score = t.score;
      tied = false;
    } else if (t.score === score) {
      tied = true;
    }
  }
  return { leader, score, tied };
}

/** Find the leading non-summon player by kills across `players.all()`. */
export function soldierLead(): Standing {
  const list = players.all();
  let leader = -1;
  let score = 0;
  let tied = false;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (p.isSummon) continue;
    if (leader < 0 || p.kills > score) {
      leader = p.id;
      score = p.kills;
      tied = false;
    } else if (p.kills === score) {
      tied = true;
    }
  }
  return { leader, score, tied };
}

/** Options for `scoreEnemyKill`. */
export interface ScoreKillOptions {
  /** Also increment the killer's team score (default true; set false for FFA/round modes). */
  readonly teamScore?: boolean;
  /** Points per kill (default 1). */
  readonly points?: number;
}

/**
 * Score a standard hostile kill from a `"death"` event:
 * ignores summons, team-switch deaths, self-kills, and friendly kills; credits killer kills,
 * optional team score, and assister assists.
 */
export function scoreEnemyKill(e: ScrimEvents["death"], opts: ScoreKillOptions = {}): boolean {
  if (e.victimKind !== "soldier" || e.switched || e.summon) return false;
  if (e.killerId < 0 || e.killerId === e.victimId) return false;
  const victim = player(e.victimId);
  const killer = player(e.killerId);
  if (!victim || !killer || !victim.exists || !killer.exists) return false;
  if (!match.enemies(killer.team, victim.team)) return false;
  const pts = opts.points ?? 1;
  killer.kills = killer.kills + pts;
  if (opts.teamScore !== false) {
    match.setScore(killer.team, match.score(killer.team) + pts);
  }
  if (typeof e.assisterId === "number" && e.assisterId >= 0 && e.assisterId !== e.killerId) {
    const helper = player(e.assisterId);
    if (helper && helper.exists && !helper.isSummon) {
      helper.assists = helper.assists + 1;
    }
  }
  return true;
}

/** Hook `spawn` so every spawning soldier receives the standard tactical loadout honoring `spawnPrimary`. */
export function useSandboxLoadout(extra: readonly string[] = []): () => void {
  return hook("spawn", (p) => {
    const who = player(p.soldierId);
    const kit = kitLoadout(who?.spawnPrimary);
    for (const id of extra) kit.push(id);
    return { kit };
  });
}

/** Hook `spawn` so every respawn picks a safe random walkable Deathmatch spot away from enemies. */
export function useDmSpawns(): () => void {
  return hook("spawn", (p) => {
    const spot = world.findDmSpawn(p.soldierId);
    if (!spot) return;
    return { x: spot.x, y: spot.y, angle: spot.angle };
  });
}

/** Configuration for `runScoreMatch` (used by TDM, DM, and custom score-limit games). */
export interface ScoreMatchConfig {
  /** Display title on the Surface HUD. */
  readonly title: string;
  /** Score target (0 = no score limit). Falls back to `match.option("scoreLimit")`. */
  readonly scoreLimit?: number;
  /** Time limit in seconds (0 = no clock limit). Falls back to `match.option("timeLimit")`. */
  readonly timeLimit?: number;
  /** Pause in seconds after match end before restarting. Falls back to `match.option("intermission")`. */
  readonly intermission?: number;
  /** True for individual FFA standings (DM); false for team standings (TDM). */
  readonly ffa?: boolean;
  /** True to automatically score hostile kills while playing (default true). */
  readonly scoreKills?: boolean;
  /** Optional custom standings evaluator (defaults to `soldierLead` when `ffa`, else `teamLead`). */
  readonly lead?: () => Standing;
  /** Optional callback fired whenever a new match starts. */
  readonly onStart?: (matchNumber: number) => void;
  /** Optional callback fired when a match ends. */
  readonly onEnd?: (winner: number, reason: string) => void;
}

const formatGoal = (scoreLimit: number, timeLimit: number): string => {
  const parts: string[] = [];
  if (scoreLimit > 0) parts.push(`First to ${scoreLimit}`);
  if (timeLimit > 0) parts.push(`${Math.round(timeLimit / 60)} min`);
  return parts.join(" · ");
};

/**
 * Run a complete score-and-time match lifecycle on the blank scripted engine:
 * live play -> score/time limit -> frozen end banner -> intermission -> score clear & full arena reset.
 */
export function runScoreMatch(config: ScoreMatchConfig): () => void {
  const ffa = config.ffa === true;
  const scoreLimit = Math.max(0, match.option("scoreLimit") ?? config.scoreLimit ?? 0);
  const timeLimit = Math.max(0, match.option("timeLimit") ?? config.timeLimit ?? 0);
  const intermission = Math.max(0, match.option("intermission") ?? config.intermission ?? 10);
  const getLead = config.lead ?? (ffa ? soldierLead : teamLead);
  const goal = formatGoal(scoreLimit, timeLimit);

  const begin = (num: number): void => {
    const now = seconds();
    match.setState({
      phase: "play",
      match: num,
      round: 0,
      startedAt: now,
      endedAt: -1,
      scoreLimit,
      timeLimit,
      intermission,
      winner: -1,
      endedBy: "",
      frozen: false,
      botsThink: true,
      title: config.title,
      goal,
      banner: "",
      ffa,
    });
    store.set("std:scoreMatch", { match: num, startedAt: now, endedAt: -1, phase: "play" });
    config.onStart?.(num);
  };

  if (!store.has("std:scoreMatch")) {
    begin(1);
  }

  const offDeath = config.scoreKills === false
    ? () => {}
    : on("death", (e) => {
        const st = match.state();
        if (st.phase !== "play") return;
        scoreEnemyKill(e, { teamScore: !ffa });
      });

  const offReset = on("reset", () => {
    begin(1);
  });

  const offStep = hook("postStep", (step) => {
    const st = match.state();
    if (st.phase === "over") {
      if (st.endedAt >= 0 && step.time - st.endedAt >= st.intermission) {
        const nextNum = st.match + 1;
        match.clearScores();
        begin(nextNum);
        match.resetRound(true);
        match.emitMode("start", -1, nextNum);
      }
      return;
    }
    if (st.phase !== "play") return;
    const lead = getLead();
    if (st.scoreLimit > 0 && lead.leader >= 0 && lead.score >= st.scoreLimit) {
      const winner = lead.tied ? -1 : lead.leader;
      if (match.end(winner, "score")) config.onEnd?.(winner, "score");
    } else if (st.timeLimit > 0 && step.time - st.startedAt >= st.timeLimit) {
      const winner = lead.tied ? -1 : lead.leader;
      if (match.end(winner, "time")) config.onEnd?.(winner, "time");
    }
  });

  return () => {
    offDeath();
    offReset();
    offStep();
  };
}

/** Configuration for `runRoundMatch` (used by Elimination and custom round-based games). */
export interface RoundMatchConfig {
  /** Display title on the Surface HUD. */
  readonly title: string;
  /** Rounds needed to win the match (default 8). */
  readonly scoreLimit?: number;
  /** Maximum rounds before match ends (default 15). */
  readonly maxRounds?: number;
  /** Pre-round freeze time in seconds (default 4). */
  readonly freezeTime?: number;
  /** Live round clock in seconds (default 90). */
  readonly roundTime?: number;
  /** Post-round celebration time in seconds (default 4). */
  readonly endDelay?: number;
  /** Match-over intermission in seconds (default 10). */
  readonly intermission?: number;
  /** Optional callbacks. */
  readonly onFreeze?: (round: number) => void;
  readonly onRoundStart?: (round: number) => void;
  readonly onRoundEnd?: (round: number, winner: number, reason: string) => void;
  readonly onMatchEnd?: (winner: number, reason: string) => void;
}

interface RoundInternal {
  phase: "freeze" | "live" | "roundOver" | "over";
  round: number;
  match: number;
  phaseAt: number;
  endedAt: number;
  roundWinner: number;
  roundReason: string;
}

/**
 * Run a complete round-based elimination lifecycle on the blank scripted engine:
 * freeze (standby) -> live (no mid-round respawn, wipeout or clock win) -> roundOver -> next round -> match end -> intermission.
 */
export function runRoundMatch(config: RoundMatchConfig): () => void {
  const scoreLimit = Math.max(1, Math.round(match.option("scoreLimit") ?? config.scoreLimit ?? 8));
  const maxRounds = Math.max(scoreLimit, Math.round(match.option("rounds") ?? config.maxRounds ?? 15));
  const freezeTime = Math.max(0, match.option("freezeTime") ?? config.freezeTime ?? 4);
  const roundTime = Math.max(1, match.option("roundTime") ?? config.roundTime ?? 90);
  const endDelay = Math.max(0, match.option("endDelay") ?? config.endDelay ?? 4);
  const intermission = Math.max(0, match.option("intermission") ?? config.intermission ?? 10);
  const goal = `First to ${scoreLimit}`;

  const save = (r: RoundInternal): void => {
    store.set("std:roundMatch", {
      phase: r.phase,
      round: r.round,
      match: r.match,
      phaseAt: r.phaseAt,
      endedAt: r.endedAt,
      roundWinner: r.roundWinner,
      roundReason: r.roundReason,
    });
  };

  const load = (): RoundInternal | null => {
    const raw = store.get("std:roundMatch") as Record<string, unknown> | undefined;
    if (!raw || typeof raw.phase !== "string") return null;
    return {
      phase: raw.phase as RoundInternal["phase"],
      round: Number(raw.round ?? 1),
      match: Number(raw.match ?? 1),
      phaseAt: Number(raw.phaseAt ?? 0),
      endedAt: Number(raw.endedAt ?? -1),
      roundWinner: Number(raw.roundWinner ?? -1),
      roundReason: String(raw.roundReason ?? ""),
    };
  };

  const setAllStandBy = (onFlag: boolean): void => {
    for (const p of players.all({ alive: true })) {
      p.standBy(onFlag);
    }
  };

  const startFreeze = (matchNum: number, roundNum: number, resetWorld: boolean): void => {
    const now = seconds();
    const r: RoundInternal = {
      phase: freezeTime > 0 ? "freeze" : "live",
      round: roundNum,
      match: matchNum,
      phaseAt: now,
      endedAt: -1,
      roundWinner: -1,
      roundReason: "",
    };
    save(r);
    match.setState({
      phase: r.phase,
      match: matchNum,
      round: roundNum,
      startedAt: now,
      endedAt: -1,
      scoreLimit,
      timeLimit: r.phase === "freeze" ? freezeTime : roundTime,
      intermission,
      winner: -1,
      endedBy: "",
      frozen: false,
      botsThink: r.phase === "live",
      hurry: false,
      title: config.title,
      goal,
      banner: "",
      ffa: false,
    });
    if (resetWorld) match.resetRound(true);
    setAllStandBy(r.phase === "freeze");
    if (r.phase === "freeze") config.onFreeze?.(roundNum);
    else config.onRoundStart?.(roundNum);
  };

  const goLive = (r: RoundInternal, now: number): void => {
    r.phase = "live";
    r.phaseAt = now;
    save(r);
    setAllStandBy(false);
    match.setState({
      phase: "live",
      startedAt: now,
      timeLimit: roundTime,
      botsThink: true,
      banner: "",
    });
    config.onRoundStart?.(r.round);
  };

  const finishRound = (r: RoundInternal, now: number, winner: number, reason: string): void => {
    r.phase = "roundOver";
    r.phaseAt = now;
    r.roundWinner = winner;
    r.roundReason = reason;
    save(r);
    if (winner >= 0) match.setScore(winner, match.score(winner) + 1);
    const teams = match.teams();
    const winnerName = winner >= 0 ? (teams.find((t) => t.index === winner)?.name ?? `Team ${winner + 1}`) : "Draw";
    match.setState({
      phase: "roundOver",
      startedAt: now,
      timeLimit: endDelay,
      banner: winner >= 0 ? `${winnerName} take Round ${r.round}` : `Round ${r.round} drawn`,
    });
    match.emitMode("round", winner, r.round);
    config.onRoundEnd?.(r.round, winner, reason);
  };

  const evaluateElimination = (): { done: boolean; winner: number } => {
    const teams = match.teams();
    const aliveTeams: number[] = [];
    for (const t of teams) {
      if (players.all({ team: t.index, alive: true }).some((p) => !p.isSummon)) {
        aliveTeams.push(t.index);
      }
    }
    if (teams.length <= 1) return { done: false, winner: -1 };
    if (aliveTeams.length === 1) return { done: true, winner: aliveTeams[0]! };
    if (aliveTeams.length === 0) return { done: true, winner: -1 };
    return { done: false, winner: -1 };
  };

  const evaluateTimeWinner = (): number => {
    const teams = match.teams();
    let bestTeam = -1;
    let bestAlive = -1;
    let tied = false;
    for (const t of teams) {
      const alive = players.all({ team: t.index, alive: true }).filter((p) => !p.isSummon).length;
      if (alive > bestAlive) {
        bestAlive = alive;
        bestTeam = t.index;
        tied = false;
      } else if (alive === bestAlive) {
        tied = true;
      }
    }
    return tied ? -1 : bestTeam;
  };

  if (!load()) {
    startFreeze(1, 1, false);
  }

  // No mid-round respawns — next round brings everyone back.
  const offRespawn = hook("respawnDelay", () => ({ delay: -1 }));

  const offSpawn = hook("spawn", (p) => {
    const r = load();
    if (r?.phase === "freeze") {
      // Ensure late joiners during freeze enter standby on next step.
      const who = player(p.soldierId);
      if (who && who.exists) who.standBy(true);
    }
  });

  const offDeath = on("death", (e) => {
    const r = load();
    if (!r || r.phase !== "live") return;
    scoreEnemyKill(e, { teamScore: false });
  });

  const offReset = on("reset", () => {
    startFreeze(1, 1, false);
  });

  const offStep = hook("postStep", (step) => {
    const r = load();
    if (!r) return;
    if (r.phase === "freeze") {
      if (step.time - r.phaseAt >= freezeTime) {
        goLive(r, step.time);
      }
      return;
    }
    if (r.phase === "live") {
      const elim = evaluateElimination();
      if (elim.done) {
        finishRound(r, step.time, elim.winner, "elimination");
        return;
      }
      if (step.time - r.phaseAt >= roundTime) {
        finishRound(r, step.time, evaluateTimeWinner(), "time");
      }
      return;
    }
    if (r.phase === "roundOver") {
      if (step.time - r.phaseAt < endDelay) return;
      const lead = teamLead();
      const reachedScore = lead.leader >= 0 && lead.score >= scoreLimit;
      const reachedRounds = r.round >= maxRounds;
      if (reachedScore || reachedRounds) {
        const winner = lead.tied ? -1 : lead.leader;
        const reason = reachedScore ? "score" : "rounds";
        r.phase = "over";
        r.endedAt = step.time;
        save(r);
        if (match.end(winner, reason)) config.onMatchEnd?.(winner, reason);
      } else {
        startFreeze(r.match, r.round + 1, true);
      }
      return;
    }
    if (r.phase === "over") {
      if (r.endedAt >= 0 && step.time - r.endedAt >= intermission) {
        const nextMatchNum = r.match + 1;
        match.clearScores();
        startFreeze(nextMatchNum, 1, true);
        match.emitMode("start", -1, nextMatchNum);
      }
    }
  });

  return () => {
    offRespawn();
    offSpawn();
    offDeath();
    offReset();
    offStep();
  };
}

export { defaultShopCatalog, runEconomy, type EconomyConfig, type EconomyHandle, type ShopOffer } from "./std-economy";
export { runStormZone, type StormPhase, type StormZoneConfig, type StormZoneHandle, type StormZoneSnapshot } from "./std-storm";
export { runWaveSurvival, type WaveEnemySpec, type WaveSurvivalConfig } from "./std-waves";
