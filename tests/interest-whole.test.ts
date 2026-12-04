/**
 * A filtered client is whole (docs/plan principle 6; M7 "a replica with holes must work"): every mode — the sandbox,
 * Team Deathmatch, Deathmatch, Heist — played by the real `Game` with its real HUD (ui/game-ui.ts, built in the fake
 * DOM) and its real audio (audio/director.ts, on the fake context), twice with the same hands tick for tick: sent
 * the whole, as single player is, and sent only what its player may know (`GameOptions.filtered`).
 *
 * - **Nothing thrown**: every frame of the filtered run ran — the systems, the HUD's update and draw, the audio's —
 *   through what the sandbox panel asks on the way (a gun, a bot more and a bot less, a truck, another body taken
 *   and given back, a restart).
 * - **No ghost drawn**: nothing shows of a body the replica does not hold but one on its way out or one that lies
 *   dead; nobody stands who is dead, nobody lies who is alive.
 * - **The HUD complete**: what the HUD prints is the same print, frame for frame (tests/interest-print.ts):
 *   the player's own — vitals, arms, the hint and status lines, the respawn prompt and who killed it, the channel
 *   dial, the drone's and the mortar's views —, the match's — the mode's bar, board and banner, the scoreboard held
 *   open, a heist's alert, job and carry — and what depends on the eye — name tags, the marks and the fans over
 *   guards, the radar's contacts —, that but for a frame at the edge of sight. The kill feed's rows are the same
 *   rows in the same order. Asked at the end: the sandbox panel and the take-control picker list the same soldiers.
 * - **The sounds**: the audio played the same cues, to a few at the edge of earshot.
 *
 * (What a filtered client shows differently, and why single player is not filtered by default yet:
 * docs/ARCHITECTURE.md "what is left before single player is filtered".)
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game, GameOptions } from "../src/client/game";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { BUTTON, type Command } from "../src/sim/command";
import { rosterOf } from "../src/sim/interest";
import { addBot, removeBot, type RosterHost } from "../src/ui/roster";
import { FakeAudioContext, withFakeAudio } from "./audio-fake";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd, type ScriptedInput } from "./game-fixtures";
import { ghosts, hudReader, menusPrint, placedApart, sameThrows, type HudPrint } from "./interest-print";

setDefaultTimeout(240_000);
const games = gamesToEnd();
let dom: FakeDom | null = null;
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

/** The player's hands on frame `f`: every field of its command pinned, so nothing of the picture (the camera) is in it. */
function hands(f: number): Partial<Command> {
  return { moveX: Math.cos(f * 0.007), moveY: Math.sin(f * 0.013), aimAngle: f * 0.011, aimDist: 9, buttons: f % 90 < 30 ? BUTTON.Fire : 0 };
}

/** A thief's hands: it runs for the office, in the open — it will be noticed, hunted and caught. */
function thief(f: number): Partial<Command> {
  return { moveX: 1, moveY: f % 120 < 60 ? -0.2 : 0.2, aimAngle: 0, aimDist: 8, buttons: 0 };
}

/**
 * What the sandbox's panel is asked for on frame `f` — the same asks, whole state or filtered: a gun, a bot more, a
 * truck; another body taken — a teammate's, then one of the other side's, wherever it is: the picker lists everyone
 * (the roster) —, the player's own taken back; a bot less; the yard restarted.
 */
function panel(game: Game, f: number): void {
  const roster: RosterHost = { state: game.sim.state, dispatch: (a) => game.dispatch(a) };
  if (f === 45) game.dispatch({ type: "give", id: game.localId, item: "scattergun" });
  if (f === 75) expect(addBot(roster, 1, game.homeId)).toBeGreaterThan(0);
  if (f === 90) {
    const me = game.sim.soldier(game.localId)!;
    expect(game.dispatch({ type: "spawnVehicle", def: "pickup", x: me.x + 6, y: me.y, angle: 0.4 })).toBeGreaterThan(0);
  }
  const rows = rosterOf(game.sim.state);
  if (f === 150) expect(game.takeControl(rows.find((r) => r.isBot && r.team === 0)!.id)).toBe(true);
  if (f === 210) expect(game.takeControl(rows.filter((r) => r.isBot && r.team === 1).at(-1)!.id)).toBe(true);
  if (f === 290) expect(game.takeControl(game.homeId)).toBe(true);
  if (f === 330) expect(removeBot(roster, 1, game.homeId)).toBeGreaterThan(0);
  if (f === 420) game.restart();
}

interface Case {
  readonly name: string;
  readonly options: GameOptions;
  readonly frames: number;
  readonly hands: (f: number) => Partial<Command>;
  /** Where the player is put as the match opens: in the middle of it (none: where its mode put it). */
  readonly from?: { readonly x: number; readonly y: number };
  readonly asks?: (game: Game, f: number) => void;
  /** The frame on which the panel and the picker are opened on the way (and read: `menusPrint`), besides at the end. */
  readonly menusAt?: number;
  /** What the match must have shown, at the least: soldier-frames out of the replica; kinds of cue played; frames with a mark over a guard, and with a fan open. */
  readonly hidden: number;
  readonly cues: number;
  readonly marks?: number;
  readonly fans?: number;
}

const CASES: readonly Case[] = [
  { name: "the sandbox", options: { map: DUST_YARD, bots: [2, 3], seed: 9, settings: { botsAi: true } }, frames: 60 * 9, hands, from: { x: 32.5, y: 17.5 }, asks: panel, menusAt: 250, hidden: 300, cues: 8 },
  { name: "Team Deathmatch", options: { map: DUST_YARD, mode: "tdm", bots: [2, 4], seed: 31 }, frames: 60 * 9, hands, from: { x: 32.5, y: 17.5 }, hidden: 300, cues: 8 },
  { name: "Deathmatch", options: { map: DUST_YARD, mode: "dm", bots: [5], seed: 5 }, frames: 60 * 9, hands, from: { x: 32.5, y: 17.5 }, hidden: 300, cues: 8 },
  { name: "Heist", options: { map: HEIST_TEST, mode: "heist", seed: 7 }, frames: 60 * 8, hands: thief, hidden: 50, cues: 2, marks: 100, fans: 60 },
];

interface Run {
  readonly frames: HudPrint[];
  /** The match as it is, frame by frame: the hash of the state that is stepped. */
  readonly truth: number[];
  /** The kill feed's rows, in the order they came. */
  readonly feed: string[];
  /** The sandbox panel and the take-control picker, as read on the way (`Case.menusAt`) and at the end. */
  readonly menus: string;
  /** What the audio played, by cue. */
  readonly played: Readonly<Record<string, number>>;
  /** Soldier-frames out of the replica: how much the filter hid. */
  hidden: number;
}

/** One run of `c`: its client sent the whole, or what its player may know. */
function play(c: Case, filtered: boolean): Run {
  const page = (dom = installFakeDom("?manual"));
  const random = Math.random;
  Math.random = sameThrows();
  try {
    const { game, input } = games.make({ prefs: {}, ...c.options, ...(filtered ? { filtered: true } : {}) });
    (DEBUG_EXT.audio?.unlock as (() => string) | undefined)?.();
    const truth = game.authority;
    const ui = page.document.getElementById("ui") as FakeElement;
    const read = hudReader(ui);
    if (c.from) game.teleport(c.from.x, c.from.y);
    const run: Run = { frames: [], truth: [], feed: [], menus: "", played: {}, hidden: 0 };
    const menus: string[] = [];
    let rows: readonly string[] = [];
    const deadSince = new Map<number, number>();
    for (let f = 0; f < c.frames; f++) {
      game.forced = c.hands(f);
      c.asks?.(game, f);
      // (Read on the way too: while the player plays a body of the other side, its own is not one its client need hold.)
      if (f === c.menusAt) menus.push(menusPrint(ui, game, false));
      // The scoreboard, held open every other second.
      keyHeld(input, "scoreboard", f % 120 >= 60);
      // (Every context the page made — the world's and the interface's —, a tenth of a second at a time: a clock
      // that stands still never ends a voice, and the fake's walks every node it ever made.)
      if (f % 6 === 5) for (const ctx of FakeAudioContext.made) ctx.advance(0.1);
      game.advance(1 / 60, true);
      run.truth.push(truth.stateHash());
      if (filtered) {
        run.hidden += truth.state.soldiers.length - game.sim.state.soldiers.length;
        const amiss = ghosts(game.sim, truth, f, deadSince);
        if (amiss.length > 0) expect(amiss).toEqual([]);
      }
      const print = read();
      run.frames.push(print);
      run.feed.push(...newRows(rows, print.feed));
      rows = print.feed;
    }
    menus.push(menusPrint(ui, game));
    const played = (DEBUG_EXT.audio?.stats as (() => { played: Record<string, number> }) | undefined)?.().played ?? {};
    game.dispose();
    return { ...run, menus: menus.join("\n"), played };
  } finally {
    Math.random = random;
    page.restore();
    dom = null;
  }
}

/** The rows `now` has that `before` had not: a feed takes rows at its end and lets them go at its head. */
function newRows(before: readonly string[], now: readonly string[]): string[] {
  for (let kept = Math.min(before.length, now.length); kept > 0; kept--) {
    if (before.slice(before.length - kept).every((row, i) => row === now[i])) return now.slice(kept);
  }
  return [...now];
}

function keyHeld(input: ScriptedInput, action: "scoreboard", down: boolean): void {
  if (down) input.down.add(action);
  else input.down.delete(action);
}

/** The frames on which part `part` of the two runs' prints differs. */
const apart = (a: readonly HudPrint[], b: readonly HudPrint[], part: "own" | "match" | "eye"): number[] => a.flatMap((x, f) => (x[part] === b[f]![part] ? [] : [f]));

describe("a filtered client is whole: every mode, the real HUD and the real audio", () => {
  for (const c of CASES) {
    test(`${c.name}: nothing thrown, no ghost drawn, and the HUD prints what it prints of the whole`, async () => {
      await withFakeAudio(async () => {
        const all = play(c, false);
        const part = play(c, true);
        // One match, played twice.
        const split = all.truth.findIndex((h, f) => h !== part.truth[f]);
        expect({ "first frame at which the two matches differ": split }).toEqual({ "first frame at which the two matches differ": -1 });
        expect(part.hidden).toBeGreaterThan(c.hidden);

        // The player's own print, and the match's: the same, frame for frame.
        for (const what of ["own", "match"] as const) {
          const frames = apart(all.frames, part.frames, what);
          if (frames.length > 0) {
            const f = frames[0]!;
            expect({ what, frames: frames.length, first: f, filtered: part.frames[f]![what] }).toEqual({ what, frames: 0, first: f, filtered: all.frames[f]![what] });
          }
        }
        // What depends on the eye: the same, but for a frame at the edge of sight.
        const eye = apart(all.frames, part.frames, "eye");
        expect(eye.length).toBeLessThanOrEqual(c.frames * 0.02);
        // … each thing where it stood, to a hair: the camera's kick has dice of its own (client/systems/effects-guns.ts),
        // thrown with every effect's, and a body is drawn at its tick's place the frame it enters the state.
        const placed = all.frames.map((p, f) => placedApart(p, part.frames[f]!));
        expect(placed.filter((px) => px > 4).length).toBeLessThanOrEqual(c.frames * 0.01);

        // The sounds: the same cues, as often — but running steps at the edge of earshot (a server sends a step its
        // player's ear makes out; a client that holds the whole lets a fainter one sound), and a ricochet's dice.
        const cues = (played: Readonly<Record<string, number>>): Map<string, number> => new Map(Object.entries(played).filter(([k]) => !/[:@]/.test(k)));
        const [heard, kept] = [cues(all.played), cues(part.played)];
        for (const name of new Set([...heard.keys(), ...kept.keys()])) {
          const [a, b] = [heard.get(name) ?? 0, kept.get(name) ?? 0];
          // (A ricochet is a die thrown for each wall strike heard, from the audio's own sequence: a client that hears
          // fewer far strikes throws its dice for others — a couple either way.)
          const same = name === "step" ? b <= a + 1 && b >= a * 0.75 : Math.abs(a - b) <= (name === "ricochet" ? 2 : 1);
          if (!same) expect({ cue: name, filtered: b }).toEqual({ cue: name, filtered: a });
        }
        expect(heard.size).toBeGreaterThan(c.cues);

        if (Bun.env.WHOLE_TALLY) {
          const off = [...new Set([...heard.keys(), ...kept.keys()])].filter((k) => heard.get(k) !== kept.get(k)).map((k) => `${k} ${heard.get(k) ?? 0}→${kept.get(k) ?? 0}`);
          process.stderr.write(`${c.name}: ${part.hidden} soldier-frames hidden; the eye's print apart on ${eye.length} of ${c.frames} frames; placed ${Math.max(...placed).toFixed(1)} px apart at most; ${all.feed.length} rows in the feed; ${all.frames.filter((p) => p.marks > 0).length} frames with marks, ${all.frames.filter((p) => p.fans > 0).length} with a fan; ${heard.size} cues, apart: ${off.join(", ") || "none"}\n${Bun.env.WHOLE_TALLY === "menus" ? `${all.menus}\n` : ""}`);
        }

        // The kill feed: the same rows, in the same order.
        expect(part.feed).toEqual(all.feed);
        // The sandbox panel and the take-control picker list the same soldiers.
        expect(part.menus).toBe(all.menus);
        expect(all.menus.length).toBeGreaterThan(40);

        // Heist: the marks over the guards the eye sees, and the fan of each one noticing the thief, were there to compare.
        if (c.marks !== undefined) expect(all.frames.filter((p) => p.marks > 0).length).toBeGreaterThan(c.marks);
        if (c.fans !== undefined) expect(all.frames.filter((p) => p.fans > 0).length).toBeGreaterThan(c.fans);
      });
    });
  }
});
