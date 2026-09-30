/**
 * The HUD's hint while a deployable is up in hand (ROADMAP Phase 5; the
 * user's playtest: a mine can't go within 2 m of another): why it cannot be
 * put down where the soldier stands — refused by its kind (a mine too close to
 * another: `EntityKindDef.refuse`, sim/items/deploy.ts), or no spot at all (no
 * floor ahead, no wall in reach) — or "" when it can (the placement marker,
 * client/systems/deployables.ts, says where). Read live, as the soldier moves.
 */
import { deployRefusal, deploySpot } from "../sim/items/deploy";
import { heldDef } from "../sim/items/inventory";
import type { SimContext } from "../sim/context";
import type { Soldier } from "../sim/state";

/** What each refusal says. */
const REFUSED: Readonly<Record<string, string>> = {
  "too-close": "Too close to another mine",
};

/** The hint for `s`'s deployable in hand ("": none — nothing to say, or not a deployable). */
export function deployHint(ctx: SimContext, s: Soldier): string {
  if (!s.alive || s.busy) return "";
  const action = heldDef(s).fire;
  if (action?.kind !== "deploy") return "";
  const at = deploySpot(ctx, s, action);
  if (!at) return action.place === "wall" ? "No wall in reach — face one" : "No room here";
  const why = deployRefusal(ctx, s, action, at);
  return why === null ? "" : (REFUSED[why] ?? "Can't put it here");
}
