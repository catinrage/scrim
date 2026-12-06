/**
 * A server asked for its match, as the page's session does it
 * (client/session/session.ts; docs/plan M8a, M9): one attempt at a time —
 * the server being asked, the one whose match runs, or the one that failed —
 * and what the join screen says of it (`JoinPort.show`).
 *
 * - **A server elsewhere** is asked through the port (`JoinPort.join`:
 *   client/join/join.ts): the join screen says so — unless the page is still
 *   under its own loading screen, which says it there — and the session's
 *   machine is told what came of it: `joined`, with what the game is built
 *   with, or `lost`.
 * - **A game this page hosts** (client/join/host.ts) is first hosted — the
 *   desktop app starts its server — then joined on this machine's own
 *   address as its host, with the word the app made for that run; it is
 *   stopped when the attempt is let go (`drop`), and when it could not be
 *   joined or was lost (`stopHosted`).
 * - **An attempt overtaken** — given up, or another asked meanwhile — hears
 *   nothing more: an answer that comes for it changes nothing.
 * - **The ready step** (`seat`): the match shows, and its server — which
 *   waited for this client — is told it is ready: at once, or once the player
 *   has said for which side, where the match has sides and nobody said (the
 *   team pick: client/session/pick.ts, shown on the join screen). A match
 *   stepped in this page has nobody to wait for it, and is entered at once.
 *
 * - **A change of map** (the server's `changelevel`: its link closes saying
 *   so) is joined again at once (`rejoin`): the same server, as the same
 *   player — the side it had kept by the server —, and a game this page
 *   hosts goes on being hosted: its server is not stopped on the way.
 *
 * It keeps why the last attempt failed (`failure`), for the failure screen
 * and for whoever reads the session.
 */
import { serverUrl, shownAddress } from "../../net/address";
import { hostFailure, NO_HOST, ownAddress, type Hosted, type HostRequest } from "../join/host";
import type { JoinFailure, JoinRequest, JoinedMatch, Joining } from "../join/join";
import { getReconnectToken } from "../join/reconnect-tokens";
import type { SessionEvent } from "./machine";
import { SidePick, type PickedGame, type PickView } from "./pick";
import type { JoinPort, JoinView } from "./ports";
import { joinedSpec, specOf, type MatchPlan, type MatchSpec } from "./spec";

/** A server asked for its match: whom, the attempt itself, and the match once it has answered. */
export interface Attempt {
  readonly spec: MatchSpec;
  /** Whom to join (a game this page hosts: itself, once it is up — with the word that makes it the host). */
  request: JoinRequest;
  handle: Joining | null;
  match: JoinedMatch | null;
  /** The game is this page's own to host (client/join/host.ts), and — once it is up — what it is given by. */
  readonly hosting: HostRequest | null;
  hosted: Hosted | null;
}

/** What a page that joins no server says when asked to. */
const NO_JOIN: JoinFailure = { kind: "unreachable", title: "Not here", message: "This page cannot join a server." };

/** A server's address as it is shown: as a socket takes it without its scheme, or as it was typed when it is none. */
export const addressOf = (request: JoinRequest): string => shownAddress(serverUrl(request.address) ?? request.address.trim());

/** What the joiner asks of the session. */
export interface JoinerHost {
  /** Has no world been shown yet? (The page's own loading screen is still up, and says what the join screen would.) */
  first(): boolean;
  /** The machine is told what came of asking: the server's match is there to be opened, or it is not. */
  send(event: Extract<SessionEvent<MatchSpec>, { readonly type: "joined" | "lost" }>): void;
  /** Give up: the way back to the menu. */
  leave(): void;
}

export class Joiner {
  /** The server being joined, or the one whose match runs (null: none). */
  private attempt: Attempt | null = null;
  /** Why the last join failed, or the server's match was lost. */
  failure: JoinFailure | null = null;
  /** The ready step of the match that shows (null before a match has shown). */
  private pick: SidePick | null = null;
  /** The team pick, while the player is asked which side to play for (null: nobody is asked). */
  picking: PickView | null = null;
  /** A game this page hosts, carried to the next attempt (`rejoin`: a change of map): its server is not stopped on the way. */
  private carry: Pick<Attempt, "hosting" | "hosted"> | null = null;

  constructor(
    /** How a server is joined, and how that is said (absent: this page joins none, and says so when asked). */
    private readonly port: JoinPort | undefined,
    private readonly host: JoinerHost,
  ) {}

  /** The page is on a server: one is being asked, its match runs, or it failed. */
  get asked(): boolean {
    return this.attempt !== null;
  }

  /** The address of that server, as it is shown (null: the page is on none). */
  get address(): string | null {
    return this.attempt ? addressOf(this.attempt.request) : null;
  }

  /** The game this page hosts, once its server has answered: its port and the addresses to give (null: it hosts none). */
  get hosted(): Hosted | null {
    return this.attempt?.match ? this.attempt.hosted : null;
  }

  /** The attempt whose server has answered — its match is being made, or runs (null: none has). */
  get matched(): Attempt | null {
    return this.attempt?.match ? this.attempt : null;
  }

  /** Is `options` the match of the server that answered (opened by the way its join handed over)? */
  opens(options: MatchPlan): boolean {
    const joined = this.attempt?.match;
    return joined !== null && joined !== undefined && options.open === joined.open;
  }

  /** What the join screen says (null: it goes). */
  show(view: JoinView | null): void {
    this.port?.show(view);
  }

  /** Ask the server of `spec` for its match: the join screen says so, and `joined` or `lost` follows. */
  connect(spec: MatchSpec): void {
    this.drop();
    // (A game hosted here, carried through a change of map: it is up, and joined again as it was.)
    const carried = this.carry;
    this.carry = null;
    const hosting = carried?.hosting ?? spec.plan.hosting ?? null;
    // (A game to host is joined on this machine's own address, once it is up.)
    const request: JoinRequest = spec.plan.join ?? { address: ownAddress(hosting?.setup.port ?? 0), own: true };
    const attempt: Attempt = { spec, request, handle: null, match: null, hosting, hosted: carried?.hosted ?? null };
    this.attempt = attempt;
    this.failure = null;
    const port = this.port;
    if (!port) {
      this.failure = NO_JOIN;
      return void this.host.send({ type: "lost" });
    }
    if (hosting && !carried) return this.hostGame(attempt, hosting, port);
    // (A page still under its own loading screen says it there: `connecting`.)
    if (!this.host.first()) port.show({ kind: "connecting", address: addressOf(request), cancel: () => this.host.leave() });
    this.ask(attempt, port);
  }

  /**
   * Have the game of `attempt` hosted, then join it as its host: the join screen says it is being started, and
   * `joined` or `lost` follows — the app's own words when it did not come up.
   */
  private hostGame(attempt: Attempt, hosting: HostRequest, port: JoinPort): void {
    const host = port.host;
    if (!host) {
      this.failure = NO_HOST;
      return void this.host.send({ type: "lost" });
    }
    if (!this.host.first()) port.show({ kind: "starting", cancel: () => this.host.leave() });
    void host.start(hosting.setup).then((answer) => {
      // (Given up meanwhile: a game that came up all the same has nobody to host it.)
      if (this.attempt !== attempt) return;
      if (!answer.ok) {
        this.failure = hostFailure(answer);
        return void this.host.send({ type: "lost" });
      }
      attempt.hosted = {
        port: answer.port,
        addresses: answer.addresses,
        ...(answer.externalAddress !== undefined ? { externalAddress: answer.externalAddress } : {}),
        ...(answer.upnp !== undefined ? { upnp: answer.upnp } : {}),
      };
      // Its host: the word the app made for this run is the page's to say, and nobody's to see.
      attempt.request = { address: ownAddress(answer.port), ...(hosting.name ? { name: hosting.name } : {}), token: answer.token, own: true };
      this.ask(attempt, port);
    });
  }

  /** Ask the server of `attempt` for its match. */
  private ask(attempt: Attempt, port: JoinPort): void {
    const { spec, request } = attempt;
    attempt.handle = port.join(request, {
      progress: (message) => {
        if (this.attempt === attempt && !attempt.match && !this.host.first()) port.show({ kind: "connecting", address: addressOf(request), message, cancel: () => this.host.leave() });
      },
      joined: (match) => {
        if (this.attempt !== attempt || attempt.match) return;
        attempt.match = match;
        this.host.send({ type: "joined", spec: joinedSpec(spec.plan, match) });
      },
      failed: (why) => {
        if (this.attempt !== attempt) return;
        this.failure = why;
        this.host.send({ type: "lost" });
      },
    });
  }

  /**
   * The server is changing its map (see the header): the plan that joins it again — the same server, as the same
   * player, the side left to the server (it kept the one the player had) —, a game hosted here carried over to it.
   * Null: no server was joined.
   */
  rejoin(): MatchSpec | null {
    const attempt = this.attempt;
    if (!attempt?.match) return null;
    this.carry = attempt.hosting ? { hosting: attempt.hosting, hosted: attempt.hosted } : null;
    const { hosting: _hosting, ...plan } = attempt.spec.plan;
    return specOf({ ...plan, join: { ...attempt.request, side: "auto" } });
  }

  /** A game this page hosted and could not join, or lost: its server has nobody to run it (nothing when it hosts none). */
  stopHosted(): void {
    if (this.attempt?.hosting) this.port?.host?.stop();
  }

  /**
   * The join screen says why the server's match is not there, with the ways on: `retry` — the plan that was asked for,
   * again — and `leave`, the way to the menu (null: the page has none).
   */
  showFailure(retry: (plan: MatchPlan) => void, leave: (() => void) | null): void {
    const attempt = this.attempt;
    const request = attempt?.request ?? { address: "" };
    const plan = attempt?.spec.plan ?? { join: request };
    const heldToken = request.address && !attempt?.hosting ? getReconnectToken(request.address) : null;
    const retryPlan: MatchPlan = heldToken && plan.join ? { ...plan, join: { ...plan.join, resume: heldToken.token } } : plan;
    this.port?.show({
      kind: "failed",
      address: addressOf(request),
      failure: this.failure ?? NO_JOIN,
      retry: () => retry(retryPlan),
      leave,
      ...(attempt?.hosting ? { hosting: true } : {}),
      ...(heldToken ? { canReconnect: true } : {}),
    });
  }

  /**
   * The ready step of `game`, which shows: its server is told at once, or the player is asked first (the team pick).
   * `leave`: the way out of the pick (null: the page has no menu); `held`: the pick is up, or gone — while it is up
   * nobody is at the game's controls.
   */
  seat(game: PickedGame, leave: (() => void) | null, held: (on: boolean) => void): void {
    const attempt = this.matched;
    const show = (view: PickView | null): void => {
      this.picking = view;
      this.show(view);
    };
    this.pick = new SidePick(game, attempt ? addressOf(attempt.request) : "", leave, { show, held }, attempt?.hosting !== null && attempt?.hosting !== undefined);
    this.pick.start(attempt?.request.side);
  }

  /** Once a frame of a match that shows: the player seated, or the server's word on the side it asked for. */
  follow(): void {
    this.pick?.follow();
  }

  /** The match is over for this client before its player was seated (it left, its link was lost, another world takes its place): the pick goes. */
  unseat(): void {
    this.pick?.end();
    this.pick = null;
  }

  /** Let go of the server that was asked: an attempt under way is given up (a match that was joined ends with its game). */
  drop(): void {
    const attempt = this.attempt;
    this.attempt = null;
    if (attempt && !attempt.match) attempt.handle?.cancel();
    // A game this page hosted goes with it: its server is stopped, and its guests are told the host ended it — but
    // through a change of map, where it is joined again (`rejoin`).
    if (attempt?.hosting && this.carry === null) this.port?.host?.stop();
  }
}
