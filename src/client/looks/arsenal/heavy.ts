/**
 * The Phase 3 arsenal's looks and kill-feed icons: Heavy: M249, Negev (primaries, as in CS), M134 minigun (heavy category).
 * The guns themselves are sim/content/arsenal/heavy.ts; their models are
 * heavy-models.ts. APPEND ONLY.
 *
 * The machine guns: held low on the sling (`lmg`), a belt-box reload (the
 * feed cover up, the box off and on, the belt laid in, the cover slammed),
 * big flashes, their brass and their belts' links thrown out, a barrel that
 * glows after a long burst; the M249's quick rattle, the Negev's heavier chug.
 * The minigun: at the hip (`hip`), the ammo pack on its gunner's back and the
 * feed chute to the gun (`pack`), the `minigun` fire style (a flame every
 * round, its light every third, a stream of brass and links), no shot voice
 * of its own but its loops (`spin`: the motor's whine up and down, the
 * buzz-saw roar, the brass pouring out) and an overheat's steam.
 */
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, ShotVoice, SoundLook, SpinVoice } from "../types";

/** A linear colour (core/math RGB). */
type RGB = [number, number, number];

const BRASS: RGB = [0.88, 0.56, 0.16];
/** Steel belt links: dark, a little blue. */
const LINK: RGB = [0.11, 0.115, 0.125];

/** A 5.56 round's exit wound, and a 7.62's heavier one. */
const RIFLE_SPLASH: SplashLook = { spread: 0.42, wound: 0.2, count: 120, size: 0.016, mist: 0.8, core: 0.55, drips: [2, 4], dripLength: [0.25, 0.8], dripWidth: 0.008, foot: 0.3, footChance: 1 };
const HEAVY_SPLASH: SplashLook = { spread: 0.46, wound: 0.24, count: 145, size: 0.018, mist: 0.85, core: 0.68, drips: [3, 5], dripLength: [0.3, 0.95], dripWidth: 0.009, foot: 0.34, footChance: 1 };

/**
 * The voices (PLAN §3 "Shot"): the M249's rattle — a snappy mid-high bark, quick to die, its action clattering
 * right behind it —, the Negev's heavier chug — a lower, broader body, more thump, a rolling tail and a heavy
 * carrier knocking home.
 */
const VOICE = {
  m249: {
    crack: { freq: 3100, decay: 0.009, gain: 1.25 },
    body: { freq: 1500, to: 560, q: 0.95, decay: 0.078, gain: 3.0 },
    thump: { f0: 140, f1: 62, decay: 0.07, gain: 0.5 },
    tail: { freq: 1050, to: 280, decay: 0.46, gain: 0.3 },
    action: { at: 0.026, freq: 3400, gain: 0.3 },
  },
  negev: {
    crack: { freq: 2200, decay: 0.018, gain: 1.25 },
    body: { freq: 900, to: 300, q: 0.55, decay: 0.15, gain: 2.85 },
    thump: { f0: 92, f1: 37, decay: 0.15, gain: 0.95 },
    tail: { freq: 720, to: 165, decay: 0.78, gain: 0.45 },
    roll: { at: 0.2, freq: 380, decay: 0.55, gain: 0.12 },
    action: { at: 0.042, freq: 1900, gain: 0.26 },
  },
} as const satisfies Readonly<Record<string, ShotVoice>>;

/**
 * The minigun's loops: the motor whining from a growl to a scream as it spins up, a 64 Hz buzz-saw roar of noise
 * pulsed at its rate of fire (a round every tick), a punch at the same rate under it, the brass and links raining.
 */
const M134_SPIN: SpinVoice = {
  whine: { from: 110, to: 1180, gain: 0.1 },
  roar: { rate: 64, freq: 1050, q: 0.7, gain: 1.7 },
  thump: { freq: 64, gain: 0.7 },
  brass: { freq: 5200, gain: 0.07 },
};

/** A machine gun's gun look: `o` over the M249's numbers. */
const gun = (o: Partial<GunLook>): GunLook => ({
  flash: 0.4,
  stretch: 1.8,
  light: 1.1,
  reach: 7,
  kick: 0.1,
  shake: 0.04,
  casing: { width: 0.028, stretch: 1.4, color: BRASS, delay: 0 },
  // The empty pouch falling off in a reload (olive canvas).
  mag: { width: 0.068, stretch: 1.3, color: [0.11, 0.13, 0.065] },
  smoke: 2,
  tracer: 1.05,
  splash: RIFLE_SPLASH,
  links: { every: 1, width: 0.011, stretch: 1.7, color: LINK },
  ...o,
});

/** A machine gun's sounds: its voice, brass landing, its feed cover slammed to end a reload, a rifle's draw, a heavy clatter. */
const sound = (shot: ShotVoice, clatter: number): SoundLook => ({ shot, casing: "brass", casingDelay: 0.34, reload: { light: 0.92, bolt: "cover" }, draw: "rifle", clatter });

export const HEAVY_LOOKS: readonly ItemLook[] = [
  {
    id: "m249",
    model: "m249",
    hold: "lmg",
    holdOffset: { forward: 0.02, up: 0 },
    reload: "belt-box",
    fire: "gun",
    // A box of a hundred rounds brings the barrel to a dull red; it cools over ten seconds or so.
    gun: gun({ glow: { perShot: 0.012, cool: 0.05 } }),
    sound: sound(VOICE.m249, 1.3),
    icon: "m249",
  },
  {
    id: "negev",
    model: "negev",
    hold: "lmg",
    holdOffset: { forward: 0.03, up: 0.004 },
    reload: "belt-box",
    fire: "gun",
    // A 7.62's bigger flash, harder kick and fatter brass; the longer belt takes the barrel further.
    gun: gun({
      flash: 0.45,
      stretch: 1.7,
      light: 1.2,
      reach: 7.4,
      kick: 0.12,
      shake: 0.048,
      casing: { width: 0.032, stretch: 1.55, color: BRASS, delay: 0 },
      mag: { width: 0.078, stretch: 1.4, color: [0.04, 0.04, 0.045] },
      smoke: 3,
      tracer: 1.1,
      splash: HEAVY_SPLASH,
      glow: { perShot: 0.01, cool: 0.05 },
    }),
    sound: sound(VOICE.negev, 1.45),
    icon: "negev",
  },
  {
    id: "m134",
    model: "m134",
    hold: "hip",
    reload: "belt-box",
    fire: "minigun",
    // A flame at the muzzle every round (its light every third: the style's), a shudder for a kick, brass and links
    // pouring out, no box to drop: the belt comes from the pack. Its heat is the sim's (it overheats).
    gun: gun({
      flash: 0.36,
      stretch: 2.3,
      light: 1.5,
      reach: 8.5,
      kick: 0.012,
      shake: 0.014,
      casing: { width: 0.031, stretch: 1.5, color: BRASS, delay: 0 },
      mag: null,
      smoke: 1,
      tracer: 1.1,
      splash: HEAVY_SPLASH,
      links: { every: 2, width: 0.012, stretch: 1.7, color: LINK },
    }),
    sound: { spin: M134_SPIN, overheat: "steam", reload: { light: 0.85, bolt: "cover" }, draw: "rifle", clatter: 1.8 },
    icon: "m134",
    pack: "m134-pack",
  },
];

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** Side-view silhouettes, muzzle to the right; the shapes meet edge to edge (the glyphs fill even-odd). */
export const HEAVY_ICONS: readonly IconDef[] = [
  {
    // M249: the stock, the receiver and its feed cover, the pouch under it, the heat shield, the carrying handle,
    // the long barrel with the bipod folded under it, the front sight, the flash hider.
    id: "m249",
    path: [
      "M1 7.6L12.8 6.8V11.6L3.4 14.4H1Z",
      R(12.8, 5.6, 18.2, 6.2),
      R(14.2, 4, 15, 1.6),
      R(14.6, 2.8, 2, 1.2),
      "M13.6 11.8H17.8L16.4 17.4H12.8Z",
      "M19.2 11.8H29.8V17.4Q29.8 18.8 28.4 18.8H20.6Q19.2 18.8 19.2 17.4Z",
      R(31, 7.2, 8.4, 4.2),
      R(31, 5.4, 10.4, 1.8),
      R(39.4, 7.6, 19.4, 1.8),
      "M42 7.6L43.2 2.6H48.4L49.6 7.6H48.2L47.4 3.8H44.2L43.4 7.6Z",
      R(47.6, 9.4, 10.6, 1.2),
      R(55.4, 4.8, 1.6, 2.8),
      R(58.8, 6.9, 4.4, 3.2),
    ].join(""),
  },
  {
    // Negev: the skeletal stock, the long receiver and its cover, the big belt box, the handguard, the big carrying
    // handle, the bipod folded along the handguard, the hooded front sight, the long flash hider.
    id: "negev",
    path: [
      "M1 5.8H12.4V11.8L3.2 14.6H1ZM3.4 7.8V12.2L10.4 10.2V7.8Z",
      R(12.4, 5.4, 20.6, 6.6),
      R(13.6, 3.8, 17.6, 1.6),
      "M13.2 12H17.4L16 17.6H12.4Z",
      "M18.8 12H32.4V19H18.8Z",
      R(33, 7, 12, 4.6),
      R(45, 7.8, 13.8, 1.8),
      "M38 7L39.6 1.8H47.4L49 7.8H47.6L46.4 3.2H40.6L39.4 7Z",
      R(35, 11.6, 11.6, 1.1),
      R(55.2, 4.4, 1.8, 3.4),
      R(54.6, 3.6, 3, 0.8),
      R(58.8, 6.8, 4.8, 3.8),
    ].join(""),
  },
  {
    // M134: the rear plate, the rotor housing with the motor along its top and the carrying handle, the pistol grip
    // and the brass chute under it, the six barrels (three rows) through the middle and muzzle clamps.
    id: "m134",
    path: [
      R(1, 4.6, 2.2, 10.2),
      "M3.2 5.2H21.4Q22.6 5.2 22.6 6.4V13Q22.6 14.2 21.4 14.2H3.2Z",
      "M3.8 2.2H13.2Q14.4 2.2 14.4 3.4V5.2H3.8Z",
      "M14.4 5.2L15.2 0.8H21.6L22.4 5.2H21L20.4 2.2H16.4L15.8 5.2Z",
      "M5.4 14.2H9.8L8.6 19.4H4.4Z",
      R(13.8, 14.2, 4.4, 3.2),
      R(22.6, 5.8, 2.4, 7.8),
      R(25, 6.4, 13.4, 1.6),
      R(25, 8.9, 13.4, 1.6),
      R(25, 11.4, 13.4, 1.6),
      R(38.4, 5.6, 2, 8.2),
      R(40.4, 6.4, 18.8, 1.6),
      R(40.4, 8.9, 18.8, 1.6),
      R(40.4, 11.4, 18.8, 1.6),
      R(59.2, 5.6, 2.2, 8.2),
      R(61.4, 8.9, 2, 1.6),
    ].join(""),
  },
];
