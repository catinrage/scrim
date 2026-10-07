/**
 * The game's log, written (docs/plan/milestones/shell.md SH.5: "the game's
 * log beside what was typed"): what a match says of itself in the console's
 * scrollback (client/console/log.ts `GAME_LOG`) — that it began, who joined
 * and who left, who killed whom and with what — and, on a server, what the
 * server said to everyone (its console's `say`: client/net/server-console.ts).
 * A line as it happens, from the events this client is sent: a death out of
 * sight comes as the feed knows it (`kill`), nothing a player may not know is
 * written.
 *
 * Nothing behind the menus (a backdrop is nobody's match). Its listeners are
 * the match's sim's: they go with it.
 */
import { ITEMS } from "../../sim/content";
import type { SimEventMap } from "../../sim/events";
import { rosterOf } from "../../sim/interest/roster";
import { modeById } from "../../sim/teams/modes";
import { teamDef } from "../../sim/teams/teams";
import { GAME_LOG } from "../console/log";
import type { ClientSystem } from "../system";

/** What killed, in words: an item's name, else the source as the sim names it ("world", "fall"). */
const sourceName = (source: string): string => ITEMS.find(source)?.name ?? source;

export function consoleLogSystem(): ClientSystem {
  /** What the server said to everyone that is written already. */
  let said = 0;
  return {
    name: "console-log",
    update(ctx) {
      const admin = ctx.admin;
      if (!admin || admin.saidCount === said) return;
      for (const text of admin.since(said)) GAME_LOG.note("Server", text);
      said = admin.saidCount;
    },
    attach(ctx) {
      if (ctx.backdrop) return;
      const sim = ctx.sim;
      GAME_LOG.note("Match", `${modeById(sim.state.mode.id).name} on ${sim.map.data.def.name}`);
      // Everyone's name, kept: a soldier who has left is still named in the line that says so.
      const names = new Map<number, string>();
      for (const row of rosterOf(sim.state)) names.set(row.id, row.name);
      const nameOf = (id: number): string | null => {
        const now = rosterOf(sim.state).find((r) => r.id === id)?.name;
        if (now !== undefined) names.set(id, now);
        return now ?? names.get(id) ?? null;
      };
      const death = (e: SimEventMap["kill"]): void => {
        if (e.summon !== undefined || e.victimKind !== "soldier") return;
        const victim = nameOf(e.victimId);
        if (victim === null) return;
        const killer = e.killerId === e.victimId ? null : nameOf(e.killerId);
        GAME_LOG.note("Kill", killer === null ? `${victim} died  ·  ${sourceName(e.source)}` : `${killer} killed ${victim}  ·  ${sourceName(e.source)}`);
      };
      const ev = sim.events;
      return [
        ev.on("spawn", (e) => {
          if (names.has(e.soldierId)) return;
          const name = nameOf(e.soldierId);
          if (name !== null) GAME_LOG.note("Join", `${name} joined ${teamDef(sim.state, e.team).name}`);
        }),
        ev.on("leave", (e) => {
          const name = names.get(e.soldierId);
          names.delete(e.soldierId);
          if (name !== undefined) GAME_LOG.note("Left", `${name} left`);
        }),
        ev.on("death", death),
        ev.on("kill", death),
      ];
    },
  };
}
