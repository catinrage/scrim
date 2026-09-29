/**
 * What tools/render-sounds.ts renders: every catalogued sound, plus scenes
 * and measurements that exist only offline — the flashbang's ringing and
 * muffle over time, the three ambiences, a 3 v 3 firefight with grenades
 * going off in it (the clipping check), a loudness line-up of every loud
 * sound at the same distance, the local player's own shots, and a shot 34 m
 * away (the distance delay).
 */
import { Ambience } from "../../src/audio/ambience";
import { ambienceMix, emptyMix } from "../../src/audio/ambience-mix";
import { ARSENAL_GUNS, SOUNDS, syntheticRoom, type SoundSpec } from "../../src/audio/catalog";
import { CUE_INFO, makeCue, type Cue, type CueName } from "../../src/audio/cues";
import type { RoomEcho } from "../../src/audio/echoes";
import type { AudioCore } from "../../src/audio/engine";
import { playCue } from "../../src/audio/recipes";
import { distanceDelay, emptyPlacement, place, placeDirect } from "../../src/audio/spatial";
import { EARS_SHUT_AFTER, MUFFLE_PER_DEAF, Ringing } from "../../src/audio/synth-grenades";
import { ITEMS, STATUSES } from "../../src/sim/content";
import type { HitscanAction } from "../../src/sim/items/types";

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

/** Eight rounds of an arsenal gun at its rate, 10 m off in the yard, each ducking the last one's tail as the director does: a burst's character (the MAC-10's buzz). */
function burstJob(weapon: string): Job {
  const fire = ITEMS.get(weapon).fire as HitscanAction;
  const gap = 60 / fire.trigger.rpm;
  return {
    name: `burst-${weapon}`,
    seconds: 8 * gap + 1.2,
    schedule(core, when) {
      const [x, y] = spot(LINEUP_DISTANCE);
      for (let k = 0; k < 8; k++) when(k * gap, () => play(core, at("shot", x, y, { weapon, echo: true, source: 1 }), syntheticRoom("yard")));
    },
  };
}

const MEASUREMENTS: readonly Job[] = [
  ...GUNS.map((w) => single(`level-${w}`, at("shot", 0, 0, { weapon: w, echo: true }), LINEUP_DISTANCE, 2, syntheticRoom("yard"))),
  single("level-he", at("explode", 0, 0, { weapon: "he", echo: true }), LINEUP_DISTANCE, 3, syntheticRoom("yard")),
  single("level-flashbang", at("flashbang", 0, 0, { weapon: "flash", echo: true }), LINEUP_DISTANCE, 2, syntheticRoom("yard")),
  // The local player's own shots: the muzzle half a metre away, the loudest a gun gets.
  ...GUNS.map((w) => single(`local-${w}`, at("shot", 0, 0, { weapon: w, echo: true, local: true }), 0.5, 2, syntheticRoom("yard"))),
  // The Phase 3 arsenal's, measured as today's are: at 10 m in the yard, and in the player's own hands.
  ...ARSENAL_GUNS.map((w) => single(`level-${w}`, at("shot", 0, 0, { weapon: w, echo: true }), LINEUP_DISTANCE, 2, syntheticRoom("yard"))),
  ...ARSENAL_GUNS.map((w) => single(`local-${w}`, at("shot", 0, 0, { weapon: w, echo: true, local: true }), 0.5, 2, syntheticRoom("yard"))),
  ...ARSENAL_GUNS.filter((w) => (ITEMS.get(w).fire as HitscanAction).trigger.press === "hold").map(burstJob),
  // Distance delay: a shot 34 m away should arrive 34 / 343 ≈ 0.099 s after one at the ear (no room: no early echo to confuse the onset).
  single("delay-0m", at("shot", 0, 0, { weapon: "carbine" }), 0, 1, null),
  single("delay-34m", at("shot", 0, 0, { weapon: "carbine" }), 34, 1.2, null),
  // The same shot with no room at all, to compare with the yard and the tunnel.
  single("shot-carbine-dry", at("shot", 0, 0, { weapon: "carbine" }), 3, 2.2, null),
];

export const JOBS: readonly Job[] = [
  ...SOUNDS.map(specJob),
  BLIND,
  ambienceJob("ambience-day", 12, false, 0, 8),
  ambienceJob("ambience-night", 0, false, 0, 6),
  ambienceJob("ambience-arcade", 21, true, 1, 6),
  firefight("firefight", false),
  firefight("firefight-he", true),
  ...MEASUREMENTS,
];
