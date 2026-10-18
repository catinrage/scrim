/**
 * What tools/render-sounds.ts renders: every catalogued sound, plus scenes
 * and measurements that exist only offline — the flashbang's ringing and
 * muffle over time, the three ambiences, a 3 v 3 firefight with grenades
 * going off in it (the clipping check), a loudness line-up of every loud
 * sound at the same distance, the local player's own shots, and a shot 34 m
 * away (the distance delay).
 */
import { VEHICLE_JOBS } from "./vehicles";
import { Ambience } from "../../src/audio/ambience";
import { ambienceMix, emptyMix } from "../../src/audio/ambience-mix";
import { SOUNDS, syntheticRoom, type SoundSpec } from "../../src/audio/catalog";
import { CUE_INFO, makeCue, type Cue, type CueName } from "../../src/audio/cues";
import type { RoomEcho } from "../../src/audio/echoes";
import type { AudioCore } from "../../src/audio/engine";
import { playCue } from "../../src/audio/recipes";
import { SpinLoop } from "../../src/audio/spin-loops";
import { EngineLoop, ENGINE_REACH, type Bite } from "../../src/audio/engine-loops";
import { BeamLoop, BEAM_REACH, type Burning } from "../../src/audio/beam-loops";
import { DUCK } from "../../src/audio/mode-loops";
import { MODE_SOUNDS, sirenLevel } from "../../src/audio/mode-sounds";
import { NightBed } from "../../src/audio/night-bed";
import { Siren } from "../../src/audio/siren";
import { distanceDelay, emptyPlacement, place, placeDirect } from "../../src/audio/spatial";
import { EARS_SHUT_AFTER, MUFFLE_PER_DEAF, Ringing } from "../../src/audio/synth-grenades";
import { lookOf } from "../../src/client/looks";
import { STATUSES } from "../../src/sim/content";
import { ARSENAL_ITEMS } from "../../src/sim/content/arsenal";
import type { HitscanAction, ItemDef } from "../../src/sim/items/types";

/** Metres the screen shows across (15-tile view at 16:9). */
const VIEW_WIDTH = 26.7;

/** Run `fn` at `t` seconds into the sound; it gets the context time to schedule at. */
export type At = (t: number, fn: (now: number) => void) => void;

export interface Job {
  name: string;
  seconds: number;
  schedule(core: AudioCore, at: At): void;
}

type Gun = "carbine" | "scattergun" | "longshot" | "sidearm";
const GUNS: readonly Gun[] = ["carbine", "scattergun", "longshot", "sidearm"];

/** Place a cue heard at the origin and play it. */
export function play(core: AudioCore, cue: Cue, room: RoomEcho | null, blocked = false): void {
  const p = emptyPlacement();
  if (!cue.positional) placeDirect(p, cue.delay, cue.pan);
  else if (!place(p, cue.x, cue.y, 0, 0, VIEW_WIDTH, CUE_INFO[cue.name].reach, blocked, cue.delay)) return;
  playCue(core, cue, p, cue.echo ? room : null);
}

const at = (name: CueName, x: number, y: number, fields: Partial<Cue> = {}): Cue => makeCue(name, x, y, fields);

/** A point `d` metres from the listener, a little right of straight ahead. */
const spot = (d: number): [number, number] => [d * 0.5, -d * 0.866];

export function specJob(spec: SoundSpec): Job {
  return {
    name: spec.name,
    seconds: spec.seconds,
    schedule(core, when) {
      const room = spec.room ? syntheticRoom(spec.room) : null;
      const [x, y] = spot(spec.distance ?? 3);
      for (const { at: t, cue } of spec.cues) when(t, () => play(core, makeCue(cue.name, x, y, { ...cue, x, y }), room, spec.blocked));
    },
  };
}

/** Flashbang at 6 m, then the ringing and muffle following the sim's deafness curve (the `deafened` status's hold, then its fade), with shots through it. */
const BLIND: Job = {
  name: "flashbang-blind",
  seconds: 6,
  schedule(core, when) {
    const ringing = new Ringing(core);
    const bang = spot(6);
    when(0, () => {
      play(core, at("flashbang", bang[0], bang[1], { weapon: "flash", echo: true }), syntheticRoom("yard"));
      // The ears shut when the bang arrives, as the director does it.
      const arrive = core.start + distanceDelay(Math.hypot(bang[0], bang[1])) + EARS_SHUT_AFTER;
      ringing.start(1, arrive);
      core.setMuffle(1, arrive, EARS_SHUT_AFTER);
    });
    const { hold, decay } = STATUSES.get("deafened");
    for (let t = 0.1; t < 6; t += 0.1) {
      const deaf = t < hold ? 1 : Math.max(0, 1 - decay * (t - hold));
      when(t, (now) => {
        ringing.follow(deaf, now);
        core.setMuffle(Math.min(1, deaf * MUFFLE_PER_DEAF), now);
      });
    }
    for (const t of [1.0, 3.2, 5.0]) when(t, () => play(core, at("shot", -6, -8, { weapon: "carbine", echo: true }), syntheticRoom("yard")));
  },
};

function ambienceJob(name: string, hours: number, sheltered: boolean, hum: number, seconds: number): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const amb = new Ambience(core);
      const mix = ambienceMix(hours, sheltered, hum, emptyMix());
      when(0, (now) => amb.start(now));
      for (let t = 0; t < seconds; t += 0.1) when(t, (now) => amb.update(mix, now));
    },
  };
}

/** Six shooters round the listener for 4 s (the voice budget's stress test), optionally with grenades going off in it. */
function firefight(name: string, grenades: boolean): Job {
  return {
    name,
    seconds: 5,
    schedule(core, when) {
      const room = syntheticRoom("yard");
      const shooters: [number, number, Gun][] = [
        [-8, 3, "carbine"],
        [-14, -6, "scattergun"],
        [-20, 2, "longshot"],
        [12, 4, "carbine"],
        [18, -3, "sidearm"],
        [25, 8, "carbine"],
      ];
      const gap: Record<Gun, number> = { carbine: 0.1, scattergun: 0.86, longshot: 1.5, sidearm: 0.2 };
      shooters.forEach(([x, y, weapon], source) => {
        let t = Math.random() * 0.3;
        let burst = 0;
        while (t < 4) {
          when(t, () => {
            play(core, at("shot", x, y, { weapon, echo: true, source }), room);
            play(core, at("casing", x + 0.5, y + 0.8, { weapon, surface: "stone", delay: 0.3 }), null);
            const pellets = weapon === "scattergun" ? 12 : 1;
            for (let k = 0; k < pellets; k++) {
              const ix = (Math.random() - 0.5) * 30;
              const iy = (Math.random() - 0.5) * 20;
              play(core, at("impact", ix, iy, { weapon, surface: Math.random() < 0.5 ? "stone" : "sand", variant: "wall", gain: pellets > 1 ? 0.6 : 1 }), null);
            }
            if (Math.random() < 0.1) play(core, at("whizz", 0, 0, { positional: false, pan: Math.random() - 0.5 }), null);
          });
          burst++;
          t += gap[weapon];
          if (weapon === "carbine" && burst % 5 === 0) t += 0.4;
        }
      });
      if (!grenades) return;
      // An HE 2 m away while the local player fires a burst, another at 9 m, a flashbang at 12 m: the loudest
      // moments the mix can meet.
      const blast = (t: number, d: number, name: "explode" | "flashbang") =>
        when(t, () => {
          const [x, y] = spot(d);
          play(core, at(name, x, y, { weapon: name === "explode" ? "he" : "flash", echo: true }), room);
          if (name === "explode") play(core, at("debris", x, y, { surface: "stone", delay: 0.45 }), null);
        });
      blast(0.9, 2, "explode");
      for (let k = 0; k < 6; k++) when(0.85 + k * 0.1, () => play(core, at("shot", 0.3, -0.4, { weapon: "carbine", echo: true, local: true, source: 9 }), room));
      blast(2.1, 9, "explode");
      blast(3.0, 12, "flashbang");
    },
  };
}

/** One cue at `distance` m in the yard (loudness line-up: every loud sound at the same distance). */
function single(name: string, cue: Cue, distance: number, seconds: number, room: RoomEcho | null): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const [x, y] = spot(distance);
      when(0, () => play(core, { ...cue, x, y }, room));
    },
  };
}

const LINEUP_DISTANCE = 10;

/**
 * Eight rounds of an arsenal gun that fires while held, at its rate, 10 m off in the yard (catalog-arsenal.ts has its
 * single shots): what a burst sounds like — the MAC-10's buzz, the UMP-45's thump.
 */
function burstJob(def: ItemDef): Job {
  const fire = def.fire as HitscanAction;
  const gap = 60 / fire.trigger.rpm;
  const weapon = def.id;
  return {
    name: `burst-${weapon}`,
    seconds: 8 * gap + 1.2,
    schedule(core, when) {
      const [x, y] = spot(LINEUP_DISTANCE);
      for (let k = 0; k < 8; k++) when(k * gap, () => play(core, at("shot", x, y, { weapon, echo: true, source: 1 }), syntheticRoom("yard")));
    },
  };
}

/** The arsenal's automatic guns with a voice: each gets a burst job. */
const AUTOMATIC = ARSENAL_ITEMS.filter((d) => d.fire?.kind === "hitscan" && d.fire.trigger.press === "hold" && lookOf(d.id)?.sound.shot !== undefined);

const MEASUREMENTS: readonly Job[] = [
  ...GUNS.map((w) => single(`level-${w}`, at("shot", 0, 0, { weapon: w, echo: true }), LINEUP_DISTANCE, 2, syntheticRoom("yard"))),
  single("level-he", at("explode", 0, 0, { weapon: "he", echo: true }), LINEUP_DISTANCE, 3, syntheticRoom("yard")),
  single("level-flashbang", at("flashbang", 0, 0, { weapon: "flash", echo: true }), LINEUP_DISTANCE, 2, syntheticRoom("yard")),
  // The local player's own shots: the muzzle half a metre away, the loudest a gun gets.
  ...GUNS.map((w) => single(`local-${w}`, at("shot", 0, 0, { weapon: w, echo: true, local: true }), 0.5, 2, syntheticRoom("yard"))),
  ...AUTOMATIC.map(burstJob),
  // Distance delay: a shot 34 m away should arrive 34 / 343 ≈ 0.099 s after one at the ear (no room: no early echo to confuse the onset).
  single("delay-0m", at("shot", 0, 0, { weapon: "carbine" }), 0, 1, null),
  single("delay-34m", at("shot", 0, 0, { weapon: "carbine" }), 34, 1.2, null),
  // The same shot with no room at all, to compare with the yard and the tunnel.
  single("shot-carbine-dry", at("shot", 0, 0, { weapon: "carbine" }), 3, 2.2, null),
];

/**
 * A spinning gun's loops (audio/spin-loops.ts) through a scripted spin, heard `distance` m off: `script(t)` gives
 * its spin and whether it fires at t s; the loop is followed every 20 ms, as the director follows it every frame.
 * With `lockAt`, the overheat's cue as it locks there.
 */
function spinJob(name: string, weapon: string, distance: number, seconds: number, script: (t: number) => { spin: number; firing: boolean }, lockAt?: number): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const voice = lookOf(weapon)?.sound.spin;
      if (!voice) return;
      const [x, y] = spot(distance);
      const p = emptyPlacement();
      place(p, x, y, 0, 0, VIEW_WIDTH, { half: 9, max: 110 }, false);
      let loop: SpinLoop | null = null;
      for (let t = 0; t < seconds; t += 0.02) {
        const at = t;
        when(at, (now) => {
          loop ??= new SpinLoop(core, voice, now);
          const s = script(at);
          loop.follow(now, s.spin, s.firing, p);
        });
      }
      if (lockAt !== undefined) when(lockAt, () => play(core, makeCue("overheat", x, y, { weapon, variant: "lock" }), null));
    },
  };
}

/** The spin as the sim runs it: up over 0.7 s while held, down over 1.5 s let go (sim/items/spin.ts). */
function spinOf(t: number, held: readonly [number, number]): number {
  const up = Math.min(1, Math.max(0, t - held[0]) / 0.7);
  if (t <= held[1]) return up;
  const top = Math.min(1, Math.max(0, held[1] - held[0]) / 0.7);
  return Math.max(0, top - (t - held[1]) / 1.5);
}

/**
 * The minigun: its whine up, a moment at full spin, down (`m134-spin`); spun up and fired for 2.5 s — the buzz-saw
 * roar, then the whine down (`m134-fire`, and 12 m off: `m134-fire-far`); fired to its overheat — the roar cut, the
 * steam's hiss, the whine down (`m134-overheat`).
 */
const MINIGUN: readonly Job[] = [
  spinJob("m134-spin", "m134", 2, 4, (t) => ({ spin: spinOf(t, [0.1, 1.6]), firing: false })),
  spinJob("m134-fire", "m134", 2, 5.4, (t) => ({ spin: spinOf(t, [0.1, 3.3]), firing: t >= 0.8 && t < 3.3 })),
  spinJob("m134-fire-far", "m134", 12, 5.4, (t) => ({ spin: spinOf(t, [0.1, 3.3]), firing: t >= 0.8 && t < 3.3 })),
  spinJob("m134-overheat", "m134", 2, 4.4, (t) => ({ spin: spinOf(t, [0.1, 1.4]), firing: t >= 0.8 && t < 1.4 }), 1.4),
];

/**
 * A running saw's engine (audio/engine-loops.ts) through a scripted rev, heard `distance` m off: `script(t)` gives its
 * revs and what its teeth are in at t s; followed every 20 ms, as the director follows it every frame.
 */
function engineJob(name: string, weapon: string, distance: number, seconds: number, script: (t: number) => { revs: number; bite: Bite }): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const voice = lookOf(weapon)?.sound.engine;
      if (!voice) return;
      const [x, y] = spot(distance);
      const p = emptyPlacement();
      place(p, x, y, 0, 0, VIEW_WIDTH, ENGINE_REACH, false);
      let loop: EngineLoop | null = null;
      for (let t = 0; t < seconds; t += 0.02) {
        const at = t;
        when(at, (now) => {
          loop ??= new EngineLoop(core, voice, now);
          const s = script(at);
          loop.follow(now, s.revs, s.bite, p);
          if (at + 0.02 >= seconds - 0.25) loop.stop(now);
        });
      }
    },
  };
}

/** The revs as the sim runs them: up over 0.35 s while the throttle is held, down over 0.7 s let go (content/melee.ts). */
function revsOf(t: number, held: readonly [number, number]): number {
  const up = Math.min(1, Math.max(0, t - held[0]) / 0.35);
  if (t <= held[1]) return up;
  const top = Math.min(1, Math.max(0, held[1] - held[0]) / 0.35);
  return Math.max(0, top - (t - held[1]) / 0.7);
}

/**
 * The chainsaw: idling (`chainsaw-idle`); blipped twice and let go (`chainsaw-rev`); revved into a body — the engine
 * bogging, the wet chatter (`chainsaw-cut`) — and into a wall (`chainsaw-wall`); a rev 30 m off (`chainsaw-far`).
 */
const CHAINSAW: readonly Job[] = [
  engineJob("chainsaw-idle", "chainsaw", 1.5, 2.5, () => ({ revs: 0, bite: "none" })),
  engineJob("chainsaw-rev", "chainsaw", 1.5, 4, (t) => ({ revs: Math.max(revsOf(t, [0.5, 1.2]), revsOf(t, [2, 2.5])), bite: "none" })),
  engineJob("chainsaw-cut", "chainsaw", 1.5, 4, (t) => ({ revs: revsOf(t, [0.4, 3]), bite: t > 1 && t < 2.8 ? "flesh" : "none" })),
  engineJob("chainsaw-wall", "chainsaw", 1.5, 4, (t) => ({ revs: revsOf(t, [0.4, 3]), bite: t > 1 && t < 2.8 ? "wall" : "none" })),
  engineJob("chainsaw-far", "chainsaw", 30, 4, (t) => ({ revs: revsOf(t, [0.5, 3]), bite: "none" })),
];

/**
 * A beam's loops (audio/beam-loops.ts) through a scripted beam, heard `distance` m off (its end `end` m further on):
 * `script(t)` gives whether it is on and what its end burns at t s; followed every 20 ms, as the director does.
 */
function beamJob(name: string, weapon: string, distance: number, end: number, seconds: number, script: (t: number) => { on: boolean; burning: Burning }, lockAt?: number): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const voice = lookOf(weapon)?.sound.beam;
      if (!voice) return;
      const [x, y] = spot(distance);
      const p = emptyPlacement();
      const e = emptyPlacement();
      place(p, x, y, 0, 0, VIEW_WIDTH, BEAM_REACH, false);
      place(e, x + end, y, 0, 0, VIEW_WIDTH, BEAM_REACH, false);
      let loop: BeamLoop | null = null;
      for (let t = 0; t < seconds; t += 0.02) {
        const at = t;
        when(at, (now) => {
          loop ??= new BeamLoop(core, voice, now);
          const s = script(at);
          loop.follow(now, s.on, s.burning, p, e);
          if (at + 0.02 >= seconds - 0.25) loop.stop(now);
        });
      }
      if (lockAt !== undefined) when(lockAt, () => play(core, makeCue("overheat", x, y, { weapon, variant: "lock" }), null));
    },
  };
}

/**
 * The laser rifle: a beam into the air (`beam-laser`: the hum charging up, the crackle, dropping away), held on a wall
 * (`beam-laser-wall`: the sizzle 8 m off) and on a body (`beam-laser-body`), short bursts (`beam-laser-bursts`), and
 * held to its overheat (`beam-laser-overheat`: the vent).
 */
const LASER: readonly Job[] = [
  beamJob("beam-laser", "laser-rifle", 1.5, 8, 2.4, (t) => ({ on: t > 0.2 && t < 1.8, burning: "none" })),
  beamJob("beam-laser-wall", "laser-rifle", 1.5, 8, 2.6, (t) => ({ on: t > 0.2 && t < 2, burning: "wall" })),
  beamJob("beam-laser-body", "laser-rifle", 1.5, 6, 2.6, (t) => ({ on: t > 0.2 && t < 2, burning: "body" })),
  beamJob("beam-laser-bursts", "laser-rifle", 1.5, 8, 3.2, (t) => ({ on: (t > 0.2 && t < 0.7) || (t > 1.1 && t < 1.5) || (t > 1.9 && t < 2.7), burning: "wall" })),
  beamJob("beam-laser-overheat", "laser-rifle", 1.5, 8, 4, (t) => ({ on: t > 0.2 && t < 1.2, burning: "wall" }), 1.2),
];

/**
 * Heist's alarm (audio/siren.ts, as audio/mode-loops.ts follows it) heard `distance` m from its horn, through a wall
 * or not: raised at 0.3 s with its sting, it sits forward, then eases back; a door's latch at the ear at 4 s and at
 * 4.6 s (it steps back under each); the alarm over at `seconds` − 2.4 s, it winds down.
 */
function sirenJob(name: string, distance: number, blocked: boolean, seconds: number): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const def = MODE_SOUNDS.heist?.siren;
      if (!def) return;
      const [x, y] = spot(distance);
      const p = emptyPlacement();
      place(p, x, y, 0, 0, VIEW_WIDTH, def.reach, blocked);
      const raised = 0.3;
      const over = seconds - 2.4;
      const latches = [4, 4.6];
      let siren: Siren | null = null;
      let duck = 0;
      when(raised, () => play(core, makeCue("sting", 0, 0, { positional: false, variant: "alarm" }), null));
      for (const t of latches) when(t, () => play(core, makeCue("door", 0.4, 0, { variant: "shut", surface: "wood" }), null));
      for (let t = raised; t < over; t += 0.02) {
        const at = t;
        when(at, (now) => {
          siren ??= new Siren(core, def.voice, now);
          if (latches.some((l) => at >= l && at < l + 0.02)) duck = 1;
          duck *= Math.exp(-0.02 / DUCK.back);
          siren.follow(now, sirenLevel(def, at - raised) * (1 - DUCK.most * duck), p);
        });
      }
      when(over, (now) => siren?.stop(now));
    },
  };
}

/** Heist's night (audio/night-bed.ts) for `seconds`: the hum, the air, and whatever far-off sounds come due. */
function nightJob(name: string, seconds: number): Job {
  return {
    name,
    seconds,
    schedule(core, when) {
      const def = MODE_SOUNDS.heist?.bed;
      if (!def) return;
      const bed = new NightBed(core, def);
      when(0, (now) => bed.start(now));
      for (let t = 0; t < seconds; t += 0.1) when(t, (now) => bed.update(1, now));
    },
  };
}

const HEIST: readonly Job[] = [sirenJob("heist-siren", 6, false, 20), sirenJob("heist-siren-far", 30, true, 12), nightJob("heist-night", 45)];

export const JOBS: readonly Job[] = [
  ...SOUNDS.map(specJob),
  BLIND,
  ambienceJob("ambience-day", 12, false, 0, 8),
  ambienceJob("ambience-night", 0, false, 0, 6),
  ambienceJob("ambience-arcade", 21, true, 1, 6),
  firefight("firefight", false),
  firefight("firefight-he", true),
  ...MEASUREMENTS,
  ...MINIGUN,
  ...CHAINSAW,
  ...LASER,
  ...HEIST,
  ...VEHICLE_JOBS,
];
