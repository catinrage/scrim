/**
 * The watch bar's model (docs/plan D23; ui/viewer/bar.ts is its glue,
 * view.ts its print): what each key, button and click asks of a match that
 * is watched (client/spectate.ts `SpectatePort`). Pure and immutable, as the
 * kit's screens' models are: `reduceBar(state, intent, facts)` answers the
 * next state and what to ask of the port.
 *
 * It assumes nothing of a tape. With no length there is no timeline to move
 * on (a live match): the skips and the track are refused; with no paces the
 * pace is not the viewer's to set. Whom to follow, and whose eyes the fog
 * is, are a viewer's own either way.
 *
 *   Space · A          hold, or let run (at the end: again from the start)
 *   ← → · d-pad        five seconds back or on (Shift: thirty); Home, End
 *   [ ]                the round before, the next one (a mode that plays in rounds)
 *   Q E · LB RB        slower, faster
 *   ↑ ↓ · d-pad        the player before, the player after
 *   1 … 9, 0           a player by its place in the list
 *   F · Y              the free camera, and back to the player it left
 *   V · X              the fog: the followed player's eyes, or none
 */
import { FREE_CAMERA, type SpectateMark, type SpectatePort } from "../../client/spectate";
import { lengthText } from "../../replay/header";
import type { NavAction } from "../kit/nav";
import type { UiSound } from "../kit/sounds";

/** Seconds a skip moves the head: a tap, and with Shift. */
export const SKIP = { near: 5, far: 30 } as const;
/** Seconds the list of players shows after the keys or the pad changed whom is followed. */
export const GLANCE = 2.4;
/** The most places of the track a mark may stand on: marks nearer than one are one tick. */
export const TRACK_SLOTS = 240;

export type BarIntent =
  /** Hold, or let run. */
  | { readonly type: "toggle" }
  /** The head, `seconds` on (back: negative). */
  | { readonly type: "skip"; readonly seconds: number }
  /** The head to the start, or (`end`) to the end. */
  | { readonly type: "edge"; readonly end: boolean }
  /** The head to this far along the track (0..1): the pointer's. */
  | { readonly type: "seek"; readonly fraction: number }
  /** The head to the start of the round before the one it is in (or of that one, past its first seconds), or of the next. */
  | { readonly type: "round"; readonly dir: 1 | -1 }
  /** The pace before, or after. */
  | { readonly type: "pace"; readonly dir: 1 | -1 }
  /** This pace (the pointer's). */
  | { readonly type: "speed"; readonly speed: number }
  /** The player at place `slot` of the list (a number key). */
  | { readonly type: "slot"; readonly slot: number }
  /** Soldier `id` (`FREE_CAMERA`: nobody), picked in the list. */
  | { readonly type: "pick"; readonly id: number }
  /** The player before, or after, the one followed. */
  | { readonly type: "cycle"; readonly dir: 1 | -1 }
  /** The free camera, or back from it. */
  | { readonly type: "free" }
  /** The fog: the followed player's eyes, or none. */
  | { readonly type: "eyes" }
  /** The list, opened or closed by the pointer. */
  | { readonly type: "list" }
  | { readonly type: "close" };

/** What the bar reads of what is watched, at the time of an intent. */
export interface BarFacts {
  readonly at: number;
  readonly length: number | null;
  readonly rate: number;
  readonly held: boolean;
  readonly speed: number;
  readonly speeds: readonly number[];
  readonly seeking: number | null;
  readonly follow: number;
  readonly eyes: boolean;
  /** Whom the viewer may follow, in the list's order. */
  readonly players: readonly { readonly id: number }[];
  /** The head can be put somewhere (the port has a `seek`). */
  readonly canSeek: boolean;
  /** Where each round (or match) begins, in order ([]: what is watched plays in none). */
  readonly rounds: readonly number[];
}

/** Where each round or match of `marks` begins, in order, each once (a mode's start and the world reset for it are one place). */
export function roundStarts(marks: readonly SpectateMark[]): number[] {
  const out: number[] = [];
  for (const m of marks) if ((m.kind === "round" || m.kind === "start") && out.at(-1) !== m.step) out.push(m.step);
  return out;
}

export const factsOf = (port: SpectatePort): BarFacts => ({
  at: port.at,
  length: port.length,
  rate: port.rate,
  held: port.held,
  speed: port.speed,
  speeds: port.speeds,
  seeking: port.seeking,
  follow: port.follow,
  eyes: port.eyes,
  players: port.players(),
  canSeek: port.seek !== undefined && port.length !== null,
  rounds: roundStarts(port.marks),
});

/** Within this many seconds of a round's start, "the round before" is the one before it (as a player's Previous track). */
const ROUND_BACK_S = 2;

export type BarEffect =
  | { readonly type: "hold"; readonly on: boolean }
  | { readonly type: "speed"; readonly speed: number }
  | { readonly type: "seek"; readonly step: number }
  | { readonly type: "watch"; readonly id: number }
  | { readonly type: "eyes"; readonly on: boolean }
  | { readonly type: "sound"; readonly sound: UiSound };

export interface BarState {
  /** The list is up because the pointer opened it: it stays until someone is picked, or it is closed. */
  readonly pinned: boolean;
  /** Seconds the list still shows after the keys or the pad changed whom is followed. */
  readonly glance: number;
  /** The soldier followed before the camera was let go: the free camera's key gives it back (-1: none). */
  readonly last: number;
}

export const initialBar = (): BarState => ({ pinned: false, glance: 0, last: -1 });

/** Is the list of players up? */
export const listShown = (state: BarState): boolean => state.pinned || state.glance > 0;

/** Real time passes: a list that showed for a glance goes. */
export const tickBar = (state: BarState, dt: number): BarState => (state.glance > 0 ? { ...state, glance: Math.max(0, state.glance - dt) } : state);

export interface BarStep {
  readonly state: BarState;
  readonly effects: readonly BarEffect[];
}

const sound = (s: UiSound): BarEffect => ({ type: "sound", sound: s });
const same = (state: BarState, ...effects: BarEffect[]): BarStep => ({ state, effects });
const deny = (state: BarState): BarStep => same(state, sound("deny"));

/** Put the head at `step` of a timeline `length` long (nothing where it is already going there). */
function seekTo(state: BarState, facts: BarFacts, step: number): BarStep {
  if (!facts.canSeek || facts.length === null) return deny(state);
  const to = Math.max(0, Math.min(facts.length, Math.round(step)));
  return to === (facts.seeking ?? facts.at) ? same(state) : same(state, { type: "seek", step: to });
}

/** Follow soldier `id`: the list shows whom for a glance. */
function follow(state: BarState, facts: BarFacts, id: number): BarStep {
  if (id === facts.follow) return same({ ...state, glance: GLANCE });
  return { state: { ...state, glance: GLANCE }, effects: [{ type: "watch", id }, sound("move")] };
}

/** The next state and what to ask of what is watched, for an intent. */
export function reduceBar(state: BarState, intent: BarIntent, facts: BarFacts): BarStep {
  switch (intent.type) {
    case "toggle":
      // Run out (its last step is shown): once more from the start, and running.
      if (facts.length !== null && facts.canSeek && facts.seeking === null && facts.at >= facts.length) return same(state, { type: "seek", step: 0 }, { type: "hold", on: false }, sound("confirm"));
      return same(state, { type: "hold", on: !facts.held }, sound(facts.held ? "confirm" : "back"));
    case "skip":
      return seekTo(state, facts, (facts.seeking ?? facts.at) + intent.seconds * facts.rate);
    case "edge":
      return seekTo(state, facts, intent.end ? (facts.length ?? 0) : 0);
    case "round": {
      if (facts.rounds.length === 0) return deny(state);
      const at = facts.seeking ?? facts.at;
      // (The match's first round begins at its first tick.)
      const starts = facts.rounds[0] === 0 ? facts.rounds : [0, ...facts.rounds];
      const to = intent.dir > 0 ? starts.find((s) => s > at) : [...starts].reverse().find((s) => s <= at - ROUND_BACK_S * facts.rate);
      return to === undefined ? deny(state) : seekTo(state, facts, to);
    }
    case "seek":
      return Number.isFinite(intent.fraction) ? seekTo(state, facts, Math.max(0, Math.min(1, intent.fraction)) * (facts.length ?? 0)) : same(state);
    case "pace": {
      const at = facts.speeds.indexOf(facts.speed);
      const to = facts.speeds[at + intent.dir];
      return at < 0 || to === undefined ? deny(state) : same(state, { type: "speed", speed: to }, sound("adjust"));
    }
    case "speed":
      return !facts.speeds.includes(intent.speed) || intent.speed === facts.speed ? same(state) : same(state, { type: "speed", speed: intent.speed }, sound("adjust"));
    case "slot": {
      const player = facts.players[intent.slot];
      return player ? follow(state, facts, player.id) : deny(state);
    }
    case "pick": {
      // (The pointer's: the list has done its work.)
      const closed: BarState = { ...state, pinned: false, glance: 0, last: intent.id < 0 && facts.follow >= 0 ? facts.follow : state.last };
      return intent.id === facts.follow ? same(closed) : { state: closed, effects: [{ type: "watch", id: intent.id < 0 ? FREE_CAMERA : intent.id }, sound("confirm")] };
    }
    case "cycle": {
      const n = facts.players.length;
      if (n === 0) return deny(state);
      const at = facts.players.findIndex((p) => p.id === facts.follow);
      // (From the free camera: on to the first, back to the last.)
      const to = at < 0 ? (intent.dir > 0 ? 0 : n - 1) : (at + intent.dir + n) % n;
      return follow(state, facts, facts.players[to]!.id);
    }
    case "free": {
      if (facts.follow >= 0) return { state: { ...state, last: facts.follow }, effects: [{ type: "watch", id: FREE_CAMERA }, sound("confirm")] };
      const back = facts.players.find((p) => p.id === state.last) ?? facts.players[0];
      return back ? { state, effects: [{ type: "watch", id: back.id }, sound("back")] } : deny(state);
    }
    case "eyes":
      // (A free camera has nobody's eyes to look through.)
      return facts.follow < 0 ? deny(state) : same(state, { type: "eyes", on: !facts.eyes }, sound("adjust"));
    case "list":
      return same({ ...state, pinned: !state.pinned, glance: 0 }, sound(state.pinned ? "back" : "confirm"));
    case "close":
      return listShown(state) ? same({ ...state, pinned: false, glance: 0 }, sound("back")) : same(state);
  }
}

const DIGIT = /^(?:Digit|Numpad)([0-9])$/;

/** What a key asks (a KeyboardEvent's `code`; `shift`: held), or null: not the bar's key. Escape is its key only while the list is pinned open. */
export function keyIntent(code: string, shift = false): BarIntent | null {
  const digit = DIGIT.exec(code);
  // (1 … 9 are the first nine of the list, 0 the tenth.)
  if (digit) return { type: "slot", slot: (Number(digit[1]) + 9) % 10 };
  switch (code) {
    case "Space":
      return { type: "toggle" };
    case "ArrowLeft":
      return { type: "skip", seconds: -(shift ? SKIP.far : SKIP.near) };
    case "ArrowRight":
      return { type: "skip", seconds: shift ? SKIP.far : SKIP.near };
    case "Home":
      return { type: "edge", end: false };
    case "End":
      return { type: "edge", end: true };
    case "BracketLeft":
      return { type: "round", dir: -1 };
    case "BracketRight":
      return { type: "round", dir: 1 };
    case "ArrowUp":
      return { type: "cycle", dir: -1 };
    case "ArrowDown":
      return { type: "cycle", dir: 1 };
    case "KeyQ":
    case "PageUp":
      return { type: "pace", dir: -1 };
    case "KeyE":
    case "PageDown":
      return { type: "pace", dir: 1 };
    case "KeyF":
      return { type: "free" };
    case "KeyV":
      return { type: "eyes" };
    case "Escape":
      return { type: "close" };
    default:
      return null;
  }
}

/** A key that may come again while it is held (the keyboard's own repeat): the skips, nothing else. */
export const repeatsKey = (intent: BarIntent): boolean => intent.type === "skip" || intent.type === "round";

/** What a gamepad's button asks, as the kit names its buttons (ui/kit/nav.ts: the d-pad, A, B, the shoulders, X, Y). */
export function padIntent(action: NavAction): BarIntent | null {
  switch (action) {
    case "accept":
      return { type: "toggle" };
    case "left":
      return { type: "skip", seconds: -SKIP.near };
    case "right":
      return { type: "skip", seconds: SKIP.near };
    case "up":
      return { type: "cycle", dir: -1 };
    case "down":
      return { type: "cycle", dir: 1 };
    case "prev":
      return { type: "pace", dir: -1 };
    case "next":
      return { type: "pace", dir: 1 };
    case "reset":
      return { type: "free" };
    case "clear":
      return { type: "eyes" };
    case "back":
      return { type: "close" };
  }
}

// ------------------------------------------------------------------ print

/** A step of the timeline as print: "0:42", "1:02:07". */
export const timeText = (step: number, rate: number): string => lengthText(step, rate);

/** A pace as print: "¼×", "½×", "1×", "2×", "8×". */
export function paceText(speed: number): string {
  if (speed === 0.25) return "¼×";
  if (speed === 0.5) return "½×";
  return `${Number.isInteger(speed) ? speed : speed.toFixed(2).replace(/0+$/, "")}×`;
}

/** The key of place `slot` of the list: "1" … "9", then "0"; "": it has none (past the tenth). */
export const slotKey = (slot: number): string => (slot < 0 || slot > 9 ? "" : String((slot + 1) % 10));

/** A tick on the track: where (0..1), which kind — a kill, or a turn of the match (its end, its start, a mode's own) — and how many marks it stands for. */
export interface TrackTick {
  readonly at: number;
  readonly turn: boolean;
  readonly n: number;
  /** The first of the marks it stands for (what the pointer over it is told of). */
  readonly mark: SpectateMark;
}

/**
 * The ticks of a timeline `length` steps long: its marks, those that would stand on one place of the track as one
 * (a turn before a kill: a match's end is not lost under the kill that ended it).
 */
export function trackTicks(marks: readonly SpectateMark[], length: number | null, slots = TRACK_SLOTS): TrackTick[] {
  if (length === null || length <= 0) return [];
  const bySlot = new Map<number, { at: number; turn: boolean; n: number; mark: SpectateMark }>();
  for (const mark of marks) {
    if (mark.step < 0 || mark.step > length) continue;
    const turn = mark.kind !== "kill";
    const slot = Math.min(slots, Math.floor((mark.step / length) * slots)) * 2 + (turn ? 1 : 0);
    const held = bySlot.get(slot);
    if (held) held.n++;
    else bySlot.set(slot, { at: mark.step / length, turn, n: 1, mark });
  }
  return [...bySlot.values()].sort((a, b) => a.at - b.at || Number(a.turn) - Number(b.turn));
}

const TURNS: Readonly<Record<string, string>> = { end: "The match ends", start: "A match begins", round: "A round begins", alarm: "The alarm", loot: "The loot is taken", caught: "A thief is caught", won: "The job is done", lost: "The job is lost" };

/** A mark in words, for the pointer over its tick: who killed whom (`name`: a soldier's by its id, "" when it is not known), or the match's turn. */
export function markText(mark: SpectateMark, name: (id: number) => string): string {
  if (mark.kind !== "kill") return TURNS[mark.kind] ?? "";
  const victim = name(mark.b);
  const killer = mark.a >= 0 && mark.a !== mark.b ? name(mark.a) : "";
  if (victim === "") return "A kill";
  return killer === "" ? `${victim} dies` : `${killer} kills ${victim}`;
}

/** The tick nearest to `fraction` of the track, within `reach` of it (a share of the track); undefined: none. */
export function tickNear(ticks: readonly TrackTick[], fraction: number, reach: number): TrackTick | undefined {
  let best: TrackTick | undefined;
  for (const tick of ticks) {
    const d = Math.abs(tick.at - fraction);
    if (d <= reach && (!best || d < Math.abs(best.at - fraction) || (d === Math.abs(best.at - fraction) && tick.turn))) best = tick;
  }
  return best;
}
