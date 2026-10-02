/**
 * A headless client of a server (docs/plan M8.9 "headless bot clients for
 * load tests"): no page, no renderer — the game's own join
 * (src/client/join/join.ts) and its own replica driver
 * (src/client/replica-driver.ts) on a real socket, with a script at the
 * controls instead of a player. The tests of the server play through these,
 * and so does the soak (tools/net-soak.ts).
 *
 *   const a = await HeadlessClient.join("ws://localhost:4477", "Ada");
 *   a.enter();                         // ready: its player is put in the match
 *   a.advance(1 / 64, wander(7));      // a tick of its own: the script's command goes out
 */
import { joinServer, type JoinEnv, type JoinFailure, type JoinedMatch } from "../src/client/join/join";
import type { SimDriver } from "../src/client/driver";
import type { LagOptions } from "../src/client/net/lag";
import type { LaneStats } from "../src/net/link";
import { udpSocket } from "./udp-socket";
import type { OpenedMatch } from "../src/client/listen";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { CommandSet, Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { hostile } from "../src/sim/teams/teams";

/** What a script does on one tick: the command of the client's own soldier (missing fields idle), from what its replica shows. */
export type BotScript = (me: Soldier | undefined, sim: Sim, tick: number) => Partial<Command>;

/** A join that failed, thrown: what the player would have been told. */
export class JoinError extends Error {
  constructor(readonly failure: JoinFailure) {
    super(`${failure.title}: ${failure.message}`);
  }
}

const NONE: CommandSet = new Map();

export class HeadlessClient {
  /** Why the link was lost, once it has been (null: it is there, or this client left). */
  lost: JoinFailure | null = null;
  private readonly commands = new Map<number, Command>();
  /** Its own ticks so far. */
  ticks = 0;
  private gone = false;

  private constructor(
    readonly name: string,
    readonly match: JoinedMatch,
    readonly sim: Sim,
    readonly driver: SimDriver,
    private readonly cancel: () => void,
  ) {}

  /**
   * Join the server at `address` as `name`: the client, once the server's hello has come; a `JoinError` when it would
   * not have it. Its driver keeps time as a game's does (client/net/timeline.ts: the world played out a little behind
   * the server's clock, its commands stamped ahead of it and repeated, its own soldier predicted, what it saw said with
   * every command) — so a server under headless clients is under what real ones ask of it. `env.timed: false`: no time
   * of its own — it shows each state as it arrives and sends one tick's command for each of its own ticks, in step
   * with whoever makes the server's (a test that steps both by hand).
   */
  static join(
    address: string,
    name: string,
    o: { readonly token?: string; readonly env?: JoinEnv; /** Its link is made to take time (client/net/lag.ts). */ readonly net?: LagOptions; /** Its link has a datagram socket to give its unreliable lane (net/lane.ts; tools/udp-socket.ts): as the desktop app's has. */ readonly udp?: boolean } = {},
  ): Promise<HeadlessClient> {
    // (Its datagrams go to the host its WebSocket goes to: an address, or a name the system knows.)
    const env: JoinEnv = o.udp ? { ...o.env, datagrams: (url) => udpSocket(new URL(url).hostname.replace(/^\[|\]$/g, "")) } : (o.env ?? {});
    return new Promise((resolve, reject) => {
      let client: HeadlessClient | null = null;
      const joining = joinServer(
        { address, name, ...(o.token ? { token: o.token } : {}), ...(o.net ? { net: o.net } : {}) },
        {
          joined: (match) => {
            // (No game: the recipe a game would hand its opener is nothing to a server elsewhere.)
            const opened = (match.open as () => OpenedMatch)();
            client = new HeadlessClient(name, match, opened.sim, opened.driver, () => joining.cancel());
            resolve(client);
          },
          failed: (why) => {
            if (client) client.lost = why;
            else reject(new JoinError(why));
          },
        },
        env,
      );
    });
  }

  /** How its link's unreliable lane is doing (net/link.ts `LaneStats`); null: the link cannot tell. */
  get lane(): LaneStats | null {
    return (this.driver as { lane?: () => LaneStats | null }).lane?.() ?? null;
  }

  /** The soldier the server says this client's player is (-1: none yet). */
  get you(): number {
    return this.driver.you ?? -1;
  }

  /** Its own soldier, as its replica holds it. */
  get me(): Soldier | undefined {
    return this.you >= 0 ? this.sim.soldier(this.you) : undefined;
  }

  /** The map and the programs are "loaded": the server is told the client is ready, and puts its player in the match — on side `side`, when it asks for one. */
  enter(side?: number): void {
    this.driver.enter?.(side);
  }

  /** `seconds` of the client's time pass: for each of its ticks now due, the script's command for its soldier goes out. Returns the server ticks shown since the last call. */
  advance(seconds: number, play?: BotScript): number {
    if (this.gone) return 0;
    return this.driver.advance(seconds, () => {
      this.ticks++;
      const me = this.me;
      if (!me || !play) return NONE;
      this.commands.clear();
      this.commands.set(me.id, { ...idleCommand(me.aim), ...play(me, this.sim, this.ticks) });
      return this.commands;
    });
  }

  /** Leave: the link is closed with a goodbye. */
  leave(): void {
    if (this.gone) return;
    this.gone = true;
    this.driver.close();
    this.cancel();
  }
}

/**
 * A script that plays like someone restless: it runs a leg, turns, runs another; it aims at the nearest enemy its
 * replica holds and fires in bursts, else along its way; down, it asks to come back. `seed` sets its legs apart from
 * another's (no dice: the same seed plays the same).
 */
export function wander(seed: number): BotScript {
  return (me, sim, tick) => {
    if (!me) return {};
    if (!me.alive) return { buttons: tick % 16 < 8 ? BUTTON.Respawn : 0 };
    const leg = Math.floor(tick / 96) + seed * 7;
    const heading = ((leg * 2.399963) % (Math.PI * 2)) - Math.PI;
    let aim = heading;
    let dist = 8;
    let fire = false;
    let near = Number.POSITIVE_INFINITY;
    for (const s of sim.state.soldiers) {
      if (!s.alive || s.id === me.id || !hostile(sim.state, me, s)) continue;
      const d = Math.hypot(s.x - me.x, s.y - me.y);
      if (d >= near) continue;
      near = d;
      aim = Math.atan2(s.y - me.y, s.x - me.x);
      dist = d;
      fire = d < 30;
    }
    const buttons = (fire && (tick + seed * 5) % 24 < 14 ? BUTTON.Fire : 0) | ((tick + seed) % 640 === 0 ? BUTTON.Reload : 0);
    return { moveX: Math.cos(heading), moveY: Math.sin(heading), aimAngle: aim, aimDist: dist, buttons };
  };
}
