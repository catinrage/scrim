/**
 * A round's world reset, on the client (the sim's `roundReset`: sim/round-reset.ts — a new round of Strike, a
 * deathmatch's next match, any mode that plays in rounds): the picture forgets what the round before left, as the sim
 * has, and the round begins clean.
 *
 * - **What every system shares** goes here: the particles still in the air or lying about (smoke, sparks, casings,
 *   chips and debris, the bullet holes standing on walls), the decal map — blood, pools, smears and stains, holes,
 *   scorches and craters, burn lines and fuel splashes, tyre tracks, footprints; the wall faces' marks and the melt in
 *   the snow go with it (render/decals.ts, as after a restart) — and the interpolation's history: what the sim set back
 *   (a truck back where the map parked it) is drawn there at once, never gliding.
 * - **What a system keeps of its own** goes by its own word: a system that keeps a round's marks declares
 *   `clearRound` (client/system.ts) — the bodies left lying (soldiers), the blood still spreading and the marks
 *   waiting to be seen (effects), the sound rings and damage numbers (hud), embers, burning fuel, wires lying, heat
 *   traces … A new kind of mark joins the clean by declaring it.
 *
 * Nothing else is touched: what is drawn from the state — the doors, lamps and vehicles the sim put back — follows it;
 * the camera, the settings, the HUD's feed and the sky are not the round's.
 */
import type { SimView } from "../sim/view";
import type { Particles } from "./particles";
import type { ClientSystem } from "./system";

/** What the systems share that a round leaves marks on: the particle pools and the decal map. */
export interface RoundCanvas {
  readonly glow: Particles;
  readonly lit: Particles;
  /** Wipe the decal map (and the faces' marks, the melt) on the next frame. */
  clearDecals(): void;
  /** The motion drawn between ticks (client/interpolate.ts). */
  readonly interp: { reset(): void };
}

/** The round before is forgotten: the shared particles and decals, then every system that declares `clearRound`, in order. */
export function cleanRound(canvas: RoundCanvas, systems: readonly ClientSystem[]): void {
  canvas.glow.clear();
  canvas.lit.clear();
  canvas.clearDecals();
  canvas.interp.reset();
  for (const s of systems) s.clearRound?.();
}

/** Clean at every `roundReset` of `sim` (see the header). The release (the match's sim lets its listeners go with it). */
export function followRounds(sim: Pick<SimView, "events">, canvas: RoundCanvas, systems: readonly ClientSystem[]): () => void {
  return sim.events.on("roundReset", () => cleanRound(canvas, systems));
}
