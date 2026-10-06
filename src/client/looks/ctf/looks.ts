/**
 * How Capture the Flag's flags are drawn (client/renderers/flag.ts), by their definition's id (FLAGS): the models of
 * its stand, its pole and its cloth's strips (models.ts) — the cloth in its team's colour, by the team's id —, how
 * large it is drawn, and how its cloth moves: streaming and rippling as its carrier runs, lifting in the wind at home,
 * lying still where it fell. Nothing rings round it: its marker on the HUD and the radar says where it is
 * (client/ctf/flag-marks.ts).
 */
import type { IconDef, ModelId } from "../types";
import type { StatusLook } from "../status-looks";

/** How a kind of flag is drawn. */
export interface FlagLook {
  readonly stand: ModelId;
  readonly pole: ModelId;
  /** Its cloth's strip by team id (TEAMS); `cloth` for a team with none. */
  readonly cloths: Readonly<Record<string, ModelId>>;
  readonly cloth: ModelId;
  /** How many strips make its cloth (along the fly). */
  readonly strips: number;
  /** How much larger than life its stand is drawn (it reads from the camera's height), and its contact shadow. */
  readonly scale: number;
  readonly shadow: number;
  /**
   * How large its pole and its cloth are drawn, upright on the stand and lying on the floor: life size, or near it —
   * the camera is overhead and near, so what stands tall is drawn larger by the perspective already (a pole's top at
   * 2.3 m is a quarter of the way to the camera).
   */
  readonly flag: number;
  /** On a back: the pole's length as a share of its own, and how much it leans back from upright (rad). */
  readonly worn: { readonly length: number; readonly lean: number };
  /**
   * The cloth's ripple: a wave running down the fly as it billows — how far it leans the cloth's free end more or less
   * (rad, at rest; a run straightens it), how many waves the fly holds, how fast they run at rest and at a run
   * (rad/s) —, and
   * how far the cloth leans from hanging at rest and streaming at a run (rad: 0 hangs, π/2 lies flat on the air). Seen
   * from straight above, a cloth that hangs is a line: it flies near flat, its face to the camera, as a flag drawn for
   * an overhead view does.
   */
  readonly ripple: { readonly amplitude: number; readonly waves: number; readonly idle: number; readonly run: number };
  readonly lean: { readonly rest: number; readonly run: number };
}

export const FLAG_LOOKS: Readonly<Record<string, FlagLook>> = {
  flag: {
    stand: "flag-stand",
    pole: "flag-pole",
    cloths: { raiders: "flag-strip-raiders", taskforce: "flag-strip-taskforce" },
    cloth: "flag-strip-plain",
    strips: 4,
    scale: 1.5,
    shadow: 0.7,
    flag: 1.05,
    worn: { length: 0.5, lean: 0.2 },
    ripple: { amplitude: 0.42, waves: 0.75, idle: 3, run: 10 },
    lean: { rest: 1.28, run: 1.45 },
  },
};

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** A flag in 24 × 24 (even-odd): its pole, and its cloth swallow-tailed at the fly, a stripe cut through it. The markers' and the HUD's icon. */
export const FLAG_ICON = [R(4, 2.5, 1.8, 19), "M5.8 3.5h13.6l-3.2 4.25 3.2 4.25H5.8z", R(5.8, 7, 11, 1.5)].join("");

/** The carrier's chip on the HUD's status row (its `flag-carrier` status: content/ctf.ts) — the flag itself is drawn on its back. */
export const CTF_STATUS_LOOKS: readonly StatusLook[] = [{ id: "flag-carrier", icon: "status-flag", label: "Carrying the flag", color: "#fcc137", hud: true }];

/** Icons in the kill feed's 64 × 20 frame: the carrier's status, in its middle square (x 22–42) — a flag on its pole. */
export const CTF_ICONS: readonly IconDef[] = [{ id: "status-flag", path: [R(25, 1.5, 1.6, 17), "M26.6 2.4h12.4l-2.9 3.9 2.9 3.9H26.6z", R(26.6, 5.6, 10.2, 1.4)].join("") }];
