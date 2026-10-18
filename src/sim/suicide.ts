/** Player-requested death: an ordinary death after the game's explicit, cancellable suicide hook. */
import type { SimContext } from "./context";
import { killSoldier } from "./death";
import { propose } from "./hooks/list";

/** Empty string: done. Otherwise a refusal suitable for the player's console. */
export function suicide(ctx: SimContext, id: number): string {
  const s = ctx.state.soldiers.find(s => s.id === id);
  if (!s || !s.alive || s.summon !== null) return "You must be alive and playing to use kill.";
  const proposal = propose(ctx, ctx.hooks.suicide, { soldierId: s.id, refusal: "" }, { refusal: "string" });
  if (!proposal) return "This game does not allow suicide.";
  if (proposal.refusal) return proposal.refusal.slice(0, 256);
  killSoldier(ctx, s, { attackerId: s.id, source: "world", damage: s.hp, angle: s.aim, x: s.x, y: s.y, z: 1, type: "crush", penetration: 0, byId: s.id, fromAbove: false });
  return s.alive ? "This game prevented your death." : "";
}
