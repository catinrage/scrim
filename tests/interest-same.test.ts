/**
 * What a player sees and hears does not change behind the filter (docs/plan M7: "an enemy that leaves sight is
 * removed as the fog of war removes it today, with its fade; one that enters appears as today"; "sounds of unseen
 * things still play from where they were heard"): the same match played twice by the real `Game` through its own
 * server (client/listen.ts) — sent the whole, as single player is, and sent only what its player may know
 * (`GameOptions.filtered`: the interest filter, sim/interest/) — with the same commands tick for tick, so the two
 * matches are one. In every mode: a free-for-all, a team deathmatch, the sandbox, a heist. (The HUD's own print in
 * each, frame for frame: tests/interest-whole.test.ts.)
 *
 * - **The living**: frame for frame, how much of every soldier's body shows is the same — the client's own fog hid
 *   before what the server now leaves out, and a body fades out and in as it did. (To a frame: the client's fog looks
 *   from where the picture has the eye, between two ticks — client/visibility.ts —, a server from where the tick left
 *   it; so with the player on the move a body can start to fade a frame sooner: STEP.)
 * - **The fallen**: who lies dead, and the bodies left behind, show the same — a fall waits for its tracer, a body
 *   lies as long, the oldest of too many goes —, but for a body nobody saw fall: the client lays it where the server
 *   says it fell, not where its own fall would have carried it, so at the very edge of sight it can show a frame
 *   sooner or later.
 * - **The torches**: whose light is thrown into the frame.
 * - **The flashes**: the lights of what happens — a muzzle's flash, a blast's — burn in the same frames.
 * - **The HUD**: the kill feed's rows, the hit markers and numbers, the rings of sounds unseen (ui/ui-events.ts) —
 *   a ring wherever one rang, within a gap (not one for one: several walking together out of sight ring as one place
 *   to a client that is not told who walks).
 * - **The sounds**: every event of the match is held against the audio's own mapping (audio/cues.ts) — one that
 *   would have made a sound the local ear makes out (audio/spatial.ts: its level in the open at the listener,
 *   PING_HEARD or more) reached the client: whole, or as its `sound` or `heard`.
 *
 * And the filtered run is a whole match on **a replica with holes** (M7 "nothing on the client may throw or draw a
 * ghost"): every frame, the replica is what was sent and nothing else, what still shows of a body gone from it is on
 * its way out or lies dead, and nobody stands who is dead nor lies who is alive.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { CUE_INFO, cuesFor, type Cue, type CueWorld } from "../src/audio/cues";
import { distanceGain } from "../src/audio/spatial";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game, GameOptions } from "../src/client/game";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { BUTTON, type Command } from "../src/sim/command";
import { DUMMY } from "../src/sim/dummies";
import type { SimEvent, SimEventMap, SimEventType } from "../src/sim/events";
import type { Sim } from "../src/sim/sim";
import { PING_GAP, PING_HEARD, PING_NEAR, UiEvents, type Listener } from "../src/ui/ui-events";
import { gamesToEnd } from "./game-fixtures";
import { knows } from "./interest-oracle";

setDefaultTimeout(180_000);
const games = gamesToEnd();
afterEach(() => games.end());

interface SoldierExt {
  stats(): { drawn: number; hidden: number; corpses: number; flashlights: number };
  seen(id: number): number | null;
  fallen(id: number): boolean;
  fading(): { id: number; seen: number }[];
  corpsesShown(): number[];
  torches(): number[];
}
const ext = (): SoldierExt => DEBUG_EXT.soldier as unknown as SoldierExt;
/** The effects' lights that burn (a muzzle's flash, a blast's) and the shocks that run, this frame. */
const flashes = (): { lights: number; shocks: number } => (DEBUG_EXT.effects as unknown as { stats(): { lights: number; shocks: number } }).stats();

/** How far apart a body's showing may be in a frame: a fade one frame ahead (client/systems/soldiers.ts SEEN_RATE at 60 fps: 0.21 of it a frame). */
const STEP = 0.25;

/** The player's hands on frame `f`: every field of its command pinned, so nothing of the picture (the camera) is in it. */
function hands(f: number): Partial<Command> {
  const turn = f * 0.011;
  return { moveX: Math.cos(f * 0.007), moveY: Math.sin(f * 0.013), aimAngle: turn, aimDist: 9, buttons: f % 90 < 30 ? BUTTON.Fire : 0 };
}

/** A thief's hands: it runs for the office, in the open — it will be seen. */
function thief(f: number): Partial<Command> {
  return { moveX: 1, moveY: f % 120 < 60 ? -0.2 : 0.2, aimAngle: 0, aimDist: 8, buttons: 0 };
}

interface Frame {
  /** The match as it is: its state's hash. */
  truth: number;
  /** How much of each living soldier's body shows (0: nothing), by id: as the fog shows it, fading where it stood once it is gone from the state. */
  living: Map<number, number>;
  /** The fallen that show: each soldier lying dead (how much of it), each body left behind that is drawn (1) — "id", or "id+" for a body left behind. */
  lying: Map<string, number>;
  /**
   * Whose torches throw their light into the frame — of the soldiers the player may know of (on a whole state the
   * client lights every torch in the match, wherever it is: one whose light is nowhere on the player's screen makes
   * no difference to the picture).
   */
  torches: string;
  /** How many of the effects' lights burn in the frame — a muzzle's flash, a blast's —, and how many shocks run. */
  lights: number;
  shocks: number;
}

/** The HUD's event model on `game`'s sim, with the game's own fog for eyes. */
function hud(game: Game): UiEvents {
  const listener: Listener = {
    localId: game.localId,
    soundPings: true,
    ear: () => {
      const me = game.sim.soldier(game.localId);
      return me ? { x: me.x, y: me.y } : null;
    },
    canSee: (x, y, z) => game.visibility.canSee(x, y, z),
    canSeeSoldier: (x, y, eyeZ, id) => game.visibility.canSeeSoldier(x, y, eyeZ, id),
  };
  return new UiEvents(game.sim, listener);
}

/** A ring the HUD started for a sound unseen: its kind, where, and on which frame. */
interface Ring {
  readonly kind: string;
  readonly x: number;
  readonly y: number;
  readonly f: number;
}

/** How many frames apart two rings of one place are one sound's: a gap (ui/ui-events.ts PING_GAP), and a frame or two of the fog's. */
const RING_FRAMES = Math.ceil(PING_GAP * 60) + 2;

/** The rings of `a` that have none of their kind in `b` at their place (PING_NEAR m, and a step of whoever made it) within a gap. */
const unrung = (a: readonly Ring[], b: readonly Ring[]): Ring[] => a.filter((r) => !b.some((o) => o.kind === r.kind && Math.abs(o.f - r.f) <= RING_FRAMES && Math.hypot(o.x - r.x, o.y - r.y) <= PING_NEAR + 0.5));

interface Run {
  frames: Frame[];
  /** What the HUD showed: the kill feed's rows in order, the rings it started, the hit numbers and markers. */
  feed: string[];
  rings: Ring[];
  hits: number;
  markers: number;
  /** Soldier-frames out of the replica (a filtered run's): how much the filter hid. */
  hidden: number;
  /** The sounds the local ear would have made out of events the client was not sent (a filtered run's). */
  lost: string[];
  /** How many events came as their sound; how many the match made in all, and how many of them came whole. */
  heard: number;
  raw: number;
  whole: number;
}

/** The match as the audio would have heard it whole: the server's own soldiers and floor, the local player's ears. */
function wholeWorld(sim: Sim, localId: number): CueWorld {
  return {
    localId,
    floorSurface: (x, y) => sim.map.floorSurface(Math.floor(x), Math.floor(y)),
    soldierAt: (id) => sim.soldier(id) ?? null,
    dummyAt: (id) => sim.world.all(DUMMY).find((d) => d.id === id) ?? null,
    random: () => 0,
  };
}

const cues: Cue[] = [];

/** An event as a sim hands it out, with its stamp. */
interface Stamped {
  readonly type: SimEventType;
  readonly payload: SimEventMap[SimEventType];
  readonly tick: number;
  readonly seq: number;
}
const stampOf = (tick: number, seq: number): string => `${tick}:${seq}`;

/**
 * The match's events since the last frame (`raw`: its server's sim's) against what the client was given of them
 * (`got`: its replica's, by stamp): the sounds of those it was not given that its ear would have made out, into `run`.
 */
function listen(run: Run, truth: Sim, raw: readonly Stamped[], got: ReadonlyMap<string, string>, localId: number): void {
  const me = truth.soldier(localId);
  if (!me) return;
  const world = wholeWorld(truth, localId);
  for (const e of raw) {
    run.raw++;
    const as = got.get(stampOf(e.tick, e.seq));
    if (as === e.type) run.whole++;
    if (as === "sound" || as === "heard") run.heard++;
    if (as !== undefined) continue;
    cues.length = 0;
    cuesFor({ type: e.type, ...e.payload } as SimEvent, world, cues);
    for (const cue of cues) {
      if (!cue.positional) continue;
      const reach = CUE_INFO[cue.name].reach;
      const far = Math.hypot(cue.x - me.x, cue.y - me.y);
      const level = distanceGain(far, reach.half, reach.max) * cue.gain;
      if (level >= PING_HEARD) run.lost.push(`tick ${e.tick}: ${e.type} → "${cue.name}" ${far.toFixed(1)} m off, level ${level.toFixed(3)}`);
    }
  }
}

/** Is a body known so (tests/interest-oracle.ts `knows`) sent with its light? */
const lights = (how: string): boolean => ["own", "friend", "open", "eyes"].includes(how) || how.includes("light");

/** One run: `frames` frames of the session; its client sent the whole, or what its player may know. */
function play(c: Case, filtered: boolean): Run {
  const { game } = games.make({ ...c.options, ...(filtered ? { filtered: true } : {}) });
  // The match as it is: the server's own sim. Its events, and the ones the client's replica hands on, by their stamps.
  const truth = game.authority;
  const raw: Stamped[] = [];
  const got = new Map<string, string>();
  truth.events.onAny((type, payload, stamp) => void raw.push({ type, payload, tick: stamp.tick, seq: stamp.seq }));
  game.sim.events.onAny((type, _payload, stamp) => void got.set(stampOf(stamp.tick, stamp.seq), type));
  if (c.from) game.teleport(c.from.x, c.from.y);
  const run: Run = { frames: [], feed: [], rings: [], hits: 0, markers: 0, hidden: 0, lost: [], heard: 0, raw: 0, whole: 0 };
  const ui = hud(game);
  const rows = new Set<unknown>();
  const deadSince = new Map<number, number>();
  for (let f = 0; f < c.frames; f++) {
    game.forced = (c.hands ?? hands)(f);
    game.advance(1 / 60, true);
    const sim = truth;
    if (filtered) {
      listen(run, truth, raw, got, game.localId);
      holes(run, game.sim, truth, f, deadSince);
    }
    raw.length = 0;
    got.clear();
    // How much of each soldier shows: its body in the state, or one gone from it that still shows.
    const shown = new Map<number, number>();
    for (const s of sim.state.soldiers) shown.set(s.id, ext().seen(s.id) ?? 0);
    for (const fd of ext().fading()) shown.set(fd.id, Math.max(shown.get(fd.id) ?? 0, fd.seen));
    const living = new Map<number, number>();
    const lying = new Map<string, number>();
    for (const s of sim.state.soldiers) {
      const amount = shown.get(s.id) ?? 0;
      if (s.alive) living.set(s.id, amount);
      else if (amount > 0.02) lying.set(`${s.id}`, amount);
    }
    for (const id of ext().corpsesShown()) lying.set(`${id}+`, 1);
    const me = sim.soldier(game.localId);
    // (The torches whose light the player may have: of the bodies it sees, its friends', or whose light falls on its
    // screen — a body its team or its ears know of is sent without its light: M8b hardening. A torch whose light falls
    // nowhere it looks changes nothing of the frame.)
    const torches = ext()
      .torches()
      .filter((id) => !me || !sim.soldier(id) || lights(knows(sim, me, sim.soldier(id)!)))
      .sort((a, b) => a - b)
      .join();
    const fx = flashes();
    run.frames.push({ truth: sim.stateHash(), living, lying, torches, lights: fx.lights, shocks: fx.shocks });
    // The HUD's frame: the rings it starts, the rows its feed gains.
    for (const p of ui.newPings) run.rings.push({ kind: p.kind, x: p.x, y: p.y, f });
    ui.newPings.length = 0;
    ui.update(1 / 60);
    for (const row of ui.feed) {
      if (rows.has(row)) continue;
      rows.add(row);
      run.feed.push(`${row.killer} [${row.source}] ${row.victim}`);
    }
  }
  run.hits = ui.counts.hits;
  run.markers = ui.counts.markers;
  ui.dispose();
  game.dispose();
  return run;
}

/** A frame of a replica with holes (see the file's comment): the client stands by what it was sent. */
function holes(run: Run, replica: Sim, truth: Sim, f: number, deadSince: Map<number, number>): void {
  const st = replica.state;
  expect(st.tick).toBe(truth.state.tick);
  // Everyone's row, whoever's body is not there; nothing of the server's own.
  expect(st.roster?.length).toBe(truth.state.soldiers.filter((s) => !s.summon).length);
  expect([st.rng, st.nextId]).toEqual([0, 0]);
  run.hidden += truth.state.soldiers.length - st.soldiers.length;
  const held = new Set(st.soldiers.map((s) => s.id));
  // What still shows of a body gone from the state: one on its way out, or one that lies dead.
  for (const fd of ext().fading()) {
    expect({ f, id: fd.id, held: held.has(fd.id) }).toEqual({ f, id: fd.id, held: false });
    if (!ext().fallen(fd.id)) expect({ f, id: fd.id, fadingOut: fd.seen < 1 }).toEqual({ f, id: fd.id, fadingOut: true });
  }
  // Nobody stands who is dead (a fall may wait a moment for its tracer), nobody lies who is alive.
  for (const s of st.soldiers) {
    if (s.alive) {
      deadSince.delete(s.id);
      expect({ f, id: s.id, fallen: ext().fallen(s.id) }).toEqual({ f, id: s.id, fallen: false });
    } else {
      const since = deadSince.get(s.id) ?? f;
      deadSince.set(s.id, since);
      if (f - since > 30) expect({ f, id: s.id, fallen: ext().fallen(s.id) }).toEqual({ f, id: s.id, fallen: true });
    }
  }
  const stats = ext().stats();
  expect(stats.drawn + stats.hidden).toBeLessThanOrEqual(st.soldiers.length + ext().fading().length);
}

interface Case {
  readonly name: string;
  readonly options: GameOptions;
  /** Where the player is put as the match opens: in the middle of it (none: where its mode put it). */
  readonly from?: { readonly x: number; readonly y: number };
  /** The player's hands, frame by frame, where they are not the usual ones (`hands`). */
  readonly hands?: (f: number) => Partial<Command>;
  readonly frames: number;
  /**
   * What the match must have shown, at the least, for the comparison to mean anything: body-frames in a fade, fallen
   * body-frames, sounds heard unseen, frames lit by a flash, rows of the kill feed, soldier-frames out of the replica.
   */
  readonly fades: number;
  readonly bodies: number;
  readonly sounds: number;
  readonly lit: number;
  readonly feed: number;
  readonly hidden: number;
  /** The rings of sounds unseen it must have drawn, at the least (absent: one). */
  readonly rings?: number;
}

/** Every mode: a free-for-all, teams in the dark, the sandbox with its bots at war, a heist. */
const CASES: readonly Case[] = [
  { name: "a free-for-all on Dust Yard", options: { map: DUST_YARD, mode: "dm", bots: [5], seed: 5 }, from: { x: 32.5, y: 17.5 }, frames: 60 * 12, fades: 21, bodies: 101, sounds: 21, lit: 31, feed: 3, hidden: 501 },
  // (Seed 32: since the flashlight became a lamp on the shoulder, seed 31's first 12 s have no shot the player hears unseen.)
  { name: "a team deathmatch at midnight with no moon, torches on", options: { map: DUST_YARD, mode: "tdm", bots: [2, 4], seed: 32, settings: { timeOfDay: 0, moonlight: 0 } }, from: { x: 32.5, y: 17.5 }, frames: 60 * 12, fades: 21, bodies: 101, sounds: 21, lit: 31, feed: 3, hidden: 501 },
  { name: "the sandbox, three of the other side walking in on the player's two", options: { map: DUST_YARD, bots: [2, 3], seed: 9, settings: { botsAi: true } }, from: { x: 32.5, y: 17.5 }, frames: 60 * 12, fades: 21, bodies: 101, sounds: 21, lit: 31, feed: 3, hidden: 501 },
  // (Nobody is armed to kill in a heist's first minute: no flash, no body, no row — guards in and out of sight, their steps, the alarm, the taser.
  // Its only rings were the guards' steps, and a step rings nowhere now: heard, never drawn — ui/ui-events.ts PING_RINGS.)
  { name: "a heist: the thief runs for the office in the open, is noticed, hunted and caught", options: { map: HEIST_TEST, mode: "heist", seed: 7 }, hands: thief, frames: 60 * 16, fades: 21, bodies: 0, sounds: 10, lit: 0, feed: 0, hidden: 50, rings: 0 },
];

describe("what a player sees and hears is what it did, whole state or filtered", () => {
  for (const c of CASES) {
    test(`${c.name}: frame for frame each body shows as much, the fallen lie where they did, and no sound is lost`, () => {
      const all = play(c, false);
      const whole = all.frames;
      const filtered = play(c, true);
      const holes = filtered.frames;
      // One match, played twice: the sim that is stepped is the same, tick for tick.
      const apart = whole.findIndex((w, f) => w.truth !== holes[f]!.truth);
      expect({ "first frame at which the two matches differ": apart }).toEqual({ "first frame at which the two matches differ": -1 });

      // The living: the same, frame for frame.
      let fades = 0;
      let ahead = 0;
      const off: string[] = [];
      for (let f = 0; f < whole.length; f++) {
        for (const [id, a] of whole[f]!.living) {
          const b = holes[f]!.living.get(id) ?? 0;
          if ((a > 0.02 && a < 0.98) || (b > 0.02 && b < 0.98)) fades++;
          if (Math.abs(a - b) > 0.02) ahead++;
          if (Math.abs(a - b) > STEP) off.push(`frame ${f}: soldier ${id} shows ${a.toFixed(2)} whole, ${b.toFixed(2)} filtered`);
        }
      }
      expect(off).toEqual([]);

      // The fallen: the same bodies lie in the frame, but for one at the edge of sight that nobody saw fall.
      let bodies = 0;
      const amiss: string[] = [];
      for (let f = 0; f < whole.length; f++) {
        const a = whole[f]!.lying;
        const b = holes[f]!.lying;
        bodies += a.size;
        for (const key of new Set([...a.keys(), ...b.keys()])) if (Math.abs((a.get(key) ?? 0) - (b.get(key) ?? 0)) > 0.25) amiss.push(`frame ${f}: body ${key} shows ${(a.get(key) ?? 0).toFixed(2)} whole, ${(b.get(key) ?? 0).toFixed(2)} filtered`);
      }
      if (amiss.length > bodies * 0.01) expect(amiss).toEqual([]);

      // A torch's light is drawn in the same frames.
      expect(whole.flatMap((w, f) => (w.torches === holes[f]!.torches ? [] : [`frame ${f}: torches [${w.torches}] whole, [${holes[f]!.torches}] filtered`]))).toEqual([]);

      // The lights of what happens — a muzzle's flash, a blast's — burn in the same frames, and the shocks run in them.
      const lights = whole.flatMap((w, f) => (w.lights === holes[f]!.lights && w.shocks === holes[f]!.shocks ? [] : [`frame ${f}: ${w.lights} lights and ${w.shocks} shocks whole, ${holes[f]!.lights} and ${holes[f]!.shocks} filtered`]));
      // (But for a flash at the very edge of sight: a client draws it at the rig's own muzzle, a little off the sim's.)
      const lit = whole.filter((w) => w.lights > 0).length;
      if (lights.length > lit * 0.02) expect(lights).toEqual([]);

      // The HUD showed the same: who killed whom with what, in order; its own hits; a ring for each sound unseen.
      expect(filtered.feed).toEqual(all.feed);
      expect({ hits: filtered.hits, markers: filtered.markers }).toEqual({ hits: all.hits, markers: all.markers });
      // The rings: where one rang, one rings — at that place, within a gap. (Not one for one: a sound a server sends
      // in an unseen event's place names nobody, so what rings out of one place within a gap is one ring — ui/ui-events.ts
      // `rangNear` —, where a client that holds the whole rings once for each of several walking together out of
      // sight: docs/ARCHITECTURE.md "what is left before single player is filtered".) And a ring is the fog's word
      // at one moment — a body just in or just out of sight —: one of a kind more or less.
      for (const kind of new Set(all.rings.map((r) => r.kind))) {
        const n = all.rings.filter((r) => r.kind === kind).length;
        const missed = unrung(all.rings, filtered.rings).filter((r) => r.kind === kind);
        const invented = unrung(filtered.rings, all.rings).filter((r) => r.kind === kind);
        // (And one more: a sound heard and not seen comes from its place on a metre's grid — M8b hardening —, so one at the
        // very edge of hearing may ring from there or not.)
        if (missed.length + invented.length > 2 + n * 0.05) expect({ kind, missed, invented }).toEqual({ kind, missed: [], invented: [] });
        // (The count less those: what rings twice for one sound.)
        expect({ kind, rings: filtered.rings.filter((r) => r.kind === kind).length <= n + 1 + invented.length }).toEqual({ kind, rings: true });
      }
      expect(all.feed.length).toBeGreaterThanOrEqual(c.feed);
      expect(all.rings.length).toBeGreaterThanOrEqual(c.rings ?? 1);

      // Every sound its ear makes out reached it, seen or not.
      expect(filtered.lost).toEqual([]);

      if (Bun.env.SAME_TALLY) process.stderr.write(`${c.name}: ${fades} living body-frames in a fade, ${ahead} of them a frame ahead, none apart; ${bodies} fallen body-frames, ${amiss.length} apart; ${lit} frames with a flash's light, ${lights.length} apart; ${filtered.heard} sounds for events unseen, ${filtered.whole} events whole of ${filtered.raw}; ${all.feed.length} rows in the feed; ${all.rings.length} rings whole, ${filtered.rings.length} filtered; ${filtered.hidden} soldier-frames hidden\n`);
      // (The match did show and sound it: bodies went in and out of sight, the fallen lay in the frame, sounds stood in for events, and far more events were never sent at all.)
      expect(fades).toBeGreaterThanOrEqual(c.fades);
      expect(bodies).toBeGreaterThanOrEqual(c.bodies);
      expect(filtered.heard).toBeGreaterThanOrEqual(c.sounds);
      expect(lit).toBeGreaterThanOrEqual(c.lit);
      expect(filtered.raw).toBeGreaterThan(filtered.whole + filtered.heard);
      expect(filtered.hidden).toBeGreaterThanOrEqual(c.hidden);
    });
  }
});
