/**
 * End-of-match map & mode voting (Zero-VPS Networking).
 *
 * When a match finishes on a hosted or dedicated server with `sv.map_vote` enabled,
 * opens a 15-second vote offering 3–4 curated map/mode candidates (excluding the map
 * just played when possible) plus "Replay current".
 *
 * - Players click or press `1–4` on the Results screen to cast or change their vote.
 * - Live per-client `voteState` updates carry tallies, countdown, eligible voters,
 *   and each client's own `yours` pick.
 * - Winner automatically triggers `changelevel` when the countdown ends or early as
 *   soon as all connected humans have voted.
 */
import { VOTE_CANDIDATES_MAX, type VoteCandidate, type VoteCastMessage, type VoteStartMessage, type VoteStateMessage } from "../net/protocol";
import type { MapDef } from "../sim/map-types";
import { TEST_PREFIX } from "../sim/registry";
import { modeById, modes } from "../sim/teams/modes";
import type { Seat, SeatView } from "./seat";

/** Default vote countdown duration (seconds). */
export const MAP_VOTE_SECONDS = 15;

/** Curated multiplayer modes offered in end-of-match votes (linkable, match-based modes). */
export const CURATED_VOTE_MODES = ["tdm", "strike", "dm", "ctf", "elimination", "beacon", "nightfall"] as const;

export interface CandidateOptions {
  /** Maps available on this server (passed by the host: `MAPS` from `src/maps`). */
  readonly maps: readonly MapDef[];
  /** Compatibility check `(map, mode, allowCustom) => boolean` (`mapSuits` from `src/maps`). */
  readonly suits?: (map: MapDef, mode: string, allowCustom?: boolean) => boolean;
  /** Deterministic or host 32-bit dice function used to vary candidate selection across matches. */
  readonly random?: () => number;
  /** True when the server runs custom scripts/addons that allow broader map compatibility. */
  readonly allowCustom?: boolean;
  /** Optional custom map active on the server (so "Replay current" resolves its name). */
  readonly currentMapDef?: MapDef | null;
}

function nextIndex(max: number, random?: () => number, fallback = 0): number {
  if (max <= 1) return 0;
  const r = random ? random() >>> 0 : fallback >>> 0;
  return r % max;
}

function shuffleWith<T>(items: readonly T[], random?: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = nextIndex(i + 1, random, i * 2654435761);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Curate 3–4 map/mode candidates for the end-of-match vote:
 * - Up to 3 fresh `(map, mode)` options (excluding `currentMap` when possible; preferring
 *   2 different maps in the current mode + 1 alternate curated mode for variety).
 * - Plus "Replay current" as the final option.
 */
export function pickVoteCandidates(currentMap: string, currentMode: string, opts: CandidateOptions): VoteCandidate[] {
  const allMaps = opts.maps.filter((m) => !m.id.startsWith(TEST_PREFIX));
  const suits = opts.suits ?? ((m: MapDef, mode: string) => (m.modes ? m.modes.includes(mode) : true));
  const allModes = modes();
  const allowCustom = opts.allowCustom === true;
  const random = opts.random;

  const curModeDef = allModes[currentMode] ?? modeById(currentMode);
  const curMapDef =
    (opts.currentMapDef && opts.currentMapDef.id === currentMap ? opts.currentMapDef : allMaps.find((m) => m.id === currentMap)) ??
    allMaps[0] ??
    ({ id: currentMap, name: currentMap } as MapDef);

  const chosen: { readonly map: MapDef; readonly modeId: string; readonly modeName: string; readonly replay?: true }[] = [];
  const usedKeys = new Set<string>([`${currentMap}|${currentMode}`]);
  const usedMaps = new Set<string>([currentMap]);

  const tryAdd = (map: MapDef, modeId: string, requireFreshMap: boolean): boolean => {
    const def = allModes[modeId];
    if (!def || def.link !== true || def.id.startsWith(TEST_PREFIX)) return false;
    if (!suits(map, modeId, allowCustom)) return false;
    const key = `${map.id}|${modeId}`;
    if (usedKeys.has(key)) return false;
    if (requireFreshMap && usedMaps.has(map.id)) return false;
    usedKeys.add(key);
    usedMaps.add(map.id);
    chosen.push({ map, modeId, modeName: def.name });
    return true;
  };

  const shuffledMaps = shuffleWith(allMaps, random);
  const freshMaps = shuffledMaps.filter((m) => m.id !== currentMap);

  // 1. Up to 2 fresh maps in the current mode.
  for (const map of freshMaps) {
    if (chosen.length >= 2) break;
    tryAdd(map, currentMode, true);
  }

  // 2. One curated alternate multiplayer mode on a fresh map (excluding currentMap when possible).
  const curatedAltModes = shuffleWith(
    CURATED_VOTE_MODES.filter((id) => id !== currentMode && allModes[id]?.link === true),
    random,
  );
  for (const modeId of curatedAltModes) {
    if (chosen.length >= VOTE_CANDIDATES_MAX - 1) break;
    const picked = freshMaps.find((m) => !usedMaps.has(m.id) && suits(m, modeId, allowCustom)) ?? freshMaps.find((m) => suits(m, modeId, allowCustom));
    if (picked) tryAdd(picked, modeId, false);
  }

  // 3. Fill up to 3 fresh options if still short (more fresh maps in current mode, or alternate modes on any suitable map).
  for (const map of freshMaps) {
    if (chosen.length >= VOTE_CANDIDATES_MAX - 1) break;
    tryAdd(map, currentMode, false);
  }
  for (const modeId of curatedAltModes) {
    if (chosen.length >= VOTE_CANDIDATES_MAX - 1) break;
    for (const map of shuffledMaps) {
      if (chosen.length >= VOTE_CANDIDATES_MAX - 1) break;
      tryAdd(map, modeId, false);
    }
  }

  // 4. Append "Replay current" as the final candidate.
  chosen.push({ map: curMapDef, modeId: curModeDef.id, modeName: curModeDef.name, replay: true });

  return chosen.map((c, id) => ({
    id,
    map: c.map.id,
    mapName: c.map.name,
    mode: c.modeId,
    modeName: c.modeName,
    ...(c.replay ? { replay: true as const } : {}),
  }));
}

export interface VoteTickResult {
  /** Whole-second display changed (clients should receive a `voteState` countdown update). */
  readonly tickChanged: boolean;
  /** Vote finalized this step (countdown hit 0 or all eligible humans voted). */
  readonly finished: boolean;
  /** Winning candidate when `finished === true`. */
  readonly winner?: VoteCandidate;
}

/**
 * Live state machine for a single end-of-match map & mode vote.
 */
export class MapVoteSession {
  private readonly picks = new Map<number, number>();
  private leftS: number;
  private lastWholeLeft: number;
  private decided: number | undefined = undefined;

  constructor(
    readonly id: number,
    readonly candidates: readonly VoteCandidate[],
    seconds: number = MAP_VOTE_SECONDS,
  ) {
    this.leftS = Math.max(1, seconds);
    this.lastWholeLeft = Math.ceil(this.leftS);
  }

  /** True while the vote is open and accepting votes. */
  get active(): boolean {
    return this.decided === undefined;
  }

  /** Winning candidate index once finalized, or undefined while open. */
  get winnerIndex(): number | undefined {
    return this.decided;
  }

  /** Winning candidate object once finalized, or undefined while open. */
  get winner(): VoteCandidate | undefined {
    return this.decided !== undefined ? this.candidates[this.decided] : undefined;
  }

  /** Whole seconds remaining (0 once finalized). */
  get left(): number {
    return this.decided !== undefined ? 0 : Math.max(0, Math.ceil(this.leftS - 1e-9));
  }

  /** Current vote tallies per candidate index. */
  tallies(): number[] {
    const counts = new Array<number>(this.candidates.length).fill(0);
    for (const choice of this.picks.values()) {
      if (choice >= 0 && choice < counts.length) counts[choice] = counts[choice]! + 1;
    }
    return counts;
  }

  /** Cast or change a vote for `seatId`. Returns true if the vote was accepted and changed state. */
  cast(seatId: number, voteId: number, choice: number, eligibleSeatIds: ReadonlySet<number>): boolean {
    if (!this.active || voteId !== this.id) return false;
    if (!Number.isInteger(choice) || choice < 0 || choice >= this.candidates.length) return false;
    if (!eligibleSeatIds.has(seatId)) return false;
    if (this.picks.get(seatId) === choice) return false;
    this.picks.set(seatId, choice);
    return true;
  }

  /** Remove a disconnected or departed voter's ballot. Returns true if they had voted. */
  removeVoter(seatId: number): boolean {
    return this.picks.delete(seatId);
  }

  /** True when at least one eligible human is connected and all of them have voted. */
  allVoted(eligibleSeatIds: ReadonlySet<number>): boolean {
    if (eligibleSeatIds.size === 0) return false;
    for (const id of eligibleSeatIds) {
      if (!this.picks.has(id)) return false;
    }
    return true;
  }

  /** Finalize the vote immediately and return the winning candidate (highest tally, lowest index on tie). */
  finalize(): VoteCandidate {
    if (this.decided === undefined) {
      const counts = this.tallies();
      let bestIdx = 0;
      let bestCount = -1;
      for (let i = 0; i < counts.length; i++) {
        if (counts[i]! > bestCount) {
          bestCount = counts[i]!;
          bestIdx = i;
        }
      }
      this.decided = bestIdx;
      this.leftS = 0;
      this.lastWholeLeft = 0;
    }
    return this.candidates[this.decided]!;
  }

  /** Advance the countdown by `realSeconds`; finishes early if all connected humans have voted. */
  step(realSeconds: number, eligibleSeatIds: ReadonlySet<number>): VoteTickResult {
    if (!this.active) return { tickChanged: false, finished: false };
    // Prune votes from any seats no longer eligible.
    for (const id of [...this.picks.keys()]) {
      if (!eligibleSeatIds.has(id)) this.picks.delete(id);
    }
    if (this.allVoted(eligibleSeatIds)) {
      const winner = this.finalize();
      return { tickChanged: true, finished: true, winner };
    }
    this.leftS = Math.max(0, this.leftS - Math.max(0, realSeconds));
    if (this.leftS <= 0) {
      const winner = this.finalize();
      return { tickChanged: true, finished: true, winner };
    }
    const whole = this.left;
    const tickChanged = whole !== this.lastWholeLeft;
    if (tickChanged) this.lastWholeLeft = whole;
    return { tickChanged, finished: false };
  }

  /** Public `voteStart` payload (sequence number `n` stamped per-client by `MatchServer`). */
  startMessage(): Omit<VoteStartMessage, "n"> {
    return {
      t: "voteStart",
      id: this.id,
      seconds: this.left,
      candidates: this.candidates,
    };
  }

  /** Owner-filtered `voteState` payload tailored to `seatId` (`yours` is their own choice or -1). */
  stateMessageFor(seatId: number, voters: number): Omit<VoteStateMessage, "n"> {
    const yours = this.picks.get(seatId) ?? -1;
    return {
      t: "voteState",
      id: this.id,
      tallies: this.tallies(),
      left: this.left,
      yours,
      voters,
      ...(this.decided !== undefined ? { winner: this.decided } : {}),
    };
  }
}

/** Validate and rate-limit an incoming `voteCast` from `seat`. */
export function takeVoteCast(seat: Seat, message: VoteCastMessage, nowMs: number, handler?: (seat: SeatView, vote: VoteCastMessage) => void): void {
  if (!handler) return;
  if (Number.isInteger(message.id) && message.id >= 0 && Number.isInteger(message.choice) && message.choice >= 0 && message.choice < VOTE_CANDIDATES_MAX && seat.votes.take(nowMs)) {
    handler(seat, message);
  }
}

/** Broadcast `voteStart` or per-client `voteState` to active (non-waiting, non-away) seats. */
export function broadcastVote(
  seats: Iterable<Seat>,
  build: (seat: SeatView) => Omit<VoteStartMessage, "n"> | Omit<VoteStateMessage, "n">,
): void {
  for (const seat of seats) {
    if (!seat.waiting && !seat.away) seat.end.send({ ...build(seat), n: ++seat.sent });
  }
}

/** Send both `voteStart` and `voteState` to a single newly joined or resumed seat. */
export function sendVotePair(
  seat: Seat | null,
  start: Omit<VoteStartMessage, "n">,
  state: Omit<VoteStateMessage, "n">,
): void {
  if (!seat || seat.waiting || seat.away) return;
  seat.end.send({ ...start, n: ++seat.sent });
  seat.end.send({ ...state, n: ++seat.sent });
}
