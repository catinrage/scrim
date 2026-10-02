/**
 * A sound run of the desktop app, judged (desktop/sound-check.ts prints it): what the page's meter kept of the
 * scripted minute (desktop/sound-report.ts), phase by phase, and what is wrong with it. The run is good when
 *
 *  - every phase was listened to, and the sound was **finite throughout**: no tap — a bus, the master chain's input
 *    or its output — carried a sample that is no number, or a level out of all bounds (the guard's own: a filter
 *    that feeds itself passes a billion times full scale before it gives out what is no number);
 *  - **no level was above what the limiter allows**: the chain gave the output nothing over full scale (its clipper
 *    approaches 0.99 and never reaches it; its oversampling may ripple a hair over that);
 *  - **the rain was heard on the ambience bus**, in every phase it rains in, the second match's too: louder than
 *    clear weather where the player stands under the open sky, and there at all where it stands under a roof (whose
 *    drumming is no louder than the wind it keeps out);
 *  - the fight was heard on the effects' bus;
 *  - **the guard never fired** (src/audio/guard.ts);
 *  - the pause held the world's sound (its clock stood still) and the resume let it go on.
 *
 * A run that plays the fault on purpose (`old-rain`) is judged the other way round (`faultProblems`): the meter must
 * have heard the fault where it rains, the guard must have fired for it and named the ambience bus, and the chain
 * must not have been left silent.
 */
import { GUARD } from "../src/audio/guard";
import { METER_TAPS, type MeterPhase, type MeterReport, type MeterTap, type TapLevels } from "../src/audio/meter";
import type { SoundRun } from "./sound-report";

/** Nothing leaves the chain above this: full scale. */
export const CEILING = 1;
/** The phases it rains in; and of them, the ones the player stands under the open sky in (the script puts it there). */
export const RAINY: readonly string[] = ["rain", "storm", "roof", "resumed", "second"];
export const OPEN_SKY: readonly string[] = ["rain", "storm", "second"];
/**
 * Rain under the open sky is heard on the ambience bus when the bus is this many times as loud as in clear weather
 * (its mean level; measured in the app, 2026-10-02: rain 1.55 times, a storm 2.3 and 2.4, the second match's rain
 * 1.7 — clear weather's own level moves by a fifth with its birds and gusts) — and, under a roof too, at least this
 * loud at all (measured there: 0.010 and 0.011).
 */
export const RAIN_OVER_CLEAR = 1.25;
export const RAIN_FLOOR = 0.004;
/** A paused world's clock moves less than this over the phase (s): what was under way when the pause came. */
const HELD_CLOCK = 0.5;
/**
 * A chain that was healed gives out what is no number in at most this share of a phase's readings (each fault lasts
 * until the guard's next look); one nobody healed, in all of them from the fault on.
 */
const HEALED_SHARE = 0.5;
/** A phase was heard when the chain gave out at least this level in it. */
const HEARD = 0.02;

const level = (v: number): string => (v >= 1000 ? v.toExponential(1) : v.toFixed(3));
const phaseOf = (r: MeterReport, name: string): MeterPhase | undefined => r.phases.find((p) => p.name === name);
/** A tap carried a fault over a phase: a sample that is no number, or a level out of all bounds (the guard's own). */
const faulty = (t: TapLevels): boolean => t.badReadings > 0 || t.peak >= GUARD.runaway;
/** What a faulty tap carried, in words. */
const carried = (t: TapLevels): string => (t.badReadings > 0 ? `what is no number (${t.firstBad} ms into the run)` : `a level out of all bounds (${level(t.peak)})`);
/** The first phase `tap` carried a fault in. */
const firstFaulty = (r: MeterReport, tap: MeterTap): MeterPhase | undefined => r.phases.find((p) => faulty(p.taps[tap]));

/** The run in print: a line a phase. */
export function soundLines(run: SoundRun): string[] {
  const r = run.report;
  if (!r) return [];
  const head = `  ${"phase".padEnd(9)} ${"secs".padStart(5)} ${"reads".padStart(5)}  ${"ambience rms / peak".padEnd(21)} ${"effects rms / peak".padEnd(21)} ${"handed".padStart(7)} ${"gave".padStart(6)}`;
  const lines = r.phases.map((p) => {
    const cell = (tap: MeterTap): string => `${level(p.taps[tap].rms)} / ${level(p.taps[tap].peak)}`.padEnd(21);
    const bad = METER_TAPS.filter((tap) => p.taps[tap].badReadings > 0).map((tap) => `${tap} ×${p.taps[tap].badReadings}`);
    const wild = METER_TAPS.filter((tap) => p.taps[tap].peak >= GUARD.runaway).map((tap) => `${tap} ${level(p.taps[tap].peak)}`);
    const held = p.held > 0 ? `  held ${p.held} readings, the clock moved ${(p.clockTo - p.clockFrom).toFixed(2)} s` : "";
    return `  ${p.name.padEnd(9)} ${((p.to - p.from) / 1000).toFixed(1).padStart(5)} ${String(p.readings).padStart(5)}  ${cell("ambience")} ${cell("effects")} ${level(p.taps.handed.peak).padStart(7)} ${level(p.taps.gave.peak).padStart(6)}${held}${bad.length > 0 ? `  NOT A NUMBER: ${bad.join(", ")}` : ""}${wild.length > 0 ? `  OUT OF ALL BOUNDS: ${wild.join(", ")}` : ""}`;
  });
  return [head, ...lines];
}

/** What the guard did, in a line. */
export function guardLine(r: MeterReport): string {
  const g = r.guard;
  if (g.restarts === 0) return "the guard never fired";
  const f = g.first;
  const first = f ? `first for ${f.kind === "runaway" ? "a level out of all bounds" : "a sample that is no number"} on the ${f.where} bus${f.seen ? "" : " (it had passed)"}, ${f.at.toFixed(1)} s into the audio's clock (the chain was handed peak ${level(f.handed.peak)}${f.handed.bad > 0 ? `, ${f.handed.bad} samples no number` : ""})` : "the fault not named yet";
  return `the guard restarted the sound ${g.restarts} time${g.restarts === 1 ? "" : "s"}: ${first}${g.silenced.length > 0 ? `; left out of the mix: ${g.silenced.join(", ")}` : ""}`;
}

/** What is wrong with the phases themselves, whatever the run was for: one missing, one nobody listened to, the pause. */
function phaseProblems(run: SoundRun, r: MeterReport): string[] {
  const wrong: string[] = [];
  if (run.error) wrong.push(run.error);
  const paused = phaseOf(r, "paused");
  const resumed = phaseOf(r, "resumed");
  for (const p of r.phases) if (p !== paused && p.readings === 0) wrong.push(`nothing was read in "${p.name}"`);
  if (paused && (paused.held === 0 || paused.clockTo - paused.clockFrom > HELD_CLOCK)) wrong.push(`the pause did not hold the world's sound (its clock moved ${(paused.clockTo - paused.clockFrom).toFixed(2)} s, ${paused.held} readings held)`);
  if (resumed && resumed.clockTo - resumed.clockFrom < 1) wrong.push(`the sound did not go on after the pause (its clock moved ${(resumed.clockTo - resumed.clockFrom).toFixed(2)} s)`);
  return wrong;
}

/** Was the rain heard on the ambience bus in `phase`? */
function rainHeard(r: MeterReport, phase: MeterPhase): boolean {
  const clear = phaseOf(r, "clear")?.taps.ambience.rms ?? 0;
  const rms = phase.taps.ambience.rms;
  return rms >= RAIN_FLOOR && (!OPEN_SKY.includes(phase.name) || rms >= clear * RAIN_OVER_CLEAR);
}

/** What is wrong with a run that should be clean (nothing: the app's sound is whole). */
export function soundProblems(run: SoundRun): string[] {
  const r = run.report;
  if (!r) return [run.error ?? "the page posted no meter report"];
  const wrong = phaseProblems(run, r);
  for (const name of ["clear", ...RAINY, "paused"]) if (!phaseOf(r, name)) wrong.push(`the minute has no "${name}" phase`);
  for (const tap of METER_TAPS) {
    const p = firstFaulty(r, tap);
    if (p) wrong.push(`${tap === "handed" ? "what the master chain was handed" : tap === "gave" ? "what the master chain gave out" : `the ${tap} bus`} carried ${carried(p.taps[tap])}, first in "${p.name}"`);
  }
  const loudest = r.phases.reduce<MeterPhase | undefined>((best, p) => (!best || p.taps.gave.peak > best.taps.gave.peak ? p : best), undefined);
  if (loudest && loudest.taps.gave.peak > CEILING && !faulty(loudest.taps.gave)) wrong.push(`the output went over full scale: ${level(loudest.taps.gave.peak)} in "${loudest.name}"`);
  const clear = phaseOf(r, "clear");
  for (const name of RAINY) {
    const p = phaseOf(r, name);
    if (p && !faulty(p.taps.ambience) && !rainHeard(r, p)) wrong.push(`the rain was not heard on the ambience bus in "${name}" (mean level ${level(p.taps.ambience.rms)}; in clear weather ${level(clear?.taps.ambience.rms ?? 0)})`);
  }
  if (!r.phases.some((p) => p.taps.effects.rms > 0)) wrong.push("nothing was heard on the effects' bus: no fight");
  if (r.guard.restarts > 0) wrong.push(guardLine(r));
  return wrong;
}

/**
 * What is wrong with a run that played the fault on purpose (nothing: the fault was heard, and healed). The fault is
 * the rain's: it shows first where it rains, it trips the guard, which names the ambience bus — and the chain is not
 * left silent: without a guard every reading from the fault on is no number; with it a fault lasts until the guard's
 * next look, a fraction of the time, and the fight is heard again.
 */
export function faultProblems(run: SoundRun): string[] {
  const r = run.report;
  if (!r) return [run.error ?? "the page posted no meter report"];
  const wrong = phaseProblems(run, r);
  const at = r.phases.findIndex((p) => faulty(p.taps.ambience) || faulty(p.taps.handed) || faulty(p.taps.gave));
  if (at < 0) wrong.push("the meter heard no fault: nothing carried what is no number, or a level out of all bounds");
  else if (!RAINY.includes(r.phases[at]!.name)) wrong.push(`the fault was first heard in "${r.phases[at]!.name}", where it does not rain`);
  if (r.guard.restarts === 0) wrong.push("the guard did not fire");
  else if (r.guard.first?.where !== "ambience") wrong.push(`the guard named the ${r.guard.first?.where ?? "?"} bus, not the ambience`);
  if (at < 0) return wrong;
  const after = r.phases.slice(at).filter((p) => p.readings > 0);
  const silent = after.filter((p) => p.taps.gave.badReadings > p.readings * HEALED_SHARE);
  if (silent.length > 0) wrong.push(`the chain was not healed: in ${silent.map((p) => `"${p.name}" ${p.taps.gave.badReadings} of ${p.readings} readings`).join(", ")} it gave out what is no number`);
  if (!r.phases.slice(at + 1).some((p) => p.taps.gave.badReadings === 0 && p.taps.gave.peak > HEARD)) wrong.push("no phase after the fault was heard whole: the sound did not come back");
  return wrong;
}
