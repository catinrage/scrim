/**
 * A veiled body as it is drawn (light and shadow: sim/veil.ts `Soldier.veil`; the look: an item look's `light.veil`):
 * what the soldiers' system asks for each body it draws. A body nobody but its wearer, its friends and an eye close
 * enough can make out is, to them, a thinned shape with a bright edge — through the body's own fade and rim, nothing
 * of the soldier's shader.
 */
import { veilOf } from "../sim/veil";
import { lookOf } from "./looks";
import type { VeilLook } from "./looks/light-looks";
import type { KnownSoldier } from "../sim/known";

/** The look of the veil soldier `s` has gathered at all (null: none gathered, or what it wears has no look). */
export function veilLookOf(s: Readonly<Pick<KnownSoldier, "items" | "veil" | "alive">>): VeilLook | null {
  if (!s.alive || !(s.veil > 0)) return null;
  const worn = veilOf(s);
  return (worn && lookOf(worn.item)?.light?.veil) || null;
}

/** How its veil thins, the further it has gathered: smoothly, most of it in the last half. */
const gathered = (veil: number): number => {
  const v = Math.min(1, Math.max(0, veil));
  return v * v * (3 - 2 * v);
};

/** The share of a veiled body left to see (× its own fade), its veil gathered `veil` (0..1). */
export const veiledAlpha = (look: VeilLook, veil: number): number => 1 - (1 - look.alpha) * gathered(veil);

/** A veiled body's rim light (× its own). */
export const veiledRim = (look: VeilLook, veil: number): number => 1 + (look.rim - 1) * gathered(veil);
