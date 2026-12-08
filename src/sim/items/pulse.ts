/**
 * The pulse behaviour (sound: a bell rung — `PulseAction`): the trigger gate (sim/items/trigger.ts: a press a ring,
 * a round of its magazine each — run dry, a dull click), then the ring. A ring is two things at once:
 *
 * - **the wave** (sim/pulse.ts `startPulse`): from the wielder's centre at the height of its hands, its front running
 *   out at the action's speed to its reach, through walls, marking each enemy it passes for the wielder's side;
 * - **the sound** (sim/noise.ts): a noise as far as the action's `heard`, put down to the wielder, that no wall cuts
 *   (`loud` 1: the hearing rule's own share, whole) — every enemy bot that near goes to look where it was rung, and
 *   every player that near sees its ring: the price of ringing it.
 *
 * In a prediction (sim/predict.ts) the ring is taken and its round spent; its wave and its noise are the world's.
 */
import type { SimContext } from "../context";
import { makeNoise } from "../noise";
import { startPulse } from "../pulse";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { spendRound } from "./reload";
import { botPressOf, pullTrigger } from "./trigger";
import type { ItemDef, PulseAction } from "./types";
import type { Wielder } from "./wielder";

/** s the hand is at it (the swing of the wrist: nothing else is done with that hand meanwhile). */
const RING_TIME = 0.35;
/** A ring is heard through every wall: the whole of what stands between defied (sim/perception/hearing.ts `loud`). */
const THROUGH_WALLS = 1;

export const pulseBehaviour: ActionBehaviour<PulseAction> = {
  kind: "pulse",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, ring),
  botPress: (action) => botPressOf(action.trigger),
};

/** One ring of `action` by `w` with `item` (the caller checked the trigger, the timers and the magazine). */
export function ring(ctx: SimContext, w: Wielder, def: ItemDef, action: PulseAction, item: ItemInstance): void {
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  // (No shot: it lights nobody in the dark — sim/dark-sight.ts reads `sinceShot` — and seeds no round's jitter.)
  w.hands.actionTimer = RING_TIME;
  startPulse(ctx, { x: w.x, y: w.y, z: w.muzzleZ, owner: w.id, team: w.team, item: def.id, wave: action.wave, mountId: w.mountId });
  makeNoise(ctx, { x: w.x, y: w.y, z: w.muzzleZ, reach: action.heard, by: w.id, source: def.id, loud: THROUGH_WALLS });
}
