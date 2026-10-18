/**
 * Every sound by name, for `__scrim.ext.audio.play(name)` / `list()` and the
 * offline WAV renderer (tools/render-sounds.ts). A spec is one or more cues at
 * given times, heard from a given distance, optionally in a synthetic room
 * (the open yard or a covered tunnel) so the echoes can be compared.
 */
import { ARSENAL_SOUNDS } from "./catalog-arsenal";
import type { Cue, CueName } from "./cues";
import { PISTOL_SOUNDS } from "./catalog-pistols";
import { EQUIPMENT_SOUNDS } from "./catalog-equipment";
import { DEPLOYABLE_SOUNDS } from "./catalog-deployables";
import { LAUNCHER_SOUNDS } from "./catalog-launchers";
import { MELEE_SOUNDS } from "./catalog-melee";
import { LASER_SOUNDS } from "./catalog-laser";
import { FIRE_GAS_SOUNDS } from "./catalog-fire-gas";
import { CRYO_SOUNDS } from "./catalog-cryo";
import { HEIST_SOUNDS } from "./catalog-heist";
import { SURFACE_SOUNDS } from "./catalog-surfaces";
import { BUILD_SOUNDS } from "./catalog-build";
import { LIGHT_SOUNDS } from "./catalog-light";
import { SONIC_SOUNDS } from "./catalog-sonic";
import { STRIKE_SOUNDS } from "./catalog-strike";
import { BEACON_SOUNDS } from "./catalog-beacon";
import { CTF_SOUNDS } from "./catalog-ctf";
import { ITEM_HANDLING_SOUNDS } from "./catalog-item-handling";
import { probeRoom, type EchoMap, type RoomEcho } from "./echoes";

export type CueFields = Partial<Cue> & { readonly name: CueName };

export interface SoundSpec {
  readonly name: string;
  /** Cues and when they start (s). */
  readonly cues: readonly { readonly at: number; readonly cue: CueFields }[];
  /** Metres from the listener (default 3). */
  readonly distance?: number;
  /** Heard through a wall. */
  readonly blocked?: boolean;
  /** Synthetic room for the echoes (offline); live play probes the real map. */
  readonly room?: "yard" | "tunnel";
  /** Seconds to render offline. */
  readonly seconds: number;
}

const one = (name: string, cue: CueFields, seconds: number, extra: Partial<SoundSpec> = {}): SoundSpec => ({
  name,
  cues: [{ at: 0, cue }],
  seconds,
  ...extra,
});

const GUNS = ["carbine", "scattergun", "longshot", "sidearm"] as const;
const STEPS = ["sand", "earth", "stone", "wood", "metal"] as const;

/** Reload keyframes at the sim's timings (MAG_STAGES: 0, 0.15, 0.6, 0.8 of the reload time). */
function magReload(weapon: "carbine" | "sidearm" | "longshot", time: number): SoundSpec {
  const stages: [number, string][] = [
    [0, "start"],
    [0.15, "magOut"],
    [0.6, "magIn"],
    [0.8, "bolt"],
  ];
  return {
    name: `reload-${weapon}`,
    cues: stages.map(([f, stage]) => ({ at: f * time, cue: { name: "reload", weapon, variant: stage } })),
    distance: 0.5,
    seconds: time + 0.6,
  };
}

/** Scattergun: start, three shells every 0.5 s, then the pump. */
const SHELL_RELOAD: SoundSpec = {
  name: "reload-scattergun",
  cues: [
    { at: 0, cue: { name: "reload", weapon: "scattergun", variant: "start" } },
    ...[0.25, 0.75, 1.25].map((at) => ({ at, cue: { name: "reload", weapon: "scattergun", variant: "shell" } as CueFields })),
    { at: 1.75, cue: { name: "reload", weapon: "scattergun", variant: "bolt" } },
  ],
  distance: 0.5,
  seconds: 2.4,
};

export const SOUNDS: readonly SoundSpec[] = [
  ...GUNS.map((w) => one(`shot-${w}`, { name: "shot", weapon: w, echo: true }, 2.2, { room: "yard" })),
  one("shot-carbine-tunnel", { name: "shot", weapon: "carbine", echo: true }, 2.2, { room: "tunnel" }),
  one("shot-carbine-far", { name: "shot", weapon: "carbine", echo: true }, 2.4, { room: "yard", distance: 45 }),
  one("shot-carbine-wall", { name: "shot", weapon: "carbine", echo: true }, 2.2, { room: "yard", distance: 12, blocked: true }),
  one("shot-longshot-far", { name: "shot", weapon: "longshot", echo: true }, 2.6, { room: "yard", distance: 70 }),
  one("knife-slash", { name: "melee", weapon: "knife", variant: "slash" }, 0.5, { distance: 0.5 }),
  one("knife-stab", { name: "melee", weapon: "knife", variant: "stab" }, 0.5, { distance: 0.5 }),
  one("pump", { name: "cycle", weapon: "scattergun" }, 0.6, { distance: 0.5 }),
  one("bolt-longshot", { name: "cycle", weapon: "longshot" }, 0.6, { distance: 0.5 }),
  one("casing-stone", { name: "casing", weapon: "carbine", surface: "stone" }, 0.5, { distance: 1 }),
  one("casing-sand", { name: "casing", weapon: "carbine", surface: "sand" }, 0.3, { distance: 1 }),
  one("casing-wood", { name: "casing", weapon: "carbine", surface: "wood" }, 0.3, { distance: 1 }),
  one("shell-stone", { name: "casing", weapon: "scattergun", surface: "stone" }, 0.5, { distance: 1 }),
  ...(["stone", "wood", "metal", "sand"] as const).map((s) => one(`impact-${s}`, { name: "impact", surface: s, weapon: "carbine", variant: "wall" }, 0.8, { distance: 5 })),
  one("floor-sand", { name: "impact", surface: "sand", weapon: "carbine", variant: "floor" }, 0.5, { distance: 5 }),
  one("floor-stone", { name: "impact", surface: "stone", weapon: "carbine", variant: "floor" }, 0.5, { distance: 5 }),
  one("impact-knife", { name: "impact", surface: "stone", weapon: "knife", variant: "wall" }, 0.4, { distance: 1 }),
  one("ricochet", { name: "ricochet", weapon: "carbine" }, 0.8, { distance: 5 }),
  one("body-hit", { name: "bodyHit", weapon: "carbine" }, 0.4, { distance: 5 }),
  one("dummy-hit", { name: "dummyHit", weapon: "carbine" }, 0.4, { distance: 5 }),
  one("hit-marker", { name: "hitMarker", positional: false, variant: "hit" }, 0.25),
  one("solid-marker", { name: "hitMarker", positional: false, variant: "solid" }, 0.3),
  one("body-hit-solid", { name: "bodyHit", weapon: "carbine", variant: "solid" }, 0.4, { distance: 5 }),
  one("kill-marker", { name: "hitMarker", positional: false, variant: "kill" }, 0.5),
  one("hurt", { name: "hurt", positional: false, amount: 30 }, 0.5),
  one("whizz", { name: "whizz", positional: false, pan: 0.5 }, 0.4),
  ...GUNS.filter((w) => w !== "scattergun").map((w) => magReload(w, w === "carbine" ? 2.4 : w === "longshot" ? 3.2 : 1.8)),
  SHELL_RELOAD,
  ...(["carbine", "sidearm", "knife", "he"] as const).map((w) => one(`draw-${w}`, { name: "draw", weapon: w }, 0.6, { distance: 0.5 })),
  one("dryfire", { name: "dryfire", weapon: "carbine" }, 0.2, { distance: 0.5 }),
  one("pickup", { name: "pickup", weapon: "carbine" }, 0.9, { distance: 0.5 }),
  one("drop-stone", { name: "drop", weapon: "carbine", surface: "stone" }, 0.9, { distance: 2 }),
  one("drop-sand", { name: "drop", weapon: "carbine", surface: "sand" }, 0.9, { distance: 2 }),
  one("scope", { name: "scope", positional: false, amount: 1 }, 0.3),
  one("flashlight", { name: "flashlight", variant: "on" }, 0.2, { distance: 0.5 }),
  one("rustle-down", { name: "rustle", variant: "down" }, 0.4, { distance: 0.5 }),
  one("rustle-up", { name: "rustle", variant: "up" }, 0.4, { distance: 0.5 }),
  one("pin", { name: "pin", weapon: "he" }, 0.5, { distance: 0.5 }),
  one("throw", { name: "throw", weapon: "he" }, 0.5, { distance: 0.5 }),
  ...(["stone", "wood", "metal", "sand"] as const).map((s) => one(`bounce-${s}`, { name: "bounce", weapon: "he", surface: s, gain: 0.8 }, 0.6, { distance: 4 })),
  one("bounce-smoke", { name: "bounce", weapon: "smoke", surface: "stone", gain: 0.8 }, 0.6, { distance: 4 }),
  {
    name: "he",
    cues: [
      { at: 0, cue: { name: "explode", weapon: "he", echo: true } },
      { at: 0.45, cue: { name: "debris", surface: "stone" } },
    ],
    room: "yard",
    distance: 8,
    seconds: 4,
  },
  one("he-tunnel", { name: "explode", weapon: "he", echo: true }, 3.6, { room: "tunnel", distance: 8 }),
  one("debris-sand", { name: "debris", surface: "sand" }, 2.4, { distance: 8 }),
  one("flashbang", { name: "flashbang", weapon: "flash", echo: true }, 2.2, { room: "yard", distance: 6 }),
  one("smoke", { name: "cloud", weapon: "smoke" }, 4.6, { distance: 4 }),
  one("death-sand", { name: "death", surface: "sand" }, 0.7, { distance: 4 }),
  one("death-stone", { name: "death", surface: "stone" }, 0.7, { distance: 4 }),
  one("dummy-fall", { name: "dummyFall" }, 0.7, { distance: 4 }),
  one("dummy-up", { name: "dummyUp" }, 0.8, { distance: 4 }),
  ...STEPS.map((s) => ({
    name: `step-${s}`,
    cues: [0, 0.34, 0.68, 1.02].map((at) => ({ at, cue: { name: "step", surface: s } as CueFields })),
    distance: 2,
    seconds: 1.3,
  })),
  // The Phase 3 arsenal: every gun's shot, pump or bolt and reload, from its definition and look (catalog-arsenal.ts).
  ...ARSENAL_SOUNDS,
  // The pistols' own: the USP-S bare, bursts, the R8's hammer, fan and empties, the selector, the thread.
  ...PISTOL_SOUNDS,
  // Phase 6's equipment in use and P7d's statuses on a body (catalog-equipment.ts).
  ...EQUIPMENT_SOUNDS,
  ...DEPLOYABLE_SOUNDS,
  // The launchers (Phase 5): their launches, reloads, a rocket passing, their blasts (catalog-launchers.ts).
  ...LAUNCHER_SOUNDS,
  // Phase 4's blades and shield (catalog-melee.ts).
  ...MELEE_SOUNDS,
  // Phase 4's laser rifle: its vent, its cell (catalog-laser.ts; its loops are render-sounds' beam-*).
  ...LASER_SOUNDS,
  // Fire and gas (Phases 4–5): a Molotov lit and bursting, a gas canister venting, a flamethrower's burst (catalog-fire-gas.ts).
  ...FIRE_GAS_SOUNDS,
  ...CRYO_SOUNDS,
  // Heist (docs/plan M14): a lock worked, a safe cracked, the bag, the cuffs, a lamp, the power, a handset, the stings.
  ...HEIST_SOUNDS,
  // Surfaces and the elements: water bursting, a fire hissing out (catalog-surfaces.ts).
  ...SURFACE_SOUNDS,
  // Light and shadow: a darkness breaking out, burnt through, burnt away (catalog-light.ts).
  ...LIGHT_SOUNDS,
  // Sound made visible: a bell's toll and the echoes its wave leaves (catalog-sonic.ts).
  ...SONIC_SOUNDS,
  // Buildings, batch 3 — walls and ground: sandbags, concrete, a gate, wire, a ladder, the pads (catalog-build.ts).
  ...BUILD_SOUNDS,
  // Strike's bomb: its beeps, the plant's tape, the defuse's cutters (catalog-strike.ts).
  ...STRIKE_SOUNDS,
  // Beacon: the lantern catching and dying, the light's stings and its last ticks (catalog-beacon.ts).
  ...BEACON_SOUNDS,
  ...CTF_SOUNDS,
  ...ITEM_HANDLING_SOUNDS,
];

export const soundByName = (name: string): SoundSpec | undefined => SOUNDS.find((s) => s.name === name);

/** A box of solid tiles round an open interior (optionally roofed). */
function boxMap(w: number, h: number, covered: boolean): EchoMap & { readonly w: number } {
  const inside = (tx: number, ty: number) => tx > 0 && ty > 0 && tx < w - 1 && ty < h - 1;
  return {
    w,
    isSolid: (tx, ty) => !inside(tx, ty),
    heightAt: (tx, ty) => (inside(tx, ty) ? 0 : 2.2),
    isCovered: (tx, ty) => covered && inside(tx, ty),
  };
}

let rooms: Record<"yard" | "tunnel", RoomEcho> | null = null;

/** The two synthetic rooms: a 40 m yard heard from its middle, and a one-tile covered tunnel. */
export function syntheticRoom(kind: "yard" | "tunnel"): RoomEcho {
  rooms ??= {
    yard: probeRoom(boxMap(41, 41, false), 20.5, 20.5),
    tunnel: probeRoom(boxMap(30, 3, true), 15.5, 1.5),
  };
  return rooms[kind];
}
