/**
 * The blank scripted game mode (`SCRIPTED_MODE = "scripted"`): Scrim's mode-agnostic platform runtime.
 *
 * Contains zero hardcoded scoring, win conditions, timers, or round rules — every gameplay rule lives in the
 * server-side SDK script ("scrim" and "scrim/std"). Both first-party games and community custom games run
 * on this exact same runtime with identical capabilities.
 *
 * State kept in `state.mode.state` is plain deterministic JSON so snapshots, delta replication, client HUDs
 * (Scrim Surface `std/hud` or custom `ui/`), results screens, and replays all agree automatically.
 */
import { SANDBOX_KIT } from "../content/kits";
import { SANDBOX_TEAMS } from "../content/teams";
import { kitLoadout } from "../items/inventory";
import { spawnInTurn } from "../respawn";
import type { GameModeDef, ModeOptions, ModeState } from "./mode-registry";
import { flingGun, rulesDelay } from "./mode-sandbox";

export const SCRIPTED_MODE = "scripted";

/** HUD presentation mode requested by the game/script. */
export type ScriptedHudMode = "default" | "replace" | "overlay" | "none";

/** Plain JSON state for a blank scripted game (`state.mode.state`). Every field is always present. */
export type ScriptedModeState = {
  /** Match or round phase ("play", "freeze", "live", "over", "end", or any custom string). */
  phase: string;
  /** Matches played since sim start (1 = first). */
  match: number;
  /** Round number (0 = non-round game, 1+ = round-based game). */
  round: number;
  /** Sim time (s) when the current match or phase began. */
  startedAt: number;
  /** Sim time (s) when the match ended (-1 while running). */
  endedAt: number;
  /** Optional score target displayed on HUD (0 = none). */
  scoreLimit: number;
  /** Optional time limit in seconds displayed on HUD (0 = none). */
  timeLimit: number;
  /** Pause in seconds between matches. */
  intermission: number;
  /** Winner team index or soldier id (-1 while running or draw). */
  winner: number;
  /** How the match ended ("score", "time", "elimination", "script", or ""). */
  endedBy: string;
  /** True freezes movement, firing, and bots (e.g. match over). */
  frozen: boolean;
  /** False pauses bot AI thinking without freezing players (e.g. round freeze). */
  botsThink: boolean;
  /** True flings the held weapon on death (classic tactical drop). */
  dropOnDeath: boolean;
  /** True lets dead players press Space to skip remaining respawn wait. */
  hurry: boolean;
  /** HUD mode: "default" (Surface std/hud), "replace" (package ui/ replaces std/hud), "overlay", or "none". */
  hudMode: ScriptedHudMode;
  /** Optional list of std/hud sections to hide (e.g. ["radar", "arms", "killfeed"]). */
  hudHide: string[];
  /** True shows Scrim's zero-latency cursor crosshair. */
  crosshair: boolean;
  /** Optional HUD title override (empty string falls back to package/mode name). */
  title: string;
  /** Optional HUD goal subtitle (e.g. "First to 25", "Best of 15"). */
  goal: string;
  /** Optional end/round banner subtitle. */
  banner: string;
  /** True when standings are per-player (FFA/DM) rather than per-team. */
  ffa: boolean;
};

/** Default state for a freshly booted scripted match. */
export function createScriptedState(now: number, options: ModeOptions): ScriptedModeState {
  const num = (k: string, fallback: number): number => {
    const v = options[k];
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return {
    phase: "play",
    match: 1,
    round: 0,
    startedAt: now,
    endedAt: -1,
    scoreLimit: num("scoreLimit", 0),
    timeLimit: num("timeLimit", 0),
    intermission: num("intermission", 10),
    winner: -1,
    endedBy: "",
    frozen: false,
    botsThink: true,
    dropOnDeath: true,
    hurry: true,
    hudMode: "default",
    hudHide: [],
    crosshair: true,
    title: "",
    goal: "",
    banner: "",
    ffa: false,
  };
}

/** Narrow a generic `ModeState` to `ScriptedModeState` if it belongs to a scripted match. */
export function scriptedStateOf(state: { readonly mode: { readonly id: string; readonly state: ModeState } }): ScriptedModeState | null {
  if (state.mode.id !== SCRIPTED_MODE) return null;
  const st = state.mode.state;
  return typeof st.frozen === "boolean" && typeof st.hudMode === "string" ? (st as unknown as ScriptedModeState) : null;
}

export const SCRIPTED: GameModeDef<ScriptedModeState> = {
  id: SCRIPTED_MODE,
  name: "Custom Game",
  teams: SANDBOX_TEAMS,
  bombs: true,
  bots: [0, 0],
  map: "dust-yard",
  options: { scoreLimit: 0, timeLimit: 0, intermission: 10 },
  rules: { infiniteAmmo: false },
  setup: (ctx, options) => createScriptedState(ctx.state.time, options),
  loadout: (_ctx, s) => kitLoadout(SANDBOX_KIT, s.spawnPrimary),
  spawnAt: (ctx, s, _st, joining) => spawnInTurn(ctx, s, joining),
  respawnDelay: (ctx, s) => rulesDelay(ctx, s),
  // Zero hardcoded scoring — scripts own all kill/assist/objective scoring.
  onKill: () => {},
  onDeath: (ctx, victim, info, st) => {
    if (st.dropOnDeath !== false) flingGun(ctx, victim, info);
  },
  frozen: (_ctx, st) => st.frozen === true,
  thinks: (_ctx, _s, st) => st.botsThink !== false && st.frozen !== true,
  tick: () => {},
  link: true,
  away: "bot",
  gone: "bot",
};
