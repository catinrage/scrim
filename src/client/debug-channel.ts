/**
 * The debug channel (docs/plan principle 6: "the server only sends a client what its player may know"): the one way
 * anything on the client side reads what a client is not sent — a bot's mind, the match whole where the client's own
 * state has holes. It is the operator's: it exists where the match is stepped in this page for this client to run
 * (single player: the page's own server, client/listen.ts; a sim stepped in the page), and is absent otherwise — a
 * guest of a match has none, and neither has a game whose server is elsewhere.
 *
 * Two things read it, and nothing else on the client side may (tests/boundary-known.test.ts):
 *
 * - **the debug API** (`window.__scrim`, client/debug.ts) and the tests: `sim()` is the sim that is stepped, to read
 *   and to write — `__scrim.game.sim`, `Game.authority` — so a screenshot scenario that reads a bot's mode or sets a
 *   guard's meter by hand does it here;
 * - **the debug views** (the sandbox's hitboxes: ui/debug-overlay.ts), through `ClientContext.debug`: the match's
 *   bodies as they are, each bot's with what its mind is at — plain facts (`DebugFacts`), never the state itself.
 *
 * This module is the client side's one reader of what is the server's: a client system, the UI and the audio never
 * import it (they are handed `DebugFacts` by type alone).
 */
import type { Sim } from "../sim/sim";
import type { SimDriver } from "./driver";

/** A soldier as a debug view labels it: where it is, how it fares, and what its mind is at. */
export interface DebugBody {
  readonly id: number;
  readonly name: string;
  readonly team: number;
  readonly x: number;
  readonly y: number;
  readonly aim: number;
  readonly radius: number;
  readonly hp: number;
  readonly armour: number;
  /** What its mind is at ("patrol", "engage" …: a bot's mode); "": none — a player's body, or nobody says. */
  readonly mode: string;
}

/** What the debug views are told that the client's own state does not hold (see the header). */
export interface DebugFacts {
  /** Every living soldier of the match, as it is: those its player may not know of too. Read at once (the list is reused). */
  bodies(): readonly DebugBody[];
}

export interface DebugChannel extends DebugFacts {
  /**
   * The sim that is stepped — the match whole, the server's own in it. `writing` (the default): the caller may write
   * to it, and the game then looks for what changed every frame (client/driver.ts `authority`); false: it only reads.
   */
  sim(writing?: boolean): Sim;
}

type Body = { -readonly [K in keyof DebugBody]: DebugBody[K] };

/**
 * The debug channel of the game whose sim `driver` shows: there when the sim that is stepped is in this page and this
 * client's to run (`SimDriver.authority`), else undefined.
 */
export function debugChannelOf(driver: Pick<SimDriver, "authority">): DebugChannel | undefined {
  if (!driver.authority?.(false)) return undefined;
  const sim = (writing = true): Sim => {
    const truth = driver.authority?.(writing);
    if (!truth) throw new Error("The match's sim is no longer in this page: its debug channel is closed");
    return truth;
  };
  const kept: Body[] = [];
  const out: Body[] = [];
  return {
    sim,
    bodies() {
      out.length = 0;
      for (const s of sim(false).state.soldiers) {
        if (!s.alive) continue;
        const b = kept[out.length] ?? (kept[out.length] = { id: 0, name: "", team: 0, x: 0, y: 0, aim: 0, radius: 0, hp: 0, armour: 0, mode: "" });
        b.id = s.id;
        b.name = s.name;
        b.team = s.team;
        b.x = s.x;
        b.y = s.y;
        b.aim = s.aim;
        b.radius = s.radius;
        b.hp = s.hp;
        b.armour = s.armour;
        b.mode = s.bot?.mode ?? "";
        out.push(b);
      }
      return out;
    },
  };
}
