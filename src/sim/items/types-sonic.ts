/**
 * Sound's item actions (docs/plan/milestones/arcana.md, batch 5): the shapes content fills for a wave sent out and
 * for a scream — parts of `ActionDef` (sim/items/types.ts, which names them too). Their own file: that one is long
 * enough.
 *
 * APPEND ONLY.
 */
import type { PushForce } from "../forces/types";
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

/**
 * A scream (sim/items/scream.ts: a horn blown): one press of its trigger, a round of its magazine. From its mouth —
 * the wielder's reach ahead of it, at the height of its hands — down the cone of its `force` (a push: `arc` either
 * side of the aim, `radius` long; walls stop it as they stop a blast):
 *
 * - whoever stands in it — friend or foe, not the wielder — is deafened and dazed, at `deafen` and `daze` × how much
 *   of the cone reaches it (sim/cone.ts);
 * - the push holds there for `hold` s (sim/forces/held.ts, by the forces' rules: sim/forces/forces.ts): soldiers
 *   carried away from the mouth, loose things thrown, what flies into it batted back;
 * - and it is a noise heard `heard` m away, put down to the wielder (sim/noise.ts).
 */
export interface ScreamAction {
  readonly kind: "scream";
  readonly trigger: TriggerDef;
  readonly force: PushForce;
  readonly hold: number;
  readonly deafen: number;
  readonly daze: number;
  readonly heard: number;
}
