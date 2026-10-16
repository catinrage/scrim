/**
 * The hint line's word on hands up (sim/hands-up.ts): its key pressed with something in hand does nothing in the sim —
 * the line says why for a moment: "Holster first (0) — then hands up". Up, it says how to put them down again while
 * standing still is all there is to it. Pure but for its clock.
 */
import { held } from "../sim/items/inventory";
import type { OwnSoldier } from "../sim/known";

/** How long the refusal stays on the line (s, real time). */
export const REFUSED_HOLD = 1.6;
export const HOLSTER_FIRST = "Holster first (0) — then hands up";

export class HandsUpHint {
  private left = 0;

  /** A frame: `pressed` its key this frame; `dt` real seconds. */
  update(me: Readonly<OwnSoldier> | undefined, pressed: boolean, dt: number): void {
    this.left = Math.max(0, this.left - dt);
    if (pressed && me?.alive && !me.handsUp && held(me) !== null) this.left = REFUSED_HOLD;
    if (me?.handsUp || !me?.alive) this.left = 0;
  }

  /** The line's text now ("" for nothing). */
  get text(): string {
    return this.left > 0 ? HOLSTER_FIRST : "";
  }
}
