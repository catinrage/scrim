/**
 * Sound's item actions (docs/plan/milestones/arcana.md, batch 5): the shapes content fills for a wave sent out —
 * part of `ActionDef` (sim/items/types.ts, which names them too). Their own file: that one is long enough.
 *
 * APPEND ONLY.
 */
import type { StatusId, TriggerDef } from "./types";

/**
 * A wave (appended, sound — sim/pulse.ts): its front runs out from where it was made at `speed` m/s to `reach` m,
 * through whatever stands in its way — sound finds its way, and this is nothing but sound —, and each living enemy of
 * its maker's it passes takes `status` for `hold` s, dosed by its maker (`spotted`: its side's sight has him).
 */
export interface PulseDef {
  readonly speed: number;
  readonly reach: number;
  readonly status: StatusId;
  readonly hold: number;
}

/**
 * A pulse (appended, sound — sim/items/pulse.ts: a bell rung): one press of its trigger sends a wave out from the
 * wielder (`wave`), and makes a noise heard `heard` m away that no wall cuts (sim/noise.ts: `loud`) — whoever is that
 * near knows where it was rung. Each ring spends a round of its magazine.
 */
export interface PulseAction {
  readonly kind: "pulse";
  readonly trigger: TriggerDef;
  readonly wave: PulseDef;
  readonly heard: number;
}
