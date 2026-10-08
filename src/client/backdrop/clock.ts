/**
 * The main menu's hour (the owner, 2026-10-08: "playing at noon, a noon scene, not night"): the computer's clock,
 * read by the page — never by the sim, which is handed the hour as an input (the backdrop's options, then a
 * `setTimeOfDay` action as the clock moves on: client/backdrop/director.ts) — for a stage that keeps it
 * (client/looks/backdrops.ts `StageDef.clock`).
 *
 * Where the hour comes from (`menuClock`):
 * - the page's address names one (`?menu=1&time=12`): that hour, always — the menu's override, as `?time=` is a match's;
 * - the shot harness's page (`?manual`): none — the stage's own hour, so its stills are the same at any hour of the day;
 * - else the computer's local time, read afresh each time it is asked.
 */
import { wrapHours } from "../../sim/daylight";
import type { StageDef } from "../looks/backdrops";

/** An hour of the day as a clock gives it (0..24). */
export type HourClock = () => number;

/** The local hour of `at` (0..24): its hours, with the minutes and the seconds as their fraction. */
export function localHour(at: Date): number {
  return at.getHours() + at.getMinutes() / 60 + at.getSeconds() / 3600;
}

/** The hour a page's address names for the menu (`?time=H`, 0..24), or null: none, or not an hour. */
export function addressHour(params: URLSearchParams): number | null {
  const raw = params.get("time");
  const h = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isFinite(h) && h >= 0 && h <= 24 ? h : null;
}

/**
 * The menu's clock for a page opened with `params` (see the file's comment): null — the stage's own hour — on the shot
 * harness's page with no hour in its address. `now`: the computer's time (a test's own clock).
 */
export function menuClock(params: URLSearchParams, now: () => Date = () => new Date()): HourClock | null {
  const named = addressHour(params);
  if (named !== null) return () => named;
  if (params.has("manual")) return null;
  return () => localHour(now());
}

/** Stage `stage` at the hour `clock` gives now, if it keeps the clock (`StageDef.clock`); else as it is. */
export function stageAt(stage: StageDef, clock: HourClock | null): StageDef {
  return stage.clock && clock ? { ...stage, hour: wrapHours(clock()) } : stage;
}
