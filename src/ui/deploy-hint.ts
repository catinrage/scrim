/**
 * The HUD's hint while a deployable is up in hand (ROADMAP Phase 5; the
 * user's playtests: a mine can't go within 2 m of another; the drone refused
 * under a roof must say so): exactly why it cannot be put down where the
 * soldier stands (sim/items/deploy.ts `deployBlocked`: under a roof, no room,
 * no wall in reach, too close to another mine) — a drone's launch in its own
 * words — or "" when it can (the placement marker,
 * client/systems/deployables.ts, says where). Read live, as the soldier moves.
 */
import { deployBlocked } from "../sim/items/deploy";
import { heldDef } from "../sim/items/inventory";
import type { SimRead } from "../sim/context";
import type { OwnSoldier } from "../sim/known";

/** What each refusal says. */
const REFUSED: Readonly<Record<string, string>> = {
  "too-close": "Too close to another mine",
  "no-room": "No room here",
  "no-wall": "No wall in reach — face one",
  roof: "Can't put it under a roof",
};

/** What each refusal says of a launch (a deployable that seats its owner to fly it: the drone). */
const LAUNCH: Readonly<Record<string, string>> = {
  roof: "Can't launch under a roof",
  "no-room": "Can't launch: no room ahead",
};

/** The hint for `s`'s deployable in hand ("": none — nothing to say, or not a deployable). */
export function deployHint(ctx: SimRead, s: OwnSoldier): string {
  if (!s.alive || s.busy) return "";
  const action = heldDef(s).fire;
  if (action?.kind !== "deploy") return "";
  const why = deployBlocked(ctx, s, action);
  if (why === null) return "";
  return (action.pilot ? LAUNCH[why] : undefined) ?? REFUSED[why] ?? "Can't put it here";
}
