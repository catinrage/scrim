import { control } from "../src/sim/hooks/control";
/**
 * A dedicated server's match (docs/plan principle 1, D1, D21; M8a, M9): what a
 * headless process hosts (server/main.ts gives it sockets and a clock; a test
 * gives it loopback links and steps it). One `MatchServer`
 * (src/server/match-server.ts) on the match its configuration names, with:
 *
 * - **the interest filter on for every client** (principle 6: a client is
 *   sent what its player may know — src/sim/interest), its operator too;
 * - **the door** (src/server/door.ts): a link that opens says hello — its
 *   protocol, its content, a name, the password when there is one — and is
 *   let in to wait, or told why not (an address its operator banned too);
 * - **the seats** (src/server/seating.ts): the match is its recipe's bots; a
 *   client that is ready takes a bot's place — on the side its player asked
 *   for (the team pick), else on the smaller one — and one that leaves gives
 *   it back, or leaves its body to that bot, as its mode says;
 * - **a seat that outlives its link** (`sv.reconnect_time`:
 *   src/server/holding.ts): a player whose link drops keeps its seat that
 *   long, its body its mode's meanwhile (a bot plays it, or it stands), and
 *   has it again — its body, its money, its kit — when its client comes back
 *   with the word its hello gave it, from whatever address; past that it has
 *   left. The word is never written to the log;
 * - **late joiners by the mode's rule** (`GameModeDef.late`): in a mode whose
 *   late joiners watch (Strike, Heist), one who is ready while the match is
 *   under way watches with the side it will play for until the mode lets it
 *   in (Strike's next freeze) — it never takes a living bot's place
 *   mid-round; elsewhere it plays at once;
 * - **watchers** (`ReadyMessage.watch`): a client that is ready to watch has
 *   no soldier and takes nobody's place; with no side it is a spectator, who
 *   knows everything, in every mode — where the match allows spectators
 *   (`mp.allow_spectators`) —; with a side, where its mode's watchers know a
 *   side's alone (`GameModeDef.watchers`), what that side knows;
 * - **the team menu** (`TeamMessage`: CS's jointeam and spectate —
 *   src/server/team-change.ts): a client that has its seat may watch, or play
 *   for another side, as the ready step would put it there — its old place
 *   left as a leaver leaves one, its soldier fallen first on another side;
 * - **an empty server waits** (`sv.pause_empty`): while nobody is there — no
 *   player whose link is up, no watcher —, no tick is made — the match stands where it was and goes on with the first
 *   player who is in it — unless it is told to run on. It is the match's
 *   own clock that stands (its pace is 0, said to every client as any pause
 *   is): a client let in to wait keeps time with a server that stood still;
 * - **the next match**: a mode that plays match after match begins the next
 *   by itself (sim/teams/match.ts); one that ends and stands (a heist) is
 *   started over after `sv.restart_after` seconds;
 * - **the operator**: nobody, unless the configuration names an admin token
 *   and a client's hello carries it;
 * - **a hosted game** (`config.hosted`: the desktop app's, for its player)
 *   ends with its host: whoever hosts this is told when the client that runs
 *   the match has left (`DedicatedOptions.hostLeft`).
 *
 * **Its console** (server/admin/: CS2's commands and variables): it is the
 * host the console runs on (`AdminHost`) — its settings live (`sv.*`), its
 * bans, its seats, a match restarted after a few seconds, paused (Strike's at
 * its next freeze), or replaced by another on another map (`changelevel`:
 * every client is told to join again, and is put back on the side it had).
 * A line comes from its terminal (`run`, at once), or from a client
 * (`ServerOptions.console`: its operator's, a guest's, `rcon` with the admin
 * token — judged here, a few wrong tries a minute an address), run between
 * two ticks and answered to that client alone.
 *
 * **Its replays** (docs/plan D23): every match is recorded from its first
 * tick, a tape a match — the next match, a restart, an hour of one that never
 * ends each begins another —, and written to its folder of replays as it ends
 * (server/taping.ts, server/replays.ts: the newest `sv.replays_keep` stay); a
 * player fetches the one it played (`replay.get`: server/admin/runs-replays.ts).
 *
 * It logs who came, who was refused, who is in and who left, when a match
 * ends and begins, and what its console changed. No DOM, no client code, no
 * clock and no socket of its own.
 */
import { BUILD, buildLabel } from "../src/core/build-info";
import { dictionary } from "../src/net/wire/dictionary";
import { mapById, mapSuits, MAPS } from "../src/maps";
import type { Closing, LinkEnd } from "../src/net/link";
import { PROTOCOL, type ClientMessage, type RefusedMessage, type ServerInfo, type ServerMessage, type VoteCastMessage } from "../src/net/protocol";
import { CLOSE } from "../src/net/ws-link";
import { knock, NOT_KEPT, type DoorEnd } from "../src/server/door";
import { PER_ADDRESS } from "../src/server/holding";
import { MAP_VOTE_SECONDS, MapVoteSession, pickVoteCandidates } from "../src/server/map-vote";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { Seating } from "../src/server/seating";
import type { Seated } from "../src/server/server-options";
import { contentHash } from "../src/sim/content";
import { interestFilter } from "../src/sim/interest";
import { applyPackageDataToSim } from "../src/packages/data";
import type { MapDef } from "../src/sim/map-types";
import type { RuleValue } from "../src/sim/match-rules";
import type { Sim } from "../src/sim/sim";
import { strikeOf } from "../src/sim/strike/state";
import { matchOf } from "../src/sim/teams/match";
import { comesLate, homeOf, isFrozen, modeById, modes } from "../src/sim/teams/modes";
import { changeTeam, watchPlace } from "../src/server/team-change";
import { teamDef } from "../src/sim/teams/teams";
import { Bans, printed, RconGuard, runLine, TERMINAL, type AdminHost, type Caller, type PauseWhen, type Printer, type ServerSettings } from "./admin";
import type { BansStore } from "./bans-file";
import { RemoteConsole } from "./admin/remote";
import type { ServerConfig } from "./config";
import { oneLine } from "./log-line";
import { MapDownload } from "./map-download";
import type { PackDownload } from "./pack-download";
import type { LoadedServerPackage } from "./packages";
import { HOST_BACK_S, MatchClock } from "./match-clock";
import { recipeOf, seatsFor } from "./match-make";
import { ServerReplays, type ReplayDisk } from "./replays";
import { Sitting } from "./taping";
import type { ScriptHost, ScriptSource } from "../src/script/host/host";

export interface DedicatedOptions {
  /** A line of the server's log. */
  log(line: string): void;
  /** The match's seed when the configuration names none (the host's clock gives one). */
  readonly seed?: number;
  /** The host's timer (a hello is waited for with it: src/server/door.ts): returns the way to call a wait off. Absent: no wait is timed. */
  readonly later?: (fn: () => void, ms: number) => () => void;
  /**
   * The host's clock, ms (`MatchServer`'s `now`): a command that arrives between two wakes of the loop is then known
   * to have arrived when it did, and its client stamps its commands no further ahead than its link needs (absent:
   * the server says the latest it may have come, and a client keeps up to a tick more lead).
   */
  readonly now?: () => number;
  /**
   * The host's dice (`MatchServer`'s `random`): a number nobody outside can foresee, 0 .. 2³² − 1 — a server process
   * hands in the system's. Absent: numbers a client could work out (a test).
   */
  readonly random?: () => number;
  /** A hosted game's host has left (`config.hosted`: the client that ran the match): the game is over — whoever hosts this ends it. Never called while it closes. */
  readonly hostLeft?: () => void;
  // appended (M9: the server's console)
  /** Its console's `quit`: whoever hosts this stops it, as Ctrl-C does (called between two ticks). Absent: it cannot be stopped so. */
  readonly quit?: () => void;
  /** The text of the file of commands `name` beside the server (`exec`), or null: none. Absent: no file is read. */
  readonly readFile?: (name: string) => string | null;
  // appended (docs/plan D23: its replays)
  /** The folder of replays `dir` names (server/replay-disk.ts on the disk; a test's in memory). Absent: none — its matches are recorded, and fetched while they run, but no file is written. */
  readonly replayDisk?: (dir: string) => ReplayDisk;
  /** The host's clock as a date (a replay's). Absent: the system's. */
  readonly date?: () => Date;
  // appended (M10 SC3: its scripts — server/scripts.ts)
  /** Its scripts' host: attached to each match as it is made (absent: it runs none). */
  readonly scripts?: ScriptHost;
  /** The script file `name` (a bare name: from addons/ first), read and compiled (`script.load`). Absent: none is loaded so. */
  readonly readScript?: (name: string) => ScriptSource;
  // appended (Dota-style self-contained Custom Game addon package — server/packages.ts)
  /** Loaded addon package providing custom map, static data tuning, and client `.scrimpack` download. */
  readonly addonPackage?: LoadedServerPackage;
  // appended (Zero-VPS Networking: end-of-match map & mode vote — server/map-vote.ts)
  /** Default value for `sv.map_vote` when config does not specify one (true in server/main.ts; false in unit tests). */
  readonly defaultMapVote?: boolean;
  /** Override vote duration in seconds (default MAP_VOTE_SECONDS = 15). */
  readonly mapVoteSeconds?: number;
  // appended (persistent ban list — server/bans-file.ts)
  /** Optional persistence backing for `bans` (`bans.json` in `server/main.ts`; in-memory only in unit tests). */
  readonly bansStore?: BansStore;
}

/** What a server says of itself to whoever asks (the status page; a server browser, later). */
export interface ServerStatus {
  readonly name: string;
  readonly mode: string;
  readonly map: string;
  readonly protocol: number;
  /** The content its build holds, as the game's version line prints it. */
  readonly content: string;
  /** Players in the match, clients connected (some may still be loading), and the most there may be. */
  readonly players: number;
  readonly clients: number;
  readonly maxPlayers: number;
  // appended (M8b: seats held, watchers)
  /** The seats held for players whose links dropped (they are among `players`), and the clients that watch. */
  readonly held: number;
  readonly watchers: number;
  readonly bots: number;
  readonly tick: number;
  /** Seconds of the match played. */
  readonly time: number;
  /** Nobody plays, and the match waits for its first player (`sv.pause_empty`). */
  readonly paused: boolean;
}

const hex = (n: number): string => (n >>> 0).toString(16).toUpperCase().padStart(8, "0");
/** The system's dice: 32 bits nobody outside can foresee (what a held seat's word is made of, where the host hands in none). */
const systemDice = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

/**
 * How long a guest that was let in may take to say it is ready — to load the match and to pick its side (ms). One
 * that never does would hold one of the server's places for as long as its link stays open: it is closed, and may
 * join again. Generous: a slow machine builds its programs for a minute or two, and a player reads the pick.
 */
export const READY_WAIT_MS = 5 * 60_000;

/** A client's link: where it came from, why it closed once it has (for the log), and the way to call off the wait for its word that it is ready. */
interface Link {
  readonly from: string;
  readonly address: string;
  why: Closing | null;
  awaited: (() => void) | null;
}

export class Dedicated implements AdminHost {
  private current: MatchServer;
  private seating: Seating;
  private readonly content = contentHash();
  private mapHash = 0;
  private mapFile!: MapDownload;
  private readonly packFile: PackDownload | null;
  private readonly packageMap: MapDef | null;
  private readonly packageData: LoadedServerPackage["data"];
  /** Each client's link, by its seat. */
  private readonly links = new Map<SeatView, Link>();
  readonly settings: ServerSettings;
  readonly bans: Bans;
  /** The ports it listens on (server/main.ts says, once it does). */
  listening: { readonly port: number; readonly udp: number | null } | null = null;
  /** The clients' console lines (server/admin/remote.ts), run between two ticks. */
  private readonly remote: RemoteConsole;
  /** Guesses at its secret words — the admin token, the password — by address: rcon's and the door's (server/admin/rcon.ts). */
  private readonly guard: RconGuard;
  /** What the console does to the match's time: a restart asked for, a pause, the sides kept through a change of map (server/match-clock.ts). */
  private readonly clock: MatchClock;
  /** The match's mode and map now, its seats a side, and its rules as the console has set them (by id). */
  mode: string;
  map: string;
  private seatCounts: number[];
  private readonly rules: Record<string, RuleValue>;
  /** Real seconds the match has stood over, in a mode that does not begin again by itself. */
  private stood = 0;
  /** The match's clock was held at the last look: nobody plays (`paused`), or it is paused by the console. */
  private held = false;
  /** Real time, ms (the host's clock, else what `advance` was told). */
  private elapsed = 0;
  private levels = 0;
  private closing = false;
  /** The replays it keeps (its folder), and the tape of the match that runs (server/replays.ts, server/taping.ts). */
  readonly replays: ServerReplays;
  private taping!: Sitting;
  /** Active end-of-match map & mode vote (server/map-vote.ts), when one is open. */
  private mapVote: MapVoteSession | null = null;
  /** True when the current match just emitted `mode: end` and a map vote should open after the tick's state is sent. */
  private votePending = false;
  /** Monotonic vote id across this server's life. */
  private nextVoteId = 1;

  constructor(
    readonly config: ServerConfig,
    private readonly o: DedicatedOptions,
  ) {
    const reconnectTime = config.matchRules.seatHoldS !== undefined ? Number(config.matchRules.seatHoldS) : config.reconnectTime;
    const mapVote = config.mapVote ?? (o.defaultMapVote === true);
    this.settings = { name: config.name, password: config.password, maxPlayers: config.maxPlayers, cheats: config.cheats, idle: config.idle, restartAfter: config.restartAfter, reconnectTime, replaysKeep: config.replaysKeep, replaysPublic: config.replaysPublic, mapVote, pure: config.pure, pureHash: config.pureHash };
    this.bans = new Bans({
      ...(o.bansStore ? { initial: o.bansStore.load(), onChange: (all) => o.bansStore!.save(all), now: () => new Date().toISOString() } : {}),
    });
    this.replays = new ServerReplays(config.replays !== "" && o.replayDisk ? o.replayDisk(config.replays) : null, { keep: () => this.settings.replaysKeep, log: (line) => this.o.log(line) });
    this.guard = new RconGuard(o.now ?? (() => this.elapsed));
    this.remote = new RemoteConsole(this.guard);
    this.clock = new MatchClock({
      restart: () => {
        this.o.log("the match restarts (mp.restartgame)");
        this.current.restart();
      },
      hostGone: () => {
        this.o.log(`the host did not join again in ${HOST_BACK_S} s`);
        this.o.hostLeft?.();
      },
      say: (text) => this.say(text),
    });
    this.mode = config.mode;
    this.map = config.map;
    this.packFile = o.addonPackage?.download ?? null;
    this.packageMap = o.addonPackage?.customMap ?? null;
    this.packageData = o.addonPackage?.data;
    this.seatCounts = [...config.bots];
    this.rules = { ...config.matchRules };
    this.seating = new Seating();
    this.current = this.makeMatch(config.seed ?? o.seed);
    const mapName = this.packageMap && this.packageMap.id === config.map ? this.packageMap.name : mapById(config.map).name;
    const packNote = this.packFile ? `; pack ${this.packFile.info.id} v${this.packFile.info.version} (${this.packFile.size} B)` : "";
    this.o.log(`${JSON.stringify(config.name)}: ${modeById(config.mode).name} on ${mapName}, ${config.bots.join("v")} seats, ${config.maxPlayers} players at most${config.idle === "pause" ? ", waiting while nobody plays" : ""}; protocol ${PROTOCOL}, dictionary ${(dictionary().hash >>> 0).toString(16).padStart(8, "0")}, content ${hex(this.content)}${packNote}`);
    const rules = Object.entries(config.matchRules);
    if (rules.length > 0) this.o.log(`rules: ${rules.map(([id, v]) => `${id} ${typeof v === "boolean" ? (v ? "on" : "off") : v}`).join(", ")}`);
    // (Nobody plays yet: a server that waits starts with its clock standing.)
    this.settle();
  }

  /** The match that runs (a `changelevel` puts another in its place). */
  get match(): MatchServer {
    return this.current;
  }

  /** The tape of the match that runs: its sitting's (server/taping.ts). */
  get sitting(): Sitting {
    return this.taping;
  }

  /** Who client `seat` is, as the replays know their players: its address and its name. */
  playerKey(seat: SeatView): string {
    return `${this.addressOf(seat)}\n${seat.name ?? ""}`;
  }

  /** The seats a side now (`bot.quota`, `bot.add`, `bot.kick`). */
  get seats(): readonly number[] {
    return this.seatCounts;
  }

  /** A match of the mode, map, seats and rules as they stand, with its own seating; it is the match from now on. */
  private makeMatch(seed: number | undefined): MatchServer {
    const customMap = this.packageMap && this.packageMap.id === this.map ? this.packageMap : undefined;
    const recipe = recipeOf(this.config, { mode: this.mode, map: this.map, seats: this.seatCounts, rules: this.rules, difficulty: this.current?.sim.rules.botDifficulty ?? this.config.difficulty, seed, ...(customMap ? { customMap } : {}) });
    this.mapFile = new MapDownload("def" in recipe.map ? recipe.map.def : recipe.map);
    this.mapHash = this.mapFile.hash;
    // (The seats and the most players as they stand, whenever the seating asks.)
    const d = this;
    const seating = new Seating({
      get seats() {
        return d.seatCounts;
      },
      get maxPlayers() {
        return d.settings.maxPlayers;
      },
    });
    const filter = interestFilter<SeatView>();
    // (Each match's tape, as the next begins: the sitting's to write — server/taping.ts.)
    let sitting: Sitting | null = null;
    const match: MatchServer = new MatchServer(recipe, {
      filter,
      // Nobody is sent the server's own; what a client only watches travels at its precision unless told otherwise.
      known: true,
      precise: !this.config.exact,
      bases: this.config.bases,
      seated: (seat, sim, side, watch) => (watch ? this.watch(seat, sim, side) : this.seat(seating, seat, sim, side)),
      switched: (seat, sim, side, watch) => this.change(seating, seat, sim, side, watch),
      sides: (sim) => seating.sides(sim),
      left: (seat) => {
        filter.left(seat);
        this.leave(match, seating, seat);
      },
      info: () => this.info(),
      console: (seat, request) => this.remote.push(match, seat, request),
      // (Chat, as CS's log has it: who, to whom, what — on one line whatever it held.)
      chatted: (seat, line) => this.o.log(`chat${line.team ? " (team)" : ""}: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}): ${oneLine(line.text, 200)}`),
      voted: (seat, vote) => this.handleVoteCast(seat, vote),
      cheats: () => this.settings.cheats,
      // Recorded from its first tick (docs/plan D23): the recipe, its map by id (server/taping.ts makes the file).
      record: { ...recipe, map: this.map },
      tapeEnds: (tape, why) => sitting?.ended(tape, why),
      ...(this.o.now ? { now: this.o.now } : {}),
      ...(this.o.random ? { random: this.o.random } : {}),
      // A seat outlives its link (`sv.reconnect_time`, read as it stands): every client may be held at once (a blip of
      // the server's own line), a few of one address; a hosted game's host is not — it goes with its game. (Its words
      // are the host's dice, else the system's: never the match's own — a test's match stays a test's.)
      hold: { get seconds() { return d.settings.reconnectTime; }, perAddress: PER_ADDRESS, operators: !this.config.hosted, dice: this.o.random ?? systemDice },
      dropped: (seat) => this.dropped(seat),
      resumed: (seat, was) => {
        this.links.delete(was);
        if (this.mapVote?.active) {
          const voters = this.eligibleVoterIds().size;
          match.sendVoteTo(seat, this.mapVote.startMessage(), this.mapVote.stateMessageFor(seat.id, voters));
        }
      },
    });
    sitting = new Sitting(match, {
      replays: this.replays,
      build: buildLabel(BUILD),
      now: this.o.date ?? (() => new Date()),
      log: (line) => this.o.log(line),
      seated: () => match.joined.filter((s) => !s.waiting && s.soldier >= 0).map((s) => this.playerKey(s)),
    });
    this.taping = sitting;
    // Apply static package tuning (data/attributes.json) deterministically before scripts and first tick.
    if (this.packageData) applyPackageDataToSim(match.sim, this.packageData);
    // Its scripts, attached as it is made — before its first tick, where they are ready (server/main.ts sees to it).
    void this.o.scripts?.attachTo(match);
    match.sim.events.on("mode", (e) => {
      this.o.log(e.what === "end" ? `match ${e.match} is over${this.winner(e.winner)}` : `match ${e.match} begins`);
      if (e.what === "end" && this.settings.mapVote && !this.mapVote && !this.closing) {
        this.votePending = true;
      }
    });
    this.seating = seating;
    return match;
  }

  // ------------------------------------------------------------------ clients

  /** A link has opened (`from`: its client's address, for the log; `address`: the address alone, what a ban names): the door, then — let in — a seat that waits. */
  open(end: DoorEnd, from = "?", address = from): void {
    knock(
      end,
      {
        content: this.content,
        adminToken: this.config.adminToken,
        room: () => this.current.clients < this.settings.maxPlayers,
        closing: () => this.closing || this.current.ended,
        password: () => this.settings.password,
        banned: () => this.bans.has(address),
        pure: () => this.settings.pure,
        pureHash: () => this.settings.pureHash,
        guesses: { locked: () => this.guard.locked(address), wrong: () => void this.guard.wrong(address) },
        ...(this.o.later ? { later: this.o.later } : {}),
      },
      (who) => {
        // (Heard before the match hears it: the log says why a client left as it says that it did.)
        const link: Link = { from, address, why: null, awaited: null };
        end.onClose((why) => void (link.why = why));
        if (who.resume !== undefined) return this.back(who.resume, end, link);
        const seat = this.current.connect(end as LinkEnd<ServerMessage, ClientMessage>, { soldier: -1, operator: who.operator, waiting: true, name: who.name, from: address });
        if (seat.id < 0) return;
        this.links.set(seat, link);
        if (who.operator) this.clock.hostCame();
        this.o.log(`join: ${JSON.stringify(who.name)} from ${oneLine(from)} (client ${seat.id})${who.operator ? ", the match's operator" : ""}; loading`);
        // (The operator is never put out of its own match: a hosted game goes with its host.)
        if (!who.operator) link.awaited = this.expectReady(seat, end);
      },
      (why) => this.o.log(`refused: ${oneLine(from)}: ${why.reason}`),
    );
  }

  /** A client comes back with the word of a seat: it has that seat again (src/server/match-server.ts `resume`), or is told it was not kept. The word is never logged. */
  private back(word: string, end: DoorEnd, link: Link): RefusedMessage | void {
    const seat = this.current.resume(word, end as LinkEnd<ServerMessage, ClientMessage>, link.address);
    if (!seat) {
      this.o.log(`back: a client from ${oneLine(link.from)} asked for a seat that was not kept`);
      return { t: "refused", reason: "resume", message: NOT_KEPT };
    }
    this.links.set(seat, link);
    this.o.log(`back: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) from ${oneLine(link.from)} has its seat again${seat.watcher ? " (it watches)" : ""}; ${this.present} here`);
    // (The first one back: the match goes on.)
    this.settle();
  }

  /** A client's link dropped, and its seat is held for it: its body is its mode's until it is back, or its time is up. */
  private dropped(seat: SeatView): void {
    const why = this.links.get(seat)?.why;
    const said = why ? ` (${why.code}${why.reason ? `: ${oneLine(why.reason)}` : ""})` : "";
    const body = seat.soldier >= 0 ? `; ${this.awayRule()}` : "";
    this.o.log(`away: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) lost its link${said}; its seat is held for ${this.settings.reconnectTime} s${body}; ${this.present} here`);
    this.voterLeft(seat.id);
    // (The last one there: the match waits.)
    this.settle();
  }

  /** What becomes of a body while its player is away, as the log says it. */
  private awayRule(): string {
    const rule = modeById(this.mode).away ?? "stands";
    return rule === "bot" ? "a bot plays its body meanwhile" : rule === "out" ? "its body is taken out meanwhile" : "its body stands where it was";
  }

  /**
   * A client is ready to watch, or asks to by its team menu: it has no soldier, and takes nobody's place — a spectator
   * with no side, or, where the mode's watchers know only what a side knows, with the side it names
   * (src/server/team-change.ts `watchPlace`). Refused in words its player can read where the match allows no spectators.
   */
  private watch(seat: SeatView, sim: Sim, side: unknown): Seated {
    const place = watchPlace(sim, side);
    const said = `${seat.waiting === true ? "ready" : "team"}: ${JSON.stringify(seat.name ?? "")} (client ${seat.id})`;
    if (typeof place === "number") return place;
    if ("refused" in place) {
      this.o.log(`${said} may not watch: ${place.refused}`);
      return place;
    }
    const team = place.watches;
    this.o.log(`${said} watches${team >= 0 ? ` with ${teamDef(sim.state, team).name}` : ""}; ${this.watching + (seat.watcher === true ? 0 : 1)} watching`);
    // (Its match goes on, if it waited for somebody to be there, as the next wake of the host looks: `advance`.)
    this.links.get(seat)?.awaited?.();
    return place;
  }

  /** A client that has its seat asks by its team menu to watch, or to play for `side` (src/server/team-change.ts): put there as the ready step would, or told why not. */
  private change(seating: Seating, seat: SeatView, sim: Sim, side: unknown, watch: boolean): Seated {
    const host = {
      seating,
      seated: (s: SeatView, m: Sim, asked: unknown, w: boolean): Seated => (w ? this.watch(s, m, asked) : this.seat(seating, s, m, asked)),
      gaveUp: (s: SeatView, back: string | null, fell: boolean): void => this.gaveUp(sim, seating, s, back, fell),
    };
    const got = changeTeam(host, seat, sim, side, watch);
    if (typeof got !== "number" && "refused" in got) this.o.log(`team: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) stays where it is: ${got.refused}`);
    return got;
  }

  /** A player gave its place up by its team menu: its body is the bot's, or it went and the bot is back — the log says which. */
  private gaveUp(sim: Sim, seating: Seating, seat: SeatView, back: string | null, fell: boolean): void {
    const stays = back !== null && seat.soldier >= 0 && sim.soldier(seat.soldier) !== undefined;
    this.o.log(`team: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) leaves its place${fell ? ", its soldier fallen" : ""}${back ? (stays ? `; ${back} has its body` : `; ${back} is back`) : ""}; ${seating.count} playing`);
  }

  /**
   * A guest that waits has `READY_WAIT_MS` to say it is ready: past that its link is closed, and its place is free
   * again. Timed by the host's timer (with none, nothing is); returns the way to call the wait off — its player is
   * seated, its link has closed.
   */
  private expectReady(seat: SeatView, end: DoorEnd): (() => void) | null {
    const cancel = this.o.later?.(() => {
      if (!end.open || seat.waiting !== true) return;
      this.o.log(`slow: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) did not say it was ready in ${READY_WAIT_MS / 1000} s: its place is free again`);
      end.close({ code: CLOSE.Silent, reason: "Not ready in time" });
    }, READY_WAIT_MS);
    if (!cancel) return null;
    end.onClose(cancel);
    return cancel;
  }

  /**
   * A client is ready: its player takes a bot's place on the side it asked for — or, back after a change of map, the
   * one it had — or on the smaller one. In a mode whose late joiners watch, one who comes while the match is under way
   * watches with that side until the mode lets it in (`GameModeDef.late`, `joinable`): it is asked for again, and
   * plays from then.
   */
  private seat(seating: Seating, seat: SeatView, sim: Sim, asked: unknown): Seated {
    const key = `${this.addressOf(seat)}\n${seat.name ?? ""}`;
    const had = this.clock.sideOf(key);
    const side = asked === undefined && had !== undefined && had < sim.state.teams.length ? had : asked;
    if (comesLate(sim) && sim.state.rules.joinInProgress !== false) return this.later(seating, seat, sim, side);
    const seated = seating.join(sim, seat.id, seat.name ?? "", side, sim.state.rules.joinInProgress === false);
    if (!seated) {
      // (It waits on, told why: a client that is ready is seated or refused, never left without a body in silence.)
      this.o.log(`ready: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) could not be put in the match`);
      return { refused: "The match has no room for another player." };
    }
    if (seated.refused !== undefined) {
      this.o.log(`ready: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) was not given the side it asked for (${seated.refused})`);
      return { refused: seated.message };
    }
    this.clock.takeSide(key);
    // (Who played in the sitting: a guest may fetch its replay.)
    this.taping.seat(this.playerKey(seat));
    const plays = teamDef(sim.state, seated.team).name;
    this.o.log(`${seat.later ? "in" : seat.waiting === true ? "ready" : "team"}: ${JSON.stringify(seated.name)} (client ${seat.id}) plays for ${plays}${seated.replaced ? `, in ${seated.replaced}'s place` : ""}; ${seating.count} playing`);
    this.links.get(seat)?.awaited?.();
    // (The first player: the match goes on — its clock is told to run before the player's first state says who it is.)
    this.settle();
    return seated.soldier;
  }

  /** One who came late watches with the side it will play for (see `seat`): its side judged now, nothing done. */
  private later(seating: Seating, seat: SeatView, sim: Sim, side: unknown): Seated {
    const team = seating.sideOf(sim, side);
    if (team === null) return { refused: "The match has no room for another player." };
    if (typeof team !== "number") {
      if (seat.waiting) this.o.log(`ready: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) was not given the side it asked for (${team.refused})`);
      return { refused: team.message };
    }
    if (seat.watcher !== true || seat.side !== team) {
      this.o.log(`ready: ${JSON.stringify(seat.name ?? "")} (client ${seat.id}) came late: it watches with ${teamDef(sim.state, team).name} until the mode lets it in`);
      this.links.get(seat)?.awaited?.();
    }
    return { watches: team, later: true };
  }

  /** A client of `match` has left: its body is the bot's whose place it took, or goes and that bot is back, as its mode says (not once the match has ended, nor in a match a change of map left behind). */
  private leave(match: MatchServer, seating: Seating, seat: SeatView): void {
    const why = this.links.get(seat)?.why;
    this.links.delete(seat);
    if (this.closing || match !== this.current) return;
    const sim = match.sim;
    const back = match.ended ? null : seating.leave(sim, seat.id, seat.soldier);
    // (Its body stayed, the bot's from now on; or it went, and the bot came back.)
    const stays = back !== null && seat.soldier >= 0 && sim.soldier(seat.soldier) !== undefined;
    // (The words a link closed with are its client's own: one line of the log, whatever they hold.)
    // (A seat that was held: its time ran out, or the match started again — no word of the link's is news now.)
    const said = seat.away ? " (away: its seat is let go)" : why ? ` (${why.code}${why.reason ? `: ${oneLine(why.reason)}` : ""})` : "";
    this.o.log(`leave: ${JSON.stringify(seat.name ?? "")} (client ${seat.id})${seat.watcher ? ", who watched" : ""}${said}${back ? (stays ? `; ${back} has its body` : `; ${back} is back`) : ""}; ${seating.count} playing`);
    this.voterLeft(seat.id);
    // (The last player: the match waits.)
    this.settle();
    // A hosted game goes with its host.
    if (this.config.hosted && seat.operator) this.o.hostLeft?.();
  }

  /** Where client `seat` came from ("?": not known). */
  addressOf(seat: SeatView): string {
    return this.links.get(seat)?.address ?? "?";
  }

  private info(): ServerInfo {
    // (It records every match: a player may fetch the one it plays — `replays`.)
    return {
      name: this.settings.name,
      mapHash: this.mapHash,
      mapDownload: true,
      players: this.seating.count,
      maxPlayers: this.settings.maxPlayers,
      ...(this.settings.cheats ? { cheats: true } : {}),
      replays: true,
      ...(this.packFile ? { pack: this.packFile.info } : {}),
    };
  }

  /** Map data for clients missing this exact version; served beside the socket, outside the sim tick. */
  downloadMap(request: Request): Response | undefined {
    return this.mapFile.answer(request, this.config.origins);
  }

  /** Compressed `.scrimpack` client bundle for an addon server; served beside the socket, outside the sim tick. */
  downloadPack(request: Request): Response | undefined {
    return this.packFile?.answer(request, this.config.origins);
  }

  // ------------------------------------------------------------------ time

  /** Who is there: the clients in the match whose links are up — players and watchers (not one still loading, not a seat held). */
  get present(): number {
    // (The players by the seating — one being seated counts already —, less those whose seats are held; and who watches.)
    let n = this.seating.count;
    for (const seat of this.current.joined) {
      if (seat.away && !seat.watcher) n--;
      else if (seat.watcher && !seat.away) n++;
    }
    return n;
  }

  /** The clients that watch: a spectator, or one who came late and watches until its mode lets it in. */
  get watching(): number {
    let n = 0;
    for (const seat of this.current.joined) if (seat.watcher) n++;
    return n;
  }

  /** Nobody is there, and the match waits for the first who is (`sv.pause_empty`: not on a server told to run on). */
  get paused(): boolean {
    return this.settings.idle === "pause" && this.present === 0 && !this.current.ended;
  }

  /**
   * The match waits, or goes on, as its players come and go and its console pauses it: its clock stands (pace 0)
   * while nobody plays or it is paused, and runs again once neither holds — each said to every client, those that
   * wait too (`MatchServer.pace`), so that the time a client keeps of the server's clock stands and runs with it.
   */
  private settle(): void {
    const idle = this.paused;
    const voting = this.mapVote?.active === true;
    const held = idle || this.clock.paused || voting;
    if (held === this.held || this.current.ended) return;
    this.held = held;
    this.current.pace(held ? 0 : 1);
    // (A server that starts empty says nothing: it has not begun.)
    if (this.current.steps > 0 && !this.clock.paused && !voting) this.o.log(idle ? "nobody is playing: the match waits" : "the match goes on");
  }

  /**
   * Real seconds have passed: the console's lines are run, the ticks due are made, and a match that stands over is
   * started again in time — none while the match waits for a player (that time is not made up for: it goes on from
   * where it stood). Returns the ticks made.
   */
  advance(realSeconds: number): number {
    if (!this.o.now) this.elapsed += Math.max(0, realSeconds) * 1000;
    this.remote.run(this);
    this.clock.pass(realSeconds);
    this.settle();
    if (this.paused) {
      // (Its clock stands — pace 0: no tick is made —, and who came and went is tended all the same: a seat is held on
      // real time, never the longer for a match that waits; the replays on their way go on with it.)
      this.current.advance(realSeconds);
      this.stepMapVote(realSeconds);
      this.settle();
      return 0;
    }
    const made = this.current.advance(realSeconds);
    // A match that ended has its replay written, once its turn is over (server/taping.ts).
    this.taping.settle();
    if (this.votePending) {
      this.votePending = false;
      this.openMapVote();
    }
    if (this.mapVote?.active) {
      this.stepMapVote(realSeconds);
      return made;
    }
    const sim = this.current.sim;
    // A pause asked for in a round of Strike begins as the next freeze does (CS2's mp_pause_match).
    if (strikeOf(sim.state)?.phase === "freeze") {
      this.clock.freezing();
      this.settle();
    }
    // (A mode that plays match after match begins the next by itself: its intermission is its own.)
    if (!isFrozen(sim) || matchOf(sim.state)) this.stood = 0;
    else {
      this.stood += realSeconds;
      if (this.stood >= this.settings.restartAfter) {
        this.stood = 0;
        this.o.log("the match starts over");
        this.current.restart();
      }
    }
    return made;
  }

  // ------------------------------------------------------------------ the console (server/admin/)

  /** Run `line` as the server's terminal does (its operator: every command), printing to `print` — the log unless said. */
  run(line: string, print: Printer = (l) => this.o.log(printed(l)), caller: Caller = TERMINAL): void {
    runLine(this, line, caller, print);
  }

  log(line: string): void {
    this.o.log(line);
  }

  setSeats(seats: readonly number[]): void {
    this.seatCounts = seats.map((n) => Math.max(0, Math.floor(n)));
  }

  settingsChanged(): void {
    this.current.inform();
    this.settle();
  }

  ruleSet(id: string, value: RuleValue): void {
    this.rules[id] = value;
    if (id === "seatHoldS" && typeof value === "number" && Number.isFinite(value)) {
      this.settings.reconnectTime = Math.max(0, value);
    }
  }

  say(text: string): void {
    this.o.log(`say: ${oneLine(text, 200)}`);
    this.current.say(text);
  }

  chat(text: string): void {
    this.o.log(`say: ${oneLine(text, 200)}`);
    this.current.sayInChat(text);
  }

  quit(): boolean {
    if (!this.o.quit) return false;
    this.o.quit();
    return true;
  }

  readFile(name: string): string | null {
    return this.o.readFile?.(name) ?? null;
  }

  restartIn(seconds: number): void {
    this.clock.restartIn(seconds);
  }

  pauseMatch(): PauseWhen {
    const strike = strikeOf(this.current.sim.state);
    const when = this.clock.pause(strike !== null && strike.phase !== "freeze" && strike.phase !== "end");
    this.settle();
    return when;
  }

  unpauseMatch(): boolean {
    const was = this.clock.unpause();
    this.settle();
    return was;
  }

  changeLevel(map: string, mode: string): string | null {
    const m = modes()[mode];
    if (!m) return `"${mode}" is no game mode.`;
    if (this.config.hosted && m.link !== true) return `${m.name} cannot be hosted yet: it is not made for more than one player.`;
    const def = this.packageMap && this.packageMap.id === map ? this.packageMap : MAPS.find((x) => x.id === map);
    if (!def) return `"${map}" is no map.`;
    if (!mapSuits(def, mode, (this.o.scripts?.sources.length ?? 0) > 0 || this.packFile !== null)) return `${m.name} is not played on ${def.name}.`;
    const old = this.current;
    if (old.sim.hooks.mapChange.size && !control(old.sim, "mapChange", { from: this.map, to: map, mode })) return "Map change refused by game script.";
    // Who was on which side: each player joins again, and is put back there (a while: server/match-clock.ts CARRY_S).
    const sides = new Map(old.joined.filter((s) => s.soldier >= 0 && old.sim.soldier(s.soldier)).map((s) => [`${this.addressOf(s)}\n${s.name ?? ""}`, homeOf(old.sim, old.sim.soldier(s.soldier)!)]));
    const sameSides = modeById(this.mode).teams.length === m.teams.length;
    this.mode = mode;
    this.map = map;
    this.seatCounts = seatsFor(mode, sameSides ? this.seatCounts : []);
    this.clock.changed(sides, this.config.hosted);
    this.stood = 0;
    this.mapVote = null;
    this.votePending = false;
    // (The sitting that ends is written as it stands.)
    this.taping.close();
    this.current = this.makeMatch((this.config.seed ?? this.o.seed ?? 0) + ++this.levels);
    this.held = false;
    this.settle();
    this.o.log(`changelevel: ${m.name} on ${def.name}, ${this.seatCounts.join("v")} seats; ${old.clients} client${old.clients === 1 ? "" : "s"} to join again`);
    old.close({ code: CLOSE.Changing, reason: `Changing map: ${def.name}` });
    return null;
  }

  // ------------------------------------------------------------------ what it says

  status(): ServerStatus {
    const sim = this.current.sim;
    return {
      name: this.settings.name,
      mode: this.mode,
      map: this.map,
      protocol: PROTOCOL,
      content: hex(this.content),
      players: this.seating.count,
      clients: this.current.clients,
      maxPlayers: this.settings.maxPlayers,
      held: this.current.held,
      watchers: this.watching,
      bots: sim.state.soldiers.filter((s) => s.isBot && !s.summon && !s.away).length,
      tick: sim.state.tick,
      time: Math.round(sim.state.time * 10) / 10,
      paused: this.paused,
    };
  }

  /** Who won, as the log says it: a team's name, a soldier's, or a draw. */
  private winner(winner: number): string {
    if (winner < 0) return ": a draw";
    const st = this.current.sim.state;
    const name = st.teams.length > 1 ? (st.teams[winner] ? teamDef(st, winner).name : undefined) : st.soldiers.find((s) => s.id === winner)?.name;
    return name ? `: ${name} won` : "";
  }

  /** Currently active end-of-match map vote session, if any (for status/tests). */
  get vote(): MapVoteSession | null {
    return this.mapVote;
  }

  /** Connected, non-waiting, non-away human seat ids eligible to vote. */
  private eligibleVoterIds(): Set<number> {
    const ids = new Set<number>();
    for (const seat of this.current.joined) {
      if (!seat.waiting && !seat.away) ids.add(seat.id);
    }
    return ids;
  }

  /** Open an end-of-match map & mode vote when `sv.map_vote` is enabled and at least one human is connected. */
  private openMapVote(): void {
    if (!this.settings.mapVote || this.mapVote || this.closing || this.current.ended) return;
    const eligible = this.eligibleVoterIds();
    if (eligible.size === 0) return;
    const candidates = pickVoteCandidates(this.map, this.mode, {
      maps: MAPS,
      suits: mapSuits,
      random: this.o.random,
      allowCustom: (this.o.scripts?.sources.length ?? 0) > 0 || this.packFile !== null,
      currentMapDef: this.packageMap,
    });
    if (candidates.length < 2) return;
    const vote = new MapVoteSession(this.nextVoteId++, candidates, this.o.mapVoteSeconds ?? MAP_VOTE_SECONDS);
    this.mapVote = vote;
    this.settle();
    this.o.log(`vote: opened #${vote.id} (${vote.left} s): ${candidates.map((c, i) => `[${i + 1}] ${c.mapName} (${c.modeName})${c.replay ? " [replay]" : ""}`).join(", ")}`);
    this.current.sendVoteStart(vote.startMessage());
    this.broadcastVoteState(vote, eligible.size);
  }

  private broadcastVoteState(vote: MapVoteSession, voters: number): void {
    this.current.sendVoteState((seat) => vote.stateMessageFor(seat.id, voters));
  }

  private handleVoteCast(seat: SeatView, msg: VoteCastMessage): void {
    const vote = this.mapVote;
    if (!vote || !vote.active) return;
    const eligible = this.eligibleVoterIds();
    if (!vote.cast(seat.id, msg.id, msg.choice, eligible)) return;
    if (vote.allVoted(eligible)) {
      this.finishMapVote(vote, eligible.size);
    } else {
      this.broadcastVoteState(vote, eligible.size);
    }
  }

  private voterLeft(seatId: number): void {
    const vote = this.mapVote;
    if (!vote || !vote.active) return;
    vote.removeVoter(seatId);
    const eligible = this.eligibleVoterIds();
    if (eligible.size > 0 && vote.allVoted(eligible)) {
      this.finishMapVote(vote, eligible.size);
    } else {
      this.broadcastVoteState(vote, eligible.size);
    }
  }

  private stepMapVote(realSeconds: number): void {
    const vote = this.mapVote;
    if (!vote || !vote.active) return;
    const eligible = this.eligibleVoterIds();
    const res = vote.step(realSeconds, eligible);
    if (res.finished) {
      this.finishMapVote(vote, eligible.size);
    } else if (res.tickChanged) {
      this.broadcastVoteState(vote, eligible.size);
    }
  }

  private finishMapVote(vote: MapVoteSession, voters: number): void {
    const winner = vote.finalize();
    this.broadcastVoteState(vote, voters);
    this.mapVote = null;
    this.o.log(`vote: #${vote.id} won by ${winner.mapName} (${winner.modeName})${winner.replay ? " [replay]" : ""}`);
    const err = this.changeLevel(winner.map, winner.mode);
    if (err) {
      this.o.log(`vote: changelevel failed (${err}); restarting current match`);
      this.settle();
      this.current.restart();
    }
  }

  /** The server is closing: nobody is let in from now on, and every client is told why as its link closes. */
  close(why: Closing): void {
    if (this.closing) return;
    this.closing = true;
    this.mapVote = null;
    this.votePending = false;
    this.o.log(`closing: ${why.reason || "the match has ended"}`);
    this.taping.close();
    this.current.close(why);
    // (Their saved stores written back, their engines let go.)
    this.o.scripts?.close();
  }

  /** Its scripts' host (the console's `scripts`, a script's own commands and rules). */
  get scripts(): ScriptHost | undefined {
    return this.o.scripts;
  }

  /** `script.load`: the file read and compiled, then hosted from now on — in the match that runs and the next. */
  async loadScript(name: string): Promise<string> {
    const host = this.o.scripts;
    if (!host || !this.o.readScript) return "This server loads no script.";
    const source = this.o.readScript(name);
    const loaded = await host.add(source);
    return loaded ? `${source.id} (${source.file}) is loaded.` : `${source.id} is hosted from the next match on: it did not load into this one (the log says why).`;
  }

  /** `script.reload`: re-read and re-compile an addon script (by id, filename, or package folder) live in the running match. */
  async reloadScript(name: string): Promise<string> {
    const host = this.o.scripts;
    if (!host || !this.o.readScript) return "This server reloads no script.";
    const existing = host.sources.find((s) => s.id === name || s.file === name || s.file.split("/")[0] === name);
    const target = existing && name === existing.id && existing.file !== name
      ? (existing.file.includes("/") ? existing.file.split("/")[0]! : existing.file)
      : name;
    const source = this.o.readScript(target);
    const reloaded = await host.reload(source, existing?.id);
    return reloaded ? `${source.id} (${source.file}) is reloaded.` : `${source.id} will reload from the next match on: it did not load into this one (the log says why).`;
  }
}
