/**
 * The player's own hands on a link that takes time, measured against the server's (not a test file itself): what
 * tests/net-hands.test.ts holds to thresholds and tools/net-feel.ts prints. The real server on its own clock, a
 * real driver behind a loopback link with latency (tests/lag-fixtures.ts), and a busy player among bots that fight:
 * it runs about, fires in bursts, reloads, switches to its sidearm and back, throws a grenade.
 *
 * - **agreement**: for every tick the prediction stood at, what it had in hand — the item, its rounds, its reload's
 *   stage — against what the server had on that tick;
 * - **what the player saw corrected**: the most rounds the shown count was ever off by; and the reload's ring as the
 *   HUD draws it (ui/format.ts `reloadProgress`), frame to frame: the furthest it ever went back, and how often it
 *   started again (gone unfinished, and back within a quarter of a second);
 * - **what the player heard**: of the server's shots, reload stages, switches and throws of its own, how many were
 *   heard at once (as the prediction said them), how many late (from the server's word: the prediction had not said
 *   them), and how many twice (there must be none); and what it heard that the server never made.
 */
import { shares } from "../src/client/listen";
import type { LagOptions } from "../src/client/net/lag";
import { PREDICTED } from "../src/client/replica-driver";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { ServerOptions } from "../src/server/match-server";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { SimEventType } from "../src/sim/events";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { reloadProgress } from "../src/ui/format";
import { NetWorld } from "./lag-fixtures";

/** Team Deathmatch on Dust Yard, the player among bots that fight (nobody dies of it: what is measured is its hands). */
const FIGHT: MatchRecipe = { mode: "tdm", map: DUST_YARD, bots: [2, 3], seed: 8, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: true, godMode: true } } };

/** The inventory's categories by index (sim/content/categories.ts): the keys 1, 2 and 4. */
const SLOT = { primary: 0, sidearm: 1, grenades: 3 } as const;

/**
 * A busy player's command for the server's tick `t`: twelve seconds that go round — bursts of fire on the run, a
 * reload, the sidearm and a few rounds of it, a grenade (the pin, then the throw), the primary again.
 */
export function busy(t: number): Command {
  const second = Math.floor(t / 64) % 12;
  const at = t % 64;
  const c: Command = { ...idleCommand(0), aimAngle: (t * 0.013) % (Math.PI * 2), aimDist: 10, moveX: Math.cos(t * 0.01), moveY: Math.sin(t * 0.017) };
  let buttons = 0;
  if (second === 1 || second === 2 || second === 7) buttons |= at % 24 < 15 ? BUTTON.Fire : 0;
  if (second === 3 && at === 1) buttons |= BUTTON.Reload;
  if (second === 4) buttons |= BUTTON.Crouch;
  if (second === 5 && at === 1) c.slot = SLOT.sidearm;
  if (second === 5 && at > 30 && at % 12 === 0) buttons |= BUTTON.Fire;
  if (second === 8 && at === 1) c.slot = SLOT.grenades;
  if (second === 8 && at > 20 && at < 50) buttons |= BUTTON.Fire;
  if (second === 10 && at === 1) c.slot = SLOT.primary;
  if (second === 11) buttons |= BUTTON.Walk;
  c.buttons = buttons;
  return c;
}

/** What is in a soldier's hand: the item's uid, its rounds, the reload's stage. */
interface Hand {
  readonly hand: number;
  readonly mag: number;
  readonly stage: string;
}

const handOf = (s: Readonly<Soldier>): Hand => ({ hand: s.hand, mag: s.items.find((it) => it.uid === s.hand)?.mag ?? -1, stage: s.reloadStage });

/** How the server's own events of one kind were heard by the player they are of. */
export interface HeardOf {
  /** The server made this many. */
  made: number;
  /** Heard as the prediction said them, before the server's word. */
  atOnce: number;
  /** Heard from the server's word alone: the prediction had not said them. */
  late: number;
  /** Heard both ways (there must be none). */
  twice: number;
  /** Said by the prediction, and the server never made them. */
  never: number;
}

export interface HandsResult {
  /** Ticks the prediction stood at that the server then made. */
  readonly ticks: number;
  /** Of them: the item in hand was the server's, its rounds were, the reload's stage was. */
  readonly item: number;
  readonly rounds: number;
  readonly reload: number;
  /** The most the shown count was ever off the server's for the same tick (rounds). */
  readonly worst: number;
  /** The reload's ring as the HUD draws it: the furthest it went back from one frame to the next (a share of the whole ring, 0: never). */
  readonly ringBack: number;
  /** Reloads the player saw start again: the ring gone before it was full, and back within a quarter of a second. */
  readonly ringRestarts: number;
  /** Its own events, by kind (`shot`, `reload`, `switch`, `throw`). */
  readonly heard: Readonly<Record<string, HeardOf>>;
  /** Ticks the server made on a held command (none of the player's had come). */
  readonly held: number;
  readonly net: ReturnType<NetWorld["clients"][number]["driver"]["net"]>;
}

const KINDS: readonly SimEventType[] = ["shot", "reload", "switch", "throw"];

/** The busy player's `seconds` on a link: its hands predicted, against the server's. `guest`: it is sent what a dedicated server sends a client. */
export function playHands(lag: LagOptions, seconds: number, o: { guest?: boolean; fps?: number } = {}): HandsResult {
  const options: ServerOptions = o.guest ? { ...shares(true), known: true, precise: true } : {};
  const world = new NetWorld(FIGHT, options);
  const sim = world.server.sim;
  let me = -1;
  let client: ReturnType<NetWorld["join"]> | null = null;
  /** Of the server's ticks made so far, how many the player's commands are yet to run for (server/command-buffer.ts: late ones wait, and are run as they come). */
  const pending = (): number => (client ? world.server.commandsOf(client.seat)!.pending : 0);
  // The server's hands after each of the player's ticks it ran (the last of those a tick ran: a tick that caught up
  // with a late burst ran several, and only the last is seen).
  const truth = new Map<number, Hand>();
  const step = sim.step.bind(sim);
  sim.step = (commands: CommandSet, actions) => {
    const tick = world.server.steps + 1;
    step(commands, actions);
    truth.set(tick - pending(), handOf(sim.soldier(me)!));
  };
  client = world.join({ lag: { seed: 41, ...lag }, fps: o.fps ?? 60, play: (tick) => busy(tick) });
  me = client.you;
  const prediction = client.driver.timing!.prediction!;
  // Its own events: what the server made of each kind, and how the player heard each (by the sim's tick and a key).
  const keyOf = (type: SimEventType, payload: object): string => `${type}:${(payload as { stage?: string }).stage ?? (payload as { to?: string }).to ?? (payload as { kind?: string }).kind ?? ""}`;
  interface Noted {
    readonly key: string;
    readonly tick: number;
    used: boolean;
  }
  const made: (Noted & { readonly of: number })[] = [];
  const said: Noted[] = [];
  const told: Noted[] = [];
  // (Each with the sim's tick it was made on, and the one of the player's ticks it came of: as many before as the
  // player's commands were behind as it ran — the tick a prediction says it on.)
  sim.events.onAny((type, payload, stamp) => {
    if (KINDS.includes(type) && (payload as { soldierId?: number }).soldierId === me) made.push({ key: keyOf(type, payload), tick: stamp.tick, of: stamp.tick - pending(), used: false });
  });
  client.replica.events.onAny((type, payload, stamp) => {
    if (!KINDS.includes(type) || (payload as { soldierId?: number }).soldierId !== me) return;
    (stamp.seq === PREDICTED ? said : told).push({ key: keyOf(type, payload), tick: stamp.tick, used: false });
  });
  const predicted = new Map<number, Hand>();
  const shown = new Map<number, number>();
  // The ring, frame by frame: where it stood last frame (-1: none), in whose hand, and when one last went unfinished.
  let ring = -1;
  let ringOf = -1;
  let ringBack = 0;
  let ringRestarts = 0;
  let cutAt = Number.NEGATIVE_INFINITY;
  world.run(2000);
  const heldEarly = world.server.commandsOf(client.seat)!.held;
  world.run(seconds * 1000 - 2000, (c) => {
    const body = prediction.body;
    if (!body) return;
    predicted.set(prediction.tick, handOf(body));
    // What the HUD reads: the replica's record, which shows the copy.
    const record = c.replica.soldier(me)!;
    shown.set(prediction.tick, handOf(record).mag);
    const now = reloadProgress(record);
    const same = record.hand === ringOf;
    if (now >= 0 && ring >= 0 && same) ringBack = Math.max(ringBack, ring - now);
    // (Gone before it was full with the item still in hand: taken back. Back at once: the player saw it start again.)
    if (now < 0 && ring >= 0 && ring < 0.9 && same) cutAt = world.ms;
    if (now >= 0 && ring < 0 && world.ms - cutAt <= 250) ringRestarts++;
    ring = now;
    ringOf = record.hand;
  });
  let ticks = 0;
  let item = 0;
  let rounds = 0;
  let reload = 0;
  let worst = 0;
  for (const [tick, p] of predicted) {
    const t = truth.get(tick);
    if (!t) continue;
    ticks++;
    if (p.hand === t.hand) item++;
    if (p.hand === t.hand && p.mag === t.mag) rounds++;
    if (p.stage === t.stage) reload++;
    if (p.hand === t.hand) worst = Math.max(worst, Math.abs((shown.get(tick) ?? p.mag) - t.mag));
  }
  // Each of the server's, as the player heard it: the prediction's own of the same kind within a few ticks of it
  // (the nearest not yet taken), or the server's word for that very tick.
  const heard: Record<string, HeardOf> = {};
  for (const kind of KINDS) heard[kind] = { made: 0, atOnce: 0, late: 0, twice: 0, never: 0 };
  const kindOf = (key: string): string => key.split(":")[0]!;
  const take = (list: Noted[], key: string, tick: number, within: number): boolean => {
    let best: Noted | null = null;
    for (const e of list) if (!e.used && e.key === key && Math.abs(e.tick - tick) <= within && (!best || Math.abs(e.tick - tick) < Math.abs(best.tick - tick))) best = e;
    if (best) best.used = true;
    return best !== null;
  };
  for (const e of made) {
    const h = heard[kindOf(e.key)]!;
    h.made++;
    const once = take(said, e.key, e.of, 16);
    const late = take(told, e.key, e.tick, 0);
    if (once) h.atOnce++;
    if (late && !once) h.late++;
    if (late && once) h.twice++;
  }
  // (What the prediction said of ticks the server had not made yet as the run ended is not "never".)
  const last = sim.state.tick;
  for (const e of said) if (!e.used && e.tick <= last) heard[kindOf(e.key)]!.never++;
  const held = world.server.commandsOf(client.seat)!.held - heldEarly;
  const net = client.driver.net();
  world.close();
  return { ticks, item, rounds, reload, worst, ringBack, ringRestarts, heard, held, net };
}
