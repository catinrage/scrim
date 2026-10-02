/**
 * Single player through the page's server (client/listen.ts; docs/plan
 * principle 1, D2): nothing a player sees or hears changes. The real `Game` —
 * its systems, its frames, its sounds — plays the same session twice: on a
 * sim stepped in the page (`GameOptions.local`: the way it was) and as a
 * replica of a server at the other end of a loopback link (the way it is),
 * once more with every message through a JSON round trip. Frame for frame:
 *
 * - the picture is the same: every part of the `FrameView` handed to the
 *   renderer — the entities, the lights, both particle batches, the decals,
 *   the camera, the sky, the fog, the post chain — bit for bit;
 * - the state is the same (the canonical hash), and the replica is the
 *   server's equal;
 * - the game's listeners heard the same events, each with the same stamp;
 * - the same sounds were played: the audio's own count of every cue, voice
 *   and source (its dice — a ricochet now and then, the ambience's birds —
 *   are `Math.random`, held to the same throws for each run here).
 *
 * In every mode — the sandbox on Dust Valley, Team Deathmatch, Deathmatch,
 * Heist — through a session that runs, fires, throws, asks the sandbox
 * panel for things (an item, a bot more and a bot less, a vehicle, the hour,
 * the weather), takes control of a bot and comes back, restarts, pauses and
 * plays on in slow motion.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game, GameOptions } from "../src/client/game";
import { ReplicaDriver } from "../src/client/replica-driver";
import { mapById } from "../src/maps";
import type { FrameView } from "../src/render/frame";
import { hashValue } from "../src/sim/hash";
import type { MatchServer } from "../src/server/match-server";
import { addBot, removeBot } from "../src/ui/roster";
import { FakeAudioContext, withFakeAudio } from "./fake-audio";
import { gamesToEnd, type ScriptedInput } from "./game-fixtures";
import { knownState } from "../src/net/state-plan";

const games = gamesToEnd();
afterEach(() => games.end());

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

/** A digest of anything a frame holds: numbers by their bits (−0 as 0), typed arrays by their values, records key by key. */
function digest(value: unknown): number {
  let h = 0x811c9dc5;
  const mix = (x: number): void => {
    h = Math.imul(h ^ (x | 0), 0x01000193);
  };
  const number = (v: number): void => {
    f64[0] = v === 0 ? 0 : v;
    mix(u32[0]!);
    mix(u32[1]!);
  };
  const walk = (v: unknown, depth: number): void => {
    if (v === null || v === undefined) return mix(1);
    if (typeof v === "number") return number(v);
    if (typeof v === "boolean") return mix(v ? 2 : 3);
    if (typeof v === "string") {
      mix(v.length);
      for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i));
      return;
    }
    if (typeof v !== "object" || depth > 12) return;
    if (ArrayBuffer.isView(v)) {
      const a = v as unknown as ArrayLike<number>;
      mix(a.length);
      for (let i = 0; i < a.length; i++) number(a[i]!);
      return;
    }
    if (Array.isArray(v)) {
      mix(v.length);
      for (const x of v) walk(x, depth + 1);
      return;
    }
    for (const k of Object.keys(v)) {
      walk(k, depth);
      walk((v as Record<string, unknown>)[k], depth + 1);
    }
  };
  walk(value, 0);
  return h >>> 0;
}

/** Floats a particle (render/frame.ts `ParticleBatch`). */
const PARTICLE_FLOATS = 12;

/** A frame as its parts' digests (a particle batch: the particles it holds, not what its buffer held before). */
function frameParts(view: FrameView): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, part] of Object.entries(view)) {
    const batch = part as { data?: unknown; count?: unknown } | null;
    if (batch && batch.data instanceof Float32Array && typeof batch.count === "number") out[key] = digest([batch.count, batch.data.subarray(0, batch.count * PARTICLE_FLOATS)]);
    else out[key] = digest(part);
  }
  return out;
}

/** What one frame of a run left: the picture's parts, the state, the events heard on the way to it, the sounds played so far. */
interface Frame {
  readonly parts: Record<string, number>;
  readonly state: number;
  readonly tick: number;
  readonly localId: number;
  /** A digest of every event the game's sim handed its listeners this frame, stamps and all. */
  readonly events: number;
  /** The audio's own account so far (audio/director.ts `stats`), and how many cues it took. */
  readonly sounds: string;
  readonly cues: number;
}

/** `Math.random` as the same throws every time it is made (mulberry32): the audio's dice, alike for each run. */
function sameThrows(): () => number {
  let state = 0x5eed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The player's hands on frame `f`: running, turning the mouse, firing in bursts, a grenade now and then. */
function playing(input: ScriptedInput, f: number): void {
  input.mouseInside = true;
  input.move = { x: Math.cos(f * 0.021), y: Math.sin(f * 0.033) };
  input.mouseX = 640 + 320 * Math.cos(f * 0.05);
  input.mouseY = 360 + 210 * Math.sin(f * 0.041);
  if (f % 80 < 35) input.down.add("fire");
  else input.down.delete("fire");
  if (f % 170 === 60) input.pressedNow.add("slot4");
  if (f % 170 === 120) input.pressedNow.add("slot1");
  if (f % 200 === 150) input.pressedNow.add("reload");
}

/** What the sandbox panel and the menus are asked for on frame `f`: the same asks, whichever way the match is stepped. */
function asking(game: Game, f: number, sandbox: boolean): void {
  const s = game.settings;
  if (f === 30) Object.assign(s, { timeOfDay: 21.5, moonlight: 0.3 });
  if (f === 60) Object.assign(s, { weather: "rain", weatherIntensity: 0.8, windStrength: 6 });
  if (f === 30 || f === 60) game.applySettings();
  if (!sandbox) return;
  if (f === 45) game.dispatch({ type: "give", id: game.localId, item: "scattergun" });
  if (f === 75) expect(addBot({ state: game.sim.state, dispatch: (a) => game.dispatch(a) }, 1, game.homeId)).toBeGreaterThan(0);
  if (f === 90) expect(game.dispatch({ type: "spawnVehicle", def: "pickup", x: game.sim.soldier(game.localId)!.x + 6, y: game.sim.soldier(game.localId)!.y, angle: 0.4 })).toBeGreaterThan(0);
  if (f === 130) {
    // Take control of a teammate (the body left is its team's bot), and come back later.
    const mate = game.sim.state.soldiers.find((x) => x.isBot && x.team === 0 && x.alive);
    if (mate) expect(game.takeControl(mate.id)).toBe(true);
  }
  if (f === 190) expect(game.takeControl(game.homeId)).toBe(true);
  if (f === 215) expect(removeBot({ state: game.sim.state, dispatch: (a) => game.dispatch(a) }, 1, game.homeId)).toBeGreaterThan(0);
  if (f === 240) game.restart();
  if (f === 300) game.setPaused(true);
  if (f === 320) game.setPaused(false);
  if (f === 340) {
    s.slowMotion = 0.5;
    game.applySettings();
  }
  if (f === 400) {
    s.slowMotion = 1;
    game.applySettings();
  }
  if (f === 420) game.teleport(game.sim.soldier(game.localId)!.x + 2, game.sim.soldier(game.localId)!.y);
}

/** One run of the session: `frames` frames at 60 a second, each drawn. */
function run(options: GameOptions, frames: number, sandbox: boolean, audio: () => FakeAudioContext | undefined): Frame[] {
  const random = Math.random;
  Math.random = sameThrows();
  try {
    const { game, renderer, input } = games.make({ prefs: {}, seed: 77, ...options });
    (DEBUG_EXT.audio?.unlock as (() => string) | undefined)?.();
    const out: Frame[] = [];
    let heard = 0;
    game.sim.events.onAny((type, payload, stamp) => {
      heard = (Math.imul(heard, 31) + hashValue({ type, payload, tick: stamp.tick, seq: stamp.seq })) | 0;
    });
    for (let f = 0; f < frames; f++) {
      playing(input, f);
      asking(game, f, sandbox);
      audio()?.advance(1 / 60);
      game.advance(1 / 60);
      const view = renderer.frames.at(-1)!;
      renderer.frames.length = 0;
      const stats = (DEBUG_EXT.audio?.stats as (() => { cues: number }) | undefined)?.();
      out.push({ parts: frameParts(view), state: hashValue(knownState(game.sim.state)), tick: game.sim.state.tick, localId: game.localId, events: heard, sounds: JSON.stringify(stats ?? null), cues: stats?.cues ?? -1 });
      // Through a server, the game's sim is a replica: the server's equal after every frame, and never the same sim.
      if (game.driver instanceof ReplicaDriver) {
        const server = game.driver.server as MatchServer;
        if (server.sim === game.sim) throw new Error("the game reads the server's own sim");
        if (hashValue(knownState(server.sim.state)) !== game.sim.stateHash()) throw new Error(`frame ${f}: the replica differs from the server`);
      }
    }
    // One world at a time, as on the page: this match ends before the next one is made.
    game.dispose();
    return out;
  } finally {
    Math.random = random;
  }
}

/** Where two runs first differ, saying in what; null: nowhere. */
function difference(a: readonly Frame[], b: readonly Frame[]): string | null {
  for (let f = 0; f < a.length; f++) {
    const x = a[f]!;
    const y = b[f]!;
    if (x.tick !== y.tick) return `frame ${f}: tick ${x.tick} against ${y.tick}`;
    if (x.state !== y.state) return `frame ${f} (tick ${x.tick}): the state differs`;
    if (x.localId !== y.localId) return `frame ${f}: the player is soldier ${x.localId} against ${y.localId}`;
    const parts = Object.keys(x.parts).filter((k) => x.parts[k] !== y.parts[k]);
    if (parts.length > 0 || Object.keys(x.parts).length !== Object.keys(y.parts).length) return `frame ${f} (tick ${x.tick}): the picture differs in ${parts.join(", ")}`;
    if (x.events !== y.events) return `frame ${f} (tick ${x.tick}): other events were heard`;
    if (x.sounds !== y.sounds) return `frame ${f}: the sounds differ: ${x.sounds} against ${y.sounds}`;
  }
  return a.length === b.length ? null : "the runs are not as long";
}

interface Case {
  readonly name: string;
  readonly options: GameOptions;
  readonly frames: number;
  readonly sandbox: boolean;
}

const CASES: readonly Case[] = [
  { name: "the sandbox on Dust Valley (the page as it opens), with the panel's asks", options: { bots: [2, 3], settings: { botsAi: true } }, frames: 480, sandbox: true },
  { name: "Team Deathmatch on Dust Yard", options: { mode: "tdm", map: mapById("dust-yard"), bots: [3, 4], settings: { botsAi: true } }, frames: 420, sandbox: false },
  { name: "Deathmatch on Dust Yard", options: { mode: "dm", map: mapById("dust-yard"), settings: { botsAi: true } }, frames: 420, sandbox: false },
  { name: "Heist on the depot", options: { mode: "heist", settings: { botsAi: true } }, frames: 420, sandbox: false },
  { name: "the main menu's backdrop (a match nobody plays)", options: { mode: "tdm", map: mapById("dust-yard"), bots: [3, 3], backdrop: true, settings: { botsAi: true } }, frames: 300, sandbox: false },
];

describe("single player through the page's server: what a player sees and hears does not change", () => {
  for (const c of CASES) {
    test(
      `${c.name}: frame for frame the same picture, the same state and the same sounds as on a sim stepped in the page`,
      async () => {
        await withFakeAudio(async () => {
          const audio = (): FakeAudioContext | undefined => FakeAudioContext.made.at(-1);
          const local = run({ ...c.options, local: true }, c.frames, c.sandbox, audio);
          const served = run(c.options, c.frames, c.sandbox, audio);
          const wired = run({ ...c.options, wire: "json" }, c.frames, c.sandbox, audio);
          // The session was a session: ticks were made, things were drawn and heard, and the picture changed on the way.
          expect(local.filter((f, i) => i > 0 && f.tick !== local[i - 1]!.tick).length).toBeGreaterThan(c.frames * 0.6);
          expect(new Set(local.map((f) => f.parts.entities)).size).toBeGreaterThan(c.frames * 0.5);
          expect(local.at(-1)!.cues).toBeGreaterThan(c.sandbox ? 20 : 3);
          expect(difference(local, served)).toBeNull();
          expect(difference(local, wired)).toBeNull();
        });
      },
      120_000,
    );
  }

  test("the same run twice is the same run (what is compared is not left to chance)", async () => {
    await withFakeAudio(async () => {
      const audio = (): FakeAudioContext | undefined => FakeAudioContext.made.at(-1);
      const c = CASES[1]!;
      const a = run(c.options, 420, false, audio);
      expect(difference(a, run(c.options, 420, false, audio))).toBeNull();
      // … and another match is another picture: the digest tells them apart.
      const other = run({ ...c.options, seed: 78 }, 420, false, audio);
      expect(difference(a, other)).not.toBeNull();
    });
  }, 120_000);
});
