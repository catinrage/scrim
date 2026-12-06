/**
 * Heist's HUD (docs/plan M14; client/looks/mode-huds.ts): a thief's instruments, as data — what the views print
 * (ui/stealth-hud.ts, ui/watch-marks.ts, ui/mode-hud.ts) is all in the model this fills.
 *
 *  - **The job** at the top centre: find the safe, crack it, take the loot, get to the way out — the sim's
 *    `objective`, and one step before it that is the HUD's own: the safe is "found" once the local eye has seen it.
 *    The step in hand has a marker in the world once its thing has been seen (the safe, the bag where it was last
 *    seen lying); the ways out are known from the start: the thieves came in by them. A guard reads his own line.
 *  - **The strip across the top** while the guards are roused: the alarm with its clock — "they know you are here" —,
 *    then caution for the rest of the night; once the police are called, how long until they come.
 *  - **The light gem**: how lit the thief is (`Soldier.exposure`), and whether that is enough to be seen from across
 *    the yard — the dark's own rule: exposure at its full.
 *  - **The loot on its back.**
 *  - **The guards' attention**: for each guard the local eye sees, its mark ("?" suspicious, "!" alarmed) and, while
 *    it is noticing the local thief, how far its notice has filled — which the thief's own soldier says
 *    (`Soldier.noticedBy`: his to know; a guard's mind is the server's). Never one it does not see.
 *  - **How it ended**: the banner in the kit's print — a clean job and its stars, the score line by line — or, lost,
 *    a caption under the picture of a thief in cuffs: who caught him.
 *
 * The bar's title and goal are kept for the scoreboard's foot. It reads the sim's heist (sim/heist/state.ts `heistOf`),
 * the soldiers and the entities; what the player may know it asks of its eye (`ModeEye`).
 */
import { CUFFS } from "../../sim/heist/cuffs";
import { LOOT, lootDef } from "../../sim/heist/loot";
import { SAFE } from "../../sim/heist/safe";
import { CAMERA, cameraLockOf } from "../../sim/heist/security";
import { policeLeft } from "../../sim/heist/police";
import { alarmLeft, alarmOn, heistOf, heistOn, heistTime, thiefInPlay } from "../../sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_PHASE, HEIST_RESULT, HEIST_SIDE, type CuffsEntity, type HeistState, type LootEntity, type SafeEntity } from "../../sim/heist/types";
import { rosterRow } from "../../sim/interest/roster";
import { isOwn } from "../../sim/view";
import type { ModeBanner, ModeFact, ModeHudModel, ModeView } from "./mode-huds";
import { BLIND_EYE, type ModeAlert, type ModeCameraLock, type ModeCarry, type ModeEye, type ModeGem, type ModeMarker, type ModeObjective, type ModeStep, type ModeWatcher } from "./mode-stealth";
import { teamCss } from "./team-looks";
import type { Known, KnownEntity, KnownSoldier, OwnSoldier } from "../../sim/known";

/** The most stars a heist earns. */
export const HEIST_STARS = 3;
/** The kinds of thing whose place a thief remembers once he has seen one (client/seen-things.ts): the safe, the loot. */
export const HEIST_REMEMBERS: readonly string[] = [SAFE.id, LOOT.id];

/** What a thief has to do next, by the sim's objective. */
const THIEF_LINES: Readonly<Record<string, string>> = {
  [HEIST_OBJECTIVE.Safe]: "Crack the safe",
  [HEIST_OBJECTIVE.Loot]: "Take the loot",
  [HEIST_OBJECTIVE.Out]: "Get to the way out",
};

/** The job's steps, in order: the first is the HUD's own (the safe not seen yet), the rest the sim's objectives. */
export const HEIST_STEPS: readonly string[] = ["Find the safe", THIEF_LINES[HEIST_OBJECTIVE.Safe]!, THIEF_LINES[HEIST_OBJECTIVE.Loot]!, THIEF_LINES[HEIST_OBJECTIVE.Out]!];

/** What the guards are at, beside the objective, while they are roused. */
const PHASE_NOTES: Readonly<Record<string, string>> = {
  [HEIST_PHASE.Stealth]: "",
  [HEIST_PHASE.Alarm]: "The alarm is up",
  [HEIST_PHASE.Caution]: "The guards are wary",
};

/** What the line says once it is over: [to a thief, to a guard], by the result. */
const ENDED: Readonly<Record<string, readonly [string, string]>> = {
  [HEIST_RESULT.Won]: ["Out with the loot", "The thieves got away"],
  [HEIST_RESULT.Lost]: ["Caught", "Every thief is in cuffs"],
  [HEIST_RESULT.Police]: ["The police came", "The police came"],
};

/** m:ss of a whole heist (rounded down to the second, as a stopwatch reads). */
export function stopwatch(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds + 1e-9));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Dollars as the HUD prints them: "$0", "$8,500", "$20,000". */
export const dollars = (n: number): string => `$${Math.max(0, Math.round(n)).toLocaleString("en-US")}`;

/** "none", "1 bag", "3 bags" … */
const count = (n: number, one: string, many: string, none = "none"): string => (n <= 0 ? none : n === 1 ? `1 ${one}` : `${n} ${many}`);

/** The objective line for the local player's side: a thief's next step, a guard's watch; caught, he waits; over, how it went. */
export function objectiveLine(st: Readonly<HeistState>, team: number, caught: boolean): string {
  const ended = ENDED[st.result];
  if (ended) return ended[team === HEIST_SIDE.Thieves ? 0 : 1];
  if (team !== HEIST_SIDE.Thieves) return alarmOn(st) ? "Find the thieves" : "Guard the safe";
  const line = caught ? "Caught" : (THIEF_LINES[st.objective] ?? THIEF_LINES[HEIST_OBJECTIVE.Safe]!);
  const note = PHASE_NOTES[st.phase] ?? "";
  return note ? `${line} · ${note}` : line;
}

/** The score, line by line. */
export function heistFacts(now: number, st: Readonly<HeistState>): ModeFact[] {
  return [
    { label: "Time", value: stopwatch(heistTime(now, st)) },
    { label: "Take", value: dollars(st.money) },
    { label: "Loot", value: count(st.loot, "bag", "bags") },
    { label: "Alarms", value: st.alarms <= 0 ? "none" : String(st.alarms) },
    { label: "Seen", value: count(st.seen, "time", "times", "never") },
  ];
}

// ------------------------------------------------------------------ the light gem

/** A thief this lit or less is hidden: the gem's word (above it, short of being seen, he stands in half light). */
export const GEM_HIDDEN = 0.34;
/** Exposure counts as full from here (the sim's own steps of it end at exactly 1). */
const FULL = 1 - 1e-6;

/**
 * The gem for a body this exposed (`Soldier.exposure`: 0 in full dark .. 1): seen from across the yard exactly when
 * the dark's rule no longer hides it — exposure at its full, as a lit soldier's is (sim/dark-sight.ts) — and a word
 * for the corner of the eye.
 */
export function gemOf(exposure: number): ModeGem {
  const light = Math.min(1, Math.max(0, Number.isFinite(exposure) ? exposure : 0));
  const seen = light >= FULL;
  return { light, seen, word: seen ? "Exposed" : light <= GEM_HIDDEN ? "Hidden" : "Half light" };
}

// ------------------------------------------------------------------ the job

const nearest = <T extends { readonly x: number; readonly y: number }>(list: readonly T[], from: { readonly x: number; readonly y: number }): T | null => {
  let best: T | null = null;
  let bestD = Infinity;
  for (const p of list) {
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
};

/** Where the things of `kind` the local eye has seen were when it last saw them (those `keep` lets through). */
function seenPlaces<T extends KnownEntity>(v: ModeView, eye: ModeEye, kind: string, keep: (e: T) => boolean): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const e of v.entities) {
    if (e.kind !== kind || !keep(e as unknown as T)) continue;
    const at = eye.seen(e.id);
    if (at) out.push({ x: at.x, y: at.y });
  }
  return out;
}

const marker = (kind: ModeMarker["kind"], label: string, at: { x: number; y: number } | null): ModeMarker | null => (at ? { kind, label, x: at.x, y: at.y } : null);

/**
 * A thief's job: which step is in hand (0: the safe not seen yet .. 3: the way out) and where it is, once seen.
 * The ways out are known from the start.
 */
export function thiefJob(v: ModeView, st: Readonly<HeistState>, me: { readonly x: number; readonly y: number }, eye: ModeEye): { step: number; marker: ModeMarker | null } {
  if (st.objective === HEIST_OBJECTIVE.Out) {
    const zones = v.entities.filter((e) => st.zones.includes(e.id));
    return { step: 3, marker: marker("exit", "Way out", nearest(zones, me)) };
  }
  if (st.objective === HEIST_OBJECTIVE.Loot) {
    const bags = seenPlaces<Known<LootEntity>>(v, eye, LOOT.id, (e) => e.carrier < 0);
    return { step: 2, marker: marker("loot", "Loot", nearest(bags, me)) };
  }
  const safes = seenPlaces<Known<SafeEntity>>(v, eye, SAFE.id, (e) => !e.open);
  return safes.length === 0 ? { step: 0, marker: null } : { step: 1, marker: marker("safe", "Safe", nearest(safes, me)) };
}

/** The steps as the tracker shows them with step `now` in hand (every one done when `now` is past the last). */
const stepsAt = (now: number): ModeStep[] => HEIST_STEPS.map((label, i) => ({ label, state: i < now ? "done" : i === now ? "now" : "todo" }));

/** The job in hand for the local player: a thief's steps and marker, a guard's watch; over, how it went. */
function objectiveOf(v: ModeView, st: Readonly<HeistState>, me: Readonly<KnownSoldier> | undefined, team: number, caught: boolean, eye: ModeEye): ModeObjective {
  const thief = team === HEIST_SIDE.Thieves;
  if (!heistOn(st)) {
    const line = ENDED[st.result]?.[thief ? 0 : 1] ?? "";
    return { eyebrow: "Heist", line, steps: thief && st.result === HEIST_RESULT.Won ? stepsAt(HEIST_STEPS.length) : [], marker: null };
  }
  if (!thief || !me) return { eyebrow: "Watch", line: alarmOn(st) ? "Find the thieves" : "Guard the safe", steps: [], marker: null };
  const job = thiefJob(v, st, me, eye);
  if (caught) return { eyebrow: "Objective", line: "Caught", steps: stepsAt(job.step), marker: null };
  // (Something secured: what is out already says over the step in hand — and that a way out is a way to leave.)
  const eyebrow = st.secured > 0 ? `${dollars(st.money)} secured` : "Objective";
  return { eyebrow, line: HEIST_STEPS[job.step]!, steps: stepsAt(job.step), marker: job.marker };
}

/**
 * The strip across the top: once the police are called, their clock — the alarm up or run out, what counts is how long
 * until they come —; before, the alarm and its clock, then caution; nothing in stealth, nor once it is over.
 */
function alertOf(now: number, st: Readonly<HeistState>, team: number, camLock = 0): ModeAlert | undefined {
  if (!heistOn(st)) return undefined;
  const thief = team === HEIST_SIDE.Thieves;
  const police = policeLeft(now, st);
  if (police !== null) return { tone: "alarm", title: "Police", line: thief ? "Get out before they come" : "Hold them till the police come", seconds: police };
  if (alarmOn(st)) return { tone: "alarm", title: "Alarm", line: thief ? "They know you are here" : "A thief has been seen", seconds: alarmLeft(now, st) };
  if (thief && camLock > 0) {
    const spotted = camLock >= CAMERA.warnAt;
    return { tone: spotted ? "alarm" : "caution", title: "Camera", line: spotted ? "Spotted — break line of sight" : "In camera beam", seconds: null };
  }
  if (st.phase === HEIST_PHASE.Caution) return { tone: "caution", title: "Caution", line: thief ? "The guards are wary" : "Stay wary", seconds: null };
  return undefined;
}

/** Compact camera-lock indicator model when a thief is tracked by a live security camera. */
function cameraWarnOf(camLock: number): ModeCameraLock | undefined {
  if (camLock <= 0) return undefined;
  const level = Math.min(1, Math.max(0, camLock));
  const spotted = level >= CAMERA.warnAt;
  return { level, spotted, label: spotted ? "Camera spotted" : "Camera lock" };
}

/** The loot on soldier `id`'s back: what it is (the safe's bag: "Loot"; a gold crate …) and how many bags' worth; nothing when it carries none. */
function carryOf(v: ModeView, id: number): ModeCarry | undefined {
  let bags = 0;
  let label = "Loot";
  for (const e of v.entities) {
    if (e.kind !== LOOT.id || (e as Known<LootEntity>).carrier !== id) continue;
    const def = lootDef(e as Known<LootEntity>);
    bags += def.value;
    label = def.name;
  }
  return bags > 0 ? { label, count: bags } : undefined;
}

// ------------------------------------------------------------------ the guards' attention

/** How far guard `id`'s notice of soldier `me` has filled, 0..1 — `me`'s own to know (`Soldier.noticedBy`: sim/guards/noticed.ts); 0: it is not noticing him. */
function noticeOf(me: Pick<OwnSoldier, "noticedBy">, id: number): number {
  for (const n of me.noticedBy) if (n.by === id) return Math.min(1, Math.max(0, n.notice));
  return 0;
}

/**
 * The guards' attention as thief `me` may know it: a mark for each living guard the local eye sees that is suspicious,
 * alarmed, or noticing him. A guard out of sight has none — whatever it is doing. Whose notice is of him is his own
 * soldier's to say (`noticedBy`): no guard's mind is read.
 */
export function watchOf(v: ModeView, st: Readonly<HeistState>, me: Readonly<OwnSoldier>, eye: ModeEye): ModeWatcher[] {
  const out: ModeWatcher[] = [];
  if (!thiefInPlay(st, me)) return out;
  for (const g of v.soldiers) {
    if (!g.alive || g.team !== HEIST_SIDE.Guards || (g.alert <= 0 && g.notice <= 0) || !eye.sees(g)) continue;
    const notice = noticeOf(me, g.id);
    const mark = g.alert >= 2 ? "!" : g.alert >= 1 ? "?" : "";
    if (mark !== "" || notice > 0) out.push({ id: g.id, x: g.x, y: g.y, mark, notice });
  }
  return out;
}

// ------------------------------------------------------------------ how it ended

/** Who locked the cuffs on soldier `id`: his name, or "" (none hold him, or the guard is gone). */
function cuffedBy(v: ModeView, id: number): string {
  const cuffs = v.entities.find((e) => e.kind === CUFFS.id && (e as Known<CuffsEntity>).on === id);
  return (cuffs ? rosterRow(v, cuffs.owner)?.name : undefined) ?? "";
}

/**
 * The banner of a heist that is over, for player `id` of side `team`: won, the kit's print at the centre — its stars
 * and its score; a thief caught, a caption under the picture: who has him.
 */
function banner(v: ModeView, st: Readonly<HeistState>, team: number, id: number): ModeBanner {
  const won = st.result === HEIST_RESULT.Won;
  const thief = team === HEIST_SIDE.Thieves;
  const mine = (won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards) === team;
  const police = st.result === HEIST_RESULT.Police;
  const title = police ? "Too late" : !won ? "Caught" : st.stars >= HEIST_STARS ? "A clean job" : st.stars === 2 ? "Got away" : "Got away, loudly";
  const by = thief && !won && !police ? cuffedBy(v, id) : "";
  return {
    eyebrow: won ? "The heist is done" : "The heist is over",
    title,
    color: teamCss(v, won ? HEIST_SIDE.Thieves : HEIST_SIDE.Guards),
    outcome: mine ? "win" : "loss",
    detail: won ? `Away with ${dollars(st.money)}` : police ? "The police came" : by ? `${by} has you in cuffs` : "Every thief is in cuffs",
    next: null,
    podium: [],
    rating: { earned: st.stars, of: HEIST_STARS },
    facts: heistFacts(v.time, st),
    hint: "Esc · Restart",
    look: thief && !won && !police ? "caption" : "kit",
  };
}

/**
 * Heist: the job, the alarm's strip, the gem, the loot carried, the guards' attention; at the end, the result. `eye`:
 * what the local player sees and has seen (absent: nothing — no guard is marked, the safe is still to find).
 */
export function heistHud(v: ModeView, localId: number, eye: ModeEye = BLIND_EYE): ModeHudModel | null {
  const st = heistOf(v);
  if (!st) return null;
  // (`localId` is the local player's: its own soldier, known as its own player knows it — who is noticing it too.)
  const found = v.soldiers.find((s) => s.id === localId);
  const me = found && isOwn(found, localId) ? found : undefined;
  const team = me?.team ?? HEIST_SIDE.Thieves;
  const caught = st.caught.includes(localId);
  const on = heistOn(st);
  const sneaking = on && !!me && thiefInPlay(st, me);
  const camLock = sneaking ? cameraLockOf(st, localId) : 0;
  const cameraLock = sneaking ? cameraWarnOf(camLock) : undefined;
  const alert = alertOf(v.time, st, team, camLock);
  const carry = on ? carryOf(v, localId) : undefined;
  return {
    title: "Heist",
    goal: objectiveLine(st, team, caught),
    clock: null,
    scores: [],
    board: [],
    banner: on ? null : banner(v, st, team, localId),
    objective: objectiveOf(v, st, me, team, caught, eye),
    ...(alert ? { alert } : {}),
    ...(sneaking ? { gem: gemOf(me.exposure), watch: watchOf(v, st, me, eye) } : {}),
    ...(carry ? { carry } : {}),
    ...(cameraLock ? { cameraLock } : {}),
  };
}
