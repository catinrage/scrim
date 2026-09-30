/**
 * The Phase 3 arsenal's looks and kill-feed icons: Pistols: Glock-18, USP-S, P2000, P250, Five-SeveN, Tec-9, CZ75-Auto, Desert Eagle, R8 Revolver.
 * The guns themselves are sim/content/arsenal/pistols.ts; their models are
 * pistols-models.ts. APPEND ONLY.
 *
 * Each is held two-handed (the pistol hold: the Tec-9 by its magazine, the
 * CZ75-Auto by its spare one — their models' support anchors), swaps its
 * magazine at a pistol's tilt, spits brass right, and has a muzzle flash, a
 * kick and a voice of its own (pistols-sounds.ts): small and quick for the
 * 9 mm guns, a long narrow flame for the Five-SeveN's bottlenecked 5.7, a
 * fireball, a hard kick and a shake for the Desert Eagle and the R8. The USP-S
 * is drawn with its can, a tiny flash, no light, a faint tracer and a cough;
 * with the can off (its "bare" mode) as any pistol. The R8 throws no brass:
 * its eight empties fall out of the swung cylinder on a reload.
 */
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, ShotVoice } from "../types";
import { PISTOL_ICONS } from "./pistols-icons";
import { CZ75_SHOT, DEAGLE_SHOT, FIVE_SEVEN_SHOT, GLOCK_SHOT, P2000_SHOT, P250_SHOT, PISTOL_SOUND, R8_SHOT, TEC9_SHOT, USP_BARE_SHOT, USP_SUPPRESSED_SHOT } from "./pistols-sounds";

/** A colour (linear RGB), as a casing's. */
type RGB = NonNullable<GunLook["casing"]>["color"];

const BRASS: RGB = [0.88, 0.56, 0.16];
/** The 5.7's case: bottlenecked, a little paler. */
const BRASS_57: RGB = [0.9, 0.62, 0.22];

/** A pistol round's exit wound (the Sidearm's), and a magnum's: more torn out, further. */
const SPLASH: SplashLook = { spread: 0.4, wound: 0.16, count: 90, size: 0.014, mist: 0.7, core: 0.4, drips: [1, 3], dripLength: [0.2, 0.6], dripWidth: 0.007, foot: 0.24, footChance: 1 };
const MAGNUM: SplashLook = { spread: 0.46, wound: 0.24, count: 150, size: 0.018, mist: 0.9, core: 0.75, drips: [3, 5], dripLength: [0.35, 1.0], dripWidth: 0.009, foot: 0.36, footChance: 1 };

/** A pistol's shots: its flash (size, stretch), light, kick and shake, casing and magazine; a wisp of smoke, a tracer. */
function shots(o: {
  flash: number;
  stretch: number;
  light: number;
  reach: number;
  kick: number;
  shake: number;
  casing?: { width: number; stretch: number; color?: RGB } | null;
  mag?: { width: number; stretch: number } | null;
  smoke?: number;
  tracer?: number;
  splash?: SplashLook;
  burst?: GunLook["burst"];
}): GunLook {
  const c = o.casing === undefined ? { width: 0.023, stretch: 0.9 } : o.casing;
  return {
    ...(o.burst ? { burst: o.burst } : {}),
    flash: o.flash,
    stretch: o.stretch,
    light: o.light,
    reach: o.reach,
    kick: o.kick,
    shake: o.shake,
    casing: c ? { width: c.width, stretch: c.stretch, color: c.color ?? BRASS, delay: 0 } : null,
    mag: o.mag === undefined ? { width: 0.04, stretch: 1.0 } : o.mag,
    smoke: o.smoke ?? 1,
    tracer: o.tracer ?? 0.85,
    splash: o.splash ?? SPLASH,
  };
}

/** A pistol's look: its model and icon under its own id, the pistol hold, a magazine at a pistol's tilt. */
function pistol(id: string, gun: GunLook, shot: ShotVoice, more: Partial<ItemLook> = {}): ItemLook {
  return { id, model: id, hold: "pistol", reload: "mag-pistol", fire: "gun", gun, sound: { ...PISTOL_SOUND, shot }, icon: id, ...more };
}

export const GLOCK_LOOK = pistol("glock-18", shots({ flash: 0.27, stretch: 1.3, light: 0.75, reach: 5, kick: 0.065, shake: 0.028 }), GLOCK_SHOT, {
  toggle: "selector",
  sound: { ...PISTOL_SOUND, shot: GLOCK_SHOT, toggle: "selector" },
});

/** With its can: a spark of a flash, no light, a puff of smoke out of the can, a faint tracer; without, a .45's. */
export const USP_LOOK = pistol("usp-s", shots({ flash: 0.09, stretch: 0.7, light: 0, reach: 3, kick: 0.05, shake: 0.018, casing: { width: 0.025, stretch: 0.92 }, mag: { width: 0.04, stretch: 0.95 }, smoke: 2, tracer: 0.6 }), USP_SUPPRESSED_SHOT, {
  fire: "suppressed",
  toggle: "suppressor",
  sound: { ...PISTOL_SOUND, shot: USP_SUPPRESSED_SHOT, toggle: "suppressor" },
  modes: [
    { mode: "suppressed", channel: "Fitting suppressor" },
    {
      mode: "bare",
      channel: "Removing suppressor",
      model: "usp-s-bare",
      fire: "gun",
      gun: shots({ flash: 0.3, stretch: 1.25, light: 0.9, reach: 5.5, kick: 0.075, shake: 0.032, casing: { width: 0.025, stretch: 0.92 }, mag: { width: 0.04, stretch: 0.95 } }),
      shot: USP_BARE_SHOT,
      icon: "usp-s-bare",
    },
  ],
});

export const P2000_LOOK = pistol("p2000", shots({ flash: 0.29, stretch: 1.35, light: 0.85, reach: 5.2, kick: 0.07, shake: 0.03, casing: { width: 0.024, stretch: 0.86 } }), P2000_SHOT);

export const P250_LOOK = pistol("p250", shots({ flash: 0.31, stretch: 1.35, light: 0.9, reach: 5.5, kick: 0.08, shake: 0.035, casing: { width: 0.024, stretch: 0.86 } }), P250_SHOT);

export const FIVE_SEVEN_LOOK = pistol(
  "five-seven",
  shots({ flash: 0.25, stretch: 1.9, light: 0.7, reach: 5, kick: 0.05, shake: 0.022, casing: { width: 0.018, stretch: 1.4, color: BRASS_57 }, mag: { width: 0.037, stretch: 1.2 }, tracer: 0.8 }),
  FIVE_SEVEN_SHOT,
);

export const TEC9_LOOK = pistol("tec-9", shots({ flash: 0.3, stretch: 1.5, light: 0.8, reach: 5, kick: 0.05, shake: 0.024, mag: { width: 0.04, stretch: 1.7 }, smoke: 2 }), TEC9_SHOT, {
  sound: { ...PISTOL_SOUND, shot: TEC9_SHOT, reload: { light: 1.2, bolt: "handle" }, clatter: 0.75 },
});

export const CZ75_LOOK = pistol("cz75-auto", shots({ flash: 0.28, stretch: 1.4, light: 0.8, reach: 5, kick: 0.045, shake: 0.022 }), CZ75_SHOT);

export const DEAGLE_LOOK = pistol(
  "deagle",
  // A fireball: two more tongues either side of the long one.
  shots({ flash: 0.46, stretch: 1.6, light: 1.25, reach: 6.5, kick: 0.2, shake: 0.12, casing: { width: 0.03, stretch: 1.05 }, mag: { width: 0.045, stretch: 1.1 }, smoke: 3, tracer: 1.2, splash: MAGNUM, burst: { tongues: 2, spread: 0.45, size: 0.5 } }),
  DEAGLE_SHOT,
  { sound: { ...PISTOL_SOUND, shot: DEAGLE_SHOT, reload: { light: 1.1, bolt: "slide" }, clatter: 0.85 } },
);

/** No brass after a shot: the empties stay in the cylinder until a reload swings it out and dumps all eight. */
export const R8_LOOK = pistol(
  "r8-revolver",
  // A round, ragged flash: the magnum's star and the cylinder gap's spurts out either side.
  { ...shots({ flash: 0.48, stretch: 1.1, light: 1.3, reach: 6.5, kick: 0.19, shake: 0.11, casing: null, mag: null, smoke: 3, tracer: 1.2, splash: MAGNUM, burst: { tongues: 2, spread: 1.3, size: 0.42 } }), dump: { count: 8, width: 0.026, stretch: 1.05, color: BRASS } },
  R8_SHOT,
  {
    reload: "cylinder",
    sound: { shot: R8_SHOT, casing: "none", reload: { light: 1.15, bolt: "cylinder" }, draw: "pistol", clatter: 0.8, charge: "hammer" },
  },
);

export const PISTOLS_LOOKS: readonly ItemLook[] = [GLOCK_LOOK, USP_LOOK, P2000_LOOK, P250_LOOK, FIVE_SEVEN_LOOK, TEC9_LOOK, CZ75_LOOK, DEAGLE_LOOK, R8_LOOK];
export const PISTOLS_ICONS: readonly IconDef[] = PISTOL_ICONS;
