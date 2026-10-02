/**
 * Ice on a body (a status look's `ice` body — frozen by a freeze grenade's burst, chilled by its frost;
 * client/systems/status-fx.ts drives it):
 *
 * - THE SHELL over it (render/glsl/entity-ice.ts): translucent faceted ice from above, just over its head, round its
 *   shoulders and out along its arms to the gun, spikes jutting off it, glinting; the body under it tinted pale blue;
 *   over its last `crack` s it cracks white and falls away piece by piece. A chill's is a thin frost sheen.
 * - THE CRUST round its feet (frozen: its look's spikes): ice on the floor, spikes running out along the ground.
 * - ITS BREATH: a small white puff out of the mouth now and then, drifting forward and up as it fades.
 * - Its rig holds its pose while it is frozen (`stillOf`: client/systems/soldiers.ts stops the rig's clock), and the
 *   thermal view reads it cold (`chillOf`).
 *
 * Read from the status looks: no status is named here.
 */
import { clamp01 } from "../../core/math";
import type { Rng } from "../../core/rng";
import type { DrawLists } from "../frame-builder";
import { statusLookOf, type IceBody } from "../looks/status-looks";
import { LIT_KIND, type Particles } from "../particles";
import type { KnownSoldier } from "../../sim/known";

/** Draw orders: the crust under the soldier (its shadow's 4, the corpses' 4.5), the shell over it (the local soldier's 6.5). */
const CRUST_ORDER = 4.2;
const SHELL_ORDER = 6.8;
/** The quads' half sides (m): the shell's (its spikes and the gun), the crust's. */
const SHELL_HALF = 0.82;
const CRUST_HALF = 0.85;
/** How far forward the shell reaches along the arms at the least and the most (m). */
const GUN = { min: 0.22, max: 0.72 } as const;

const p0 = [0, 0, 0, 0];
const p1 = [0, 0, 0, 0];
const p2 = [0, 0, 0, 0];

/** The ice a body carries now: its look, how much of it (0..1) and how far it has cracked (0..1), or null. */
export interface IceOn {
  look: IceBody;
  amount: number;
  crack: number;
}

/** The strongest ice look on `s` now (a freeze over a chill), into `out`; false when it has none. */
export function iceOn(s: Pick<KnownSoldier, "status" | "alive">, out: IceOn): boolean {
  let found = false;
  out.amount = 0;
  if (!s.alive) return false;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind !== "ice" || inst.amount <= 0) continue;
    const amount = clamp01(inst.amount) * look.shell;
    if (found && amount <= out.amount * out.look.shell) continue;
    out.look = look;
    out.amount = clamp01(inst.amount);
    // Cracking over its last `crack` s (the hold left: decay 0 ends it as the hold does).
    out.crack = look.crack > 0 ? clamp01(1 - inst.hold / look.crack) : 0;
    found = true;
  }
  return found;
}

/** Its rig holds its pose (frozen solid: an ice look's `still`). */
export function stillOf(s: Pick<KnownSoldier, "status" | "alive">): boolean {
  if (!s.alive) return false;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "ice" && look.still && inst.amount > 0) return true;
  }
  return false;
}

/** How much colder the thermal view sees the body than a living one (< 0: an ice look's `thermal`, the coldest; 0: none). */
export function chillOf(s: Pick<KnownSoldier, "status" | "alive">): number {
  if (!s.alive) return 0;
  let k = 0;
  for (const inst of s.status) {
    const look = statusLookOf(inst.id)?.body;
    if (look?.kind === "ice") k = Math.min(k, look.thermal * clamp01(inst.amount));
  }
  return k;
}

/**
 * The ice on a body standing at (x, y) facing `aim` (rad), its top `top` m up over ground `ground`: its shell over it
 * and, frozen, its crust round its feet. `gun`: how far forward its arms and gun reach (m); `seed` its own random.
 */
export function drawIce(out: DrawLists, ice: IceOn, x: number, y: number, aim: number, top: number, ground: number, gun: number, seed: number): void {
  const L = ice.look;
  const thick = L.shell * (0.35 + 0.65 * ice.amount);
  p0[0] = seed;
  p0[1] = thick;
  p0[2] = L.spikes;
  p0[3] = ice.crack;
  p1[0] = L.tint[0];
  p1[1] = L.tint[1];
  p1[2] = L.tint[2];
  p1[3] = 0;
  p2[0] = Math.min(GUN.max, Math.max(GUN.min, gun));
  out.entities.add("ice", x, y, top + 0.04, aim, SHELL_HALF, SHELL_HALF, SHELL_ORDER, p0, p1, p2);
  if (L.spikes <= 0) return;
  p1[3] = 1;
  out.entities.add("ice", x, y, ground + 0.015, aim, CRUST_HALF, CRUST_HALF, CRUST_ORDER, p0, p1, p2);
}

/** Its breath (`owed` puffs carried): a few small white wisps out of the mouth, forward and up. The puffs owed left. */
export function breathe(lit: Particles, rng: Rng, L: IceBody, owed: number, x: number, y: number, aim: number, mouth: number, dt: number): number {
  let due = owed + L.breath * dt;
  while (due >= 1) {
    due -= 1;
    const fx = Math.cos(aim);
    const fy = Math.sin(aim);
    for (let i = 0; i < 3; i++) {
      const v = rng.range(0.25, 0.55);
      const life = rng.range(0.9, 1.5);
      lit.spawn({
        x: x + fx * 0.2,
        y: y + fy * 0.2,
        z: mouth,
        vx: fx * v + rng.range(-0.08, 0.08),
        vy: fy * v + rng.range(-0.08, 0.08),
        vz: rng.range(0.05, 0.2),
        life,
        size: rng.range(0.04, 0.06),
        sizeEnd: rng.range(0.22, 0.34),
        color: L.mist,
        alpha: rng.range(0.28, 0.4),
        drag: 2.2,
        kind: LIT_KIND.Smoke,
        fadeIn: 0.06,
        fadeOut: life * 0.75,
      });
    }
  }
  return due;
}
