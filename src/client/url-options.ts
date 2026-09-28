/**
 * Game options from the page URL (src/main.ts; docs/ARCHITECTURE.md "Debug
 * API"). The shot harness adds its own with SHOT_QUERY.
 *
 *  - `?manual` — the shot harness: the clock never runs (time moves only
 *    through __echo.debugStep) and bots stand still, AI off, unless `?ai=1`:
 *    scenarios get a still, controllable world by default and switch the AI
 *    on (`?ai=1`, or settings.botsAi + applySettings()) when they want a fight;
 *  - `?live` (or nothing) — the real-time loop; bots think;
 *  - `?ai=0|1` — the bots' AI off / on, whatever the mode;
 *  - `?bots=FvE` — F bot teammates and E enemy bots (default 0v1: Viper), at
 *    most MAX_BOTS_PER_TEAM a side;
 *  - `?map=<id>` — a map from the registry (default Dust Valley; `dust-yard`,
 *    `test-yard`).
 */
import { mapById } from "../maps";
import { MAX_BOTS_PER_TEAM, type GameOptions } from "./game";

export function optionsFromQuery(params: URLSearchParams): GameOptions {
  const manual = params.has("manual");
  const ai = params.get("ai");
  const opts: GameOptions = { settings: { botsAi: ai === null ? !manual : ai !== "0" && ai !== "off" } };
  const map = params.get("map");
  if (map) opts.map = mapById(map);
  const bots = /^(\d+)v(\d+)$/.exec(params.get("bots") ?? "");
  if (bots) opts.bots = { friends: Math.min(MAX_BOTS_PER_TEAM, Number(bots[1])), enemies: Math.min(MAX_BOTS_PER_TEAM, Number(bots[2])) };
  return opts;
}
