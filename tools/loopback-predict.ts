/**
 * The other way single player could have run through a server (docs/plan M7:
 * "decide by measurement"), kept as a measuring tool only — the game does not
 * use it (tools/loopback-bench.ts does): the server on its own clock, its
 * states a frame behind, and the local soldier predicted (sim/predict.ts
 * `predictSoldier`) so that at least its own body answers at once.
 *
 * One frame, in this prototype:
 *
 * 1. what the server sent after its last ticks arrives (the link holds its
 *    deliveries, as a socket's wait for a later turn): the local soldier is
 *    put back as the server last gave it, the state is applied, and the
 *    commands the server has not taken yet are predicted again on top;
 * 2. the client's ticks: each one's commands are sampled, sent, and the local
 *    soldier's own step is taken with them at once;
 * 3. the server's ticks, on its own clock: it takes what has reached it.
 *
 * What it leaves out is everything a real one needs and M8 builds: the hands
 * (a shot is heard when the server's word comes back), corrections smoothed,
 * predicted events matched with the server's, an interpolation buffer for
 * everything else. It is as cheap as prediction gets.
 */
import type { SimDriver } from "../src/client/driver";
import type { OpenedMatch } from "../src/client/listen";
import { ReplicaDriver } from "../src/client/replica-driver";
import { loopback, type Loopback } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer } from "../src/server/match-server";
import type { Dispatch } from "../src/sim/actions";
import type { Command } from "../src/sim/command";
import type { MapData } from "../src/sim/map-types";
import { InertContext, predictSoldier } from "../src/sim/predict";
import type { MatchRecipe } from "../src/sim/recipe";
import type { CommandSet, Sim } from "../src/sim/sim";
import { clonePlain } from "../src/sim/snapshot";
import type { Soldier } from "../src/sim/state";
import type { SimEvents, SimView } from "../src/sim/view";

export class PredictingDriver implements SimDriver {
  private readonly ctx: InertContext;
  /** The local soldier as the server last gave it: what its states are applied onto. */
  private auth: Soldier | null = null;
  /** Commands sent that no server tick has taken yet: the client's tick each was stamped with, and the command. */
  private pending: { tick: number; command: Command }[] = [];
  private clientTick: number;
  /** Corrections: how far the server's soldier was from where it was predicted to be (m), each time a state came. */
  readonly corrections: number[] = [];

  constructor(
    private readonly inner: ReplicaDriver,
    private readonly server: MatchServer,
    private readonly link: Loopback<ClientMessage, ServerMessage>,
  ) {
    this.ctx = new InertContext(inner.sim);
    this.clientTick = inner.sim.state.tick;
    this.keep();
  }

  get view(): SimView {
    return this.inner.view;
  }

  get events(): SimEvents {
    return this.inner.events;
  }

  get alpha(): number {
    return this.inner.alpha;
  }

  get timeScale(): number {
    return this.inner.timeScale;
  }

  set timeScale(scale: number) {
    this.inner.timeScale = scale;
  }

  authority(): Sim {
    return this.server.sim;
  }

  dispatch: Dispatch = (action) => this.inner.dispatch(action);

  private me(): Soldier | undefined {
    return this.inner.sim.soldier(this.inner.you);
  }

  private keep(): void {
    const me = this.me();
    this.auth = me ? clonePlain(me) : null;
  }

  advance(realSeconds: number, commands: () => CommandSet): number {
    // 1. The server's word from its last ticks: onto the soldier as the server knows it, then the prediction again.
    if (this.link.waiting > 0) {
      const me = this.me();
      const predicted = me ? { x: me.x, y: me.y } : null;
      if (me && this.auth) Object.assign(me, clonePlain(this.auth));
      this.link.flush();
      this.keep();
      this.ctx.refresh();
      this.pending = this.pending.filter((p) => p.tick > this.inner.ack);
      const now = this.me();
      if (now) {
        let tick = this.inner.sim.state.tick;
        for (const p of this.pending) predictSoldier(this.ctx, now.id, p.command, ++tick);
        if (predicted) this.corrections.push(Math.hypot(now.x - predicted.x, now.y - predicted.y));
      }
    }
    // 2. The client's ticks: sampled, sent, and its own soldier stepped at once.
    const made = this.inner.advance(realSeconds, () => {
      const given = commands();
      const mine = given.get(this.inner.you);
      const local = this.me();
      if (mine && local) {
        this.pending.push({ tick: ++this.clientTick, command: mine });
        predictSoldier(this.ctx, local.id, mine, this.inner.sim.state.tick + this.pending.length);
      } else this.clientTick++;
      return given;
    });
    // 3. The server's own ticks, with what has reached it; what it sends waits for the next frame.
    this.link.flush();
    this.server.advance(realSeconds);
    return made;
  }

  resync(): void {
    this.inner.resync();
  }

  close(): void {
    this.inner.close();
    this.server.close();
  }
}

/** A match opened the predicting way (`GameOptions.open`): a server, a link that holds its deliveries, the driver above. */
export function openPredicting(recipe: MatchRecipe & { readonly map: MapData }): OpenedMatch {
  const server = new MatchServer(recipe);
  const link = loopback<ClientMessage, ServerMessage>({ deferred: true });
  // (The driver keeps no time of its own here: this prototype is the timing, in its barest shape.)
  const inner = new ReplicaDriver(link.client, { map: () => recipe.map, timed: false });
  server.connect(link.server, { soldier: server.players[0] ?? -1, operator: true });
  link.flush();
  const driver = new PredictingDriver(inner, server, link);
  return { sim: inner.sim, driver, you: inner.you };
}
