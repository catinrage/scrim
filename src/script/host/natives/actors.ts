import { contentAllowed } from "../../../sim/script-content";
/** Script-owned NPCs share the ordinary join/leave path. Ownership stays in the script's private bag. */
import { ACTORS } from "../../../sim/content";
import { joinSoldier } from "../../../sim/join";
import { strike } from "../../../sim/summons/summon";
import type { NativeFn } from "../../engine/quickjs";
import type { HostedScript } from "../script";

const OWNED = "$actors";
export const ownsActor=(hs:HostedScript,id:number):boolean=>((hs.api.env.get(OWNED) as number[]|undefined)??[]).includes(id);
export function actorNatives(hs: HostedScript): Record<string, NativeFn> {
  const owned = (): number[] => (hs.api.env.get(OWNED) as number[] | undefined) ?? [];
  return {
    sSpawn: (team, actor, name, x, y) => {
      hs.must("Spawning an actor");
      hs.spendNativeWork(32);
      if (typeof team !== "number" || !Number.isInteger(team) || typeof actor !== "string" || !ACTORS.find(actor) || !contentAllowed(hs.api.sim.state,actor,"actor") || typeof name !== "string") return -1;
      if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return -1;
      const ctx = hs.api.sim;
      if (x < 0 || y < 0 || x >= ctx.map.w || y >= ctx.map.h) return -1;
      const ids = owned().filter((id) => ctx.state.soldiers.some((s) => s.id === id));
      if (ids.length >= 64 || ctx.state.soldiers.length >= 128 || !ctx.map.isWalkable(Math.floor(x), Math.floor(y))) return -1;
      const id = joinSoldier(ctx, { team, actor, name: name.slice(0, 32), x, y, isBot: true });
      if (id >= 0) hs.api.env.set(OWNED, [...ids, id]);
      return id;
    },
    sRemove: (id) => {
      hs.must("Removing an actor");
      hs.spendNativeWork(16);
      const ids = owned();
      if (typeof id !== "number" || !ids.includes(id)) return false;
      const s = hs.api.sim.state.soldiers.find((s) => s.id === id);
      if (!s?.isBot) return false;
      const removed = strike(hs.api.sim, id);
      if (removed) hs.api.env.set(OWNED, ids.filter((n) => n !== id));
      return removed;
    },
  };
}
