/**
 * A match server's send side in small, for the interest tests (not a test file itself): a sim, its events gathered
 * tick by tick with their stamps, and each player's knowledge — so a test steps the sim and reads what each player
 * was sent (`clientFrame`: the state it may have, the roster, the events), as a server's seam will give it.
 */
import type { SimEventMap, SimEventType } from "../src/sim/events";
import { beginPass, clientFrame, copyKnowledge, createKnowledge, newPass, type ClientFrame, type Knowledge, type TickEvent } from "../src/sim/interest";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { newPlayerView, playerView, type PlayerView } from "../src/sim/perception/player";
import { Sim, type CommandSet } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { letGo } from "./sim-fixtures";

/**
 * 64 × 34, walled: a tall wall down x 24 (y 12–20), a low wall down x 30 (y 4–9), a roofed arcade (x 40–46,
 * y 22–28), a lantern at (44, 6).
 */
function viewYard(): MapDef {
  const rows: string[] = [];
  for (let y = 0; y < 34; y++) {
    let row = "";
    for (let x = 0; x < 64; x++) {
      const edge = x === 0 || y === 0 || x === 63 || y === 33;
      const tall = x === 24 && y >= 12 && y <= 20;
      const low = x === 30 && y >= 4 && y <= 9;
      const roof = x >= 40 && x <= 46 && y >= 22 && y <= 28;
      const lamp = x === 44 && y === 6;
      row += edge || tall ? "H" : low ? "n" : roof ? "c" : lamp ? "L" : x === 2 && y === 2 ? "A" : x === 61 && y === 31 ? "B" : ".";
    }
    rows.push(row);
  }
  return { id: "test-view", name: "View yard", map: rows, legend: { c: { tile: { covered: true, floor: "paving" } } } };
}
export const VIEW_YARD_DEF = viewYard();
export const VIEW_YARD = parseMap(VIEW_YARD_DEF);

/** Either side of the yard's tall wall (x 24), level with its middle: out of each other's sight. */
export const WEST = { x: 18.5, y: 16.5 } as const;
export const EAST = { x: 28.5, y: 16.5 } as const;
/** West of the wall like WEST, in its plain sight. */
export const NEAR = { x: 21.5, y: 15.5 } as const;

export interface Served {
  readonly sim: Sim;
  /** Every event of the last step, with its stamp: what the filter was given. */
  readonly events: readonly TickEvent[];
  /** Step once — bots think for themselves, `commands` drive the rest, anyone left out lets go — and make every player's frame. */
  step(commands?: CommandSet): void;
  /** `ticks` steps. */
  run(ticks: number, commands?: (i: number) => CommandSet): void;
  /** The frame made for player `id` (a soldier's id; -1: a spectator) at the last step. */
  frame(id: number): ClientFrame;
  /** What player `id` knows of the world it cannot see (its knowledge, moved on each step). */
  knowledge(id: number): Knowledge;
  /** The view player `id` had at the last step. */
  view(id: number): PlayerView;
}

const NONE: CommandSet = new Map();

/**
 * Serve `sim` to `players` (soldier ids; -1 for a spectator): each knows the world as it is now, and gets a frame
 * a step from here on.
 */
export function serve(sim: Sim, players: readonly number[]): Served {
  // What happened since the last frame: the tick's own events, and those of what was done to the sim between two ticks
  // (an action's, a test's hand: stamped with the tick to come).
  const pending: TickEvent[] = [];
  const events: TickEvent[] = [];
  sim.events.onAny((type, payload, stamp) => pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload }));
  const base = createKnowledge(sim);
  const knowledge = new Map<number, Knowledge>();
  const views = new Map<number, PlayerView>();
  const frames = new Map<number, ClientFrame>();
  // What is made once for every player of a step (sim/interest/pass.ts), as a server's filter shares it.
  const pass = newPass();
  for (const id of players) {
    knowledge.set(id, copyKnowledge(base));
    views.set(id, newPlayerView());
  }
  const served: Served = {
    sim,
    events,
    step(commands = NONE) {
      sim.step(letGo(sim, commands));
      events.length = 0;
      events.push(...pending.splice(0));
      beginPass(pass);
      for (const id of players) frames.set(id, clientFrame(sim, playerView(sim, id, views.get(id)!), knowledge.get(id)!, events, pass));
    },
    run(ticks, commands = () => NONE) {
      for (let i = 0; i < ticks; i++) served.step(commands(i));
    },
    frame(id) {
      const f = frames.get(id);
      if (!f) throw new Error(`no frame for player ${id}: step first`);
      return f;
    },
    knowledge: (id) => knowledge.get(id)!,
    view: (id) => views.get(id)!,
  };
  return served;
}

/** The soldier with id `id` in a frame's state, or undefined: the player does not know its body. */
export const inFrame = (f: ClientFrame, id: number): Soldier | undefined => f.state.soldiers.find((s) => s.id === id);

/** The events of type `type` in a frame: each one's fields, with its stamp. */
export const got = <K extends SimEventType>(f: ClientFrame, type: K): (SimEventMap[K] & { tick: number; seq: number })[] =>
  f.events.filter((e) => e.type === type).map((e) => ({ ...(e.payload as SimEventMap[K]), tick: e.tick, seq: e.seq }));
