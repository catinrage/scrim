/**
 * How Capture the Flag's flags are drawn (client/renderers/flag.ts), by their definition's id (FLAGS): the models of
 * its stand (by team: its band painted the team's colour) and its pole, and its cloth (client/ctf/flag-cloth.ts) — its
 * size at the stand and on a carrier's back, its dye by team, its stripe, its swallowtail —, and how the cloth moves:
 * streaming and rippling as the air goes past it (the wind's, and its carrier's run), lying still where it fell.
 * Nothing rings round it: its marker on the HUD and the radar says where it is (client/ctf/flag-marks.ts).
 */
import type { IconDef, ModelId } from "../types";
import type { StatusLook } from "../status-looks";

type Rgb = readonly [number, number, number];

/** A cloth's size (m): along the fly, and its height. */
export interface ClothSize {
  readonly length: number;
  readonly height: number;
}

/** How a kind of flag is drawn. */
export interface FlagLook {
  /** Its stand by team id (TEAMS); `stand` for a team with none. */
  readonly stands: Readonly<Record<string, ModelId>>;
  readonly stand: ModelId;
  /** Its pole on the stand, and the staff on a carrier's back (client/looks/ctf/models.ts POLE, STAFF). */
  readonly pole: ModelId;
  readonly staff: ModelId;
  /** The stand's contact shadow. */
  readonly shadow: number;
  /** The cloth at the stand (and lying where it fell), and on a carrier's back: smaller, never wider than he is. */
  readonly cloth: ClothSize;
  readonly worn: ClothSize;
  /** The cloth's dye by team id (linear rgb); `dye` for a team with none. Its stripe's colour and width (share of its height), its swallowtail's notch (share of its length). */
  readonly dyes: Readonly<Record<string, Rgb>>;
  readonly dye: Rgb;
  readonly stripe: { readonly color: Rgb; readonly width: number };
  readonly notch: number;
  /**
   * The cloth in the air: how high its waves are at the free end (m) still and streaming, how many the fly holds,
   * how fast they run still and streaming (rad/s); how far it leans from hanging (0) toward flat on the air (π/2)
   * still and streaming — seen from straight above, a cloth that hangs is a line: it flies near flat, its face to the
   * camera, as a flag drawn for an overhead view does —; the air speed it streams fully at (m/s); its waves lying.
   */
  readonly air: {
    readonly amplitude: readonly [number, number];
    readonly waves: number;
    readonly rate: readonly [number, number];
    readonly lean: readonly [number, number];
    readonly full: number;
    readonly lying: number;
  };
}

export const FLAG_LOOKS: Readonly<Record<string, FlagLook>> = {
  flag: {
    stands: { raiders: "flag-stand-raiders", taskforce: "flag-stand-taskforce" },
    stand: "flag-stand",
    pole: "flag-pole",
    staff: "flag-staff",
    shadow: 0.7,
    cloth: { length: 1.0, height: 0.6 },
    worn: { length: 0.56, height: 0.32 },
    dyes: { raiders: [0.58, 0.075, 0.035], taskforce: [0.05, 0.13, 0.5] },
    dye: [0.42, 0.4, 0.36],
    stripe: { color: [0.78, 0.74, 0.64], width: 0.17 },
    notch: 0.22,
    air: { amplitude: [0.06, 0.04], waves: 1.4, rate: [2.6, 9], lean: [1.12, 1.4], full: 6, lying: 0.02 },
  },
};

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** A flag in 24 × 24 (even-odd): its pole, and its cloth swallow-tailed at the fly, a stripe cut through it. The markers' and the HUD's icon. */
export const FLAG_ICON = [R(4, 2.5, 1.8, 19), "M5.8 3.5h13.6l-3.2 4.25 3.2 4.25H5.8z", R(5.8, 7, 11, 1.5)].join("");

/** The carrier's chip on the HUD's status row (its `flag-carrier` status: content/ctf.ts) — the flag itself is drawn on its back. */
export const CTF_STATUS_LOOKS: readonly StatusLook[] = [{ id: "flag-carrier", icon: "status-flag", label: "Carrying the flag", color: "#fcc137", hud: true }];

/** Icons in the kill feed's 64 × 20 frame: the carrier's status, in its middle square (x 22–42) — a flag on its pole. */
export const CTF_ICONS: readonly IconDef[] = [{ id: "status-flag", path: [R(25, 1.5, 1.6, 17), "M26.6 2.4h12.4l-2.9 3.9 2.9 3.9H26.6z", R(26.6, 5.6, 10.2, 1.4)].join("") }];
