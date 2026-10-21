/**
 * Who the radar shows (the view model: pure, no DOM; tests drive it), as in
 * CS — fair, so the radar never finds an enemy for you:
 *
 * - **friends** always — teammates and allies (sim/teams/teams.ts
 *   `friendly`; a cross while down);
 * - **anyone else** (an enemy; in a free-for-all everyone) only while your
 *   team sees it: the sim's team sight
 *   (sim/team-sight.ts: any living teammate — you too — with it on screen,
 *   eye to eye; or a `spotted` status one of you dosed), or your own eye
 *   right now (`mine`: what the fog of war draws on your actual screen, which
 *   may reach further than the sim's 16:9 view: a wide window, a scope, a
 *   lookout);
 * - then **a mark where it was last seen**, fading over LAST_SEEN_FADE
 *   seconds of sim time, then nothing;
 * - never an enemy whose armour keeps it off radars (a stealth suit's: sim/armour/conceal.ts), seen or not;
 * - nothing for an enemy that is down as shown (client/shown-vitals.ts: when
 *   its killing round lands; the kill feed says so). One killed in sight
 *   keeps its blip until then (DEATH_GRACE).
 *
 * Sound pings keep their own rules (ui/ui-events.ts). The sim remembers the
 * team's sightings; this remembers the local eye's own (`RadarContacts`).
 *
 * Behind a server the state holds only the bodies the local player may know
 * (sim/interest/): an enemy that goes out of sight goes out of `soldiers`.
 * Its mark where it was last seen is drawn all the same — from the eye's own
 * record and the team's, with its row of the roster for its team and whether
 * it lives (`absent`).
 */
import { SIM_VITALS, type VitalsView } from "../client/shown-vitals";
import type { RosterRow, Sighting } from "../sim/state";
import type { TeamId } from "../sim/types";
import type { KnownSoldier } from "../sim/known";
import { offRadar } from "../sim/armour/conceal";
import {lineOfSight} from "../sim/los";
import {eyeHeight} from "../sim/stance";
import type {GameMap} from "../sim/game-map";
import type {SmokeCloud} from "../sim/state";
/** Fog disabled changes the world's shading; a radar contact still requires a clear physical line of sight. */
export const radarLineClear=(map:GameMap,smokes:readonly SmokeCloud[],viewer:KnownSoldier,target:KnownSoldier):boolean=>
 lineOfSight(map,smokes,viewer.x,viewer.y,target.x,target.y,eyeHeight(viewer),eyeHeight(target));

/** Seconds a last-seen mark takes to fade out. */
export const LAST_SEEN_FADE = 3;
/**
 * An enemy killed while in sight keeps its blip (not a mark) while it still
 * shows alive — its killing round in flight — if it was seen this recently (s).
 */
export const DEATH_GRACE = 0.5;

export interface RadarBlip {
  x: number;
  y: number;
  aim: number;
  /** Its team: the blip is drawn in its look's colour. */
  team: TeamId;
  alive: boolean;
}

/** Where an enemy was last seen: `fade` 1 just lost .. 0 gone. */
export interface RadarGhost {
  x: number;
  y: number;
  team: TeamId;
  fade: number;
}

/** A sighting as the radar needs it: the team's record (sim state) or the local eye's own. */
export type SeenRecord = Readonly<Pick<Sighting, "seen" | "x" | "y" | "at" | "life">>;

export interface ContactInput {
  readonly soldiers: readonly KnownSoldier[];
  readonly localId: number;
  /** A friend of the local player's (sim/teams/teams.ts `friendly`: its team, an ally): shown whether seen or not. */
  friendly(s: KnownSoldier): boolean;
  /** Sim time now (s): marks fade on it, so they stop with the sim. */
  readonly now: number;
  /** What the local player's team knows of enemy `id` (sim/team-sight.ts `sightingOf`). */
  sighting(id: number): SeenRecord | undefined;
  /** The local eye sees this enemy on screen right now. */
  mine(s: KnownSoldier): boolean;
  /** Life as shown (a blow counts when its tracer lands). */
  readonly vitals?: VitalsView;
  /**
   * Who is in the match and not among `soldiers` (their rows of the roster: a state a server sent holds only the
   * bodies its player may know). Each keeps its last-seen mark while that fades. Absent: nobody — `soldiers` is everyone.
   */
  readonly absent?: readonly RosterRow[];
}

/**
 * The rows of `roster` whose soldiers are not among `soldiers`, into `out` (cleared first): who is in the match and
 * out of the state. `roster` undefined (a state that is whole: its soldiers are everyone): nobody.
 */
export function absentRows(roster: readonly RosterRow[] | undefined, soldiers: readonly KnownSoldier[], out: RosterRow[]): readonly RosterRow[] {
  out.length = 0;
  if (!roster) return out;
  for (const row of roster) {
    let held = false;
    for (const s of soldiers) {
      if (s.id !== row.id) continue;
      held = true;
      break;
    }
    if (!held) out.push(row);
  }
  return out;
}

/** Friends, the enemies seen now, and where the others were last seen; the local eye's own sightings kept between frames. */
export class RadarContacts {
  readonly friends: RadarBlip[] = [];
  readonly enemies: RadarBlip[] = [];
  readonly ghosts: RadarGhost[] = [];
  /** The local eye's own sightings by enemy id (the sim keeps the team's); `gen`: the last update that met it. */
  private readonly own = new Map<number, { x: number; y: number; at: number; life: number; seen: boolean; gen: number }>();
  private gen = 0;

  update(input: ContactInput): this {
    const vitals = input.vitals ?? SIM_VITALS;
    const gen = ++this.gen;
    this.friends.length = 0;
    this.enemies.length = 0;
    this.ghosts.length = 0;
    for (const s of input.soldiers) {
      if (s.id === input.localId) continue;
      const alive = vitals.alive(s);
      if (input.friendly(s)) {
        this.friends.push(blip(s, alive));
        continue;
      }
      // (One whose armour keeps it off every enemy radar — a stealth suit's: sim/armour/conceal.ts — is not the eye's either.)
      const own = this.remember(s, s.alive && input.mine(s) && !offRadar(s), input.now, gen);
      if (!alive) continue;
      const team = input.sighting(s.id);
      const last = latest(team, own);
      if (seenNow(s, team, own, last, input.now)) this.enemies.push(blip(s, true));
      else if (last && input.now - last.at < LAST_SEEN_FADE) this.ghosts.push({ x: last.x, y: last.y, team: s.team, fade: 1 - (input.now - last.at) / LAST_SEEN_FADE });
    }
    // Out of the state, still in the match (out of sight): a mark where it was last seen, while that fades.
    for (const row of input.absent ?? []) {
      if (row.id === input.localId) continue;
      let own = this.own.get(row.id);
      // (A new life since the eye last had it: that sighting was of another body.)
      if (own && (own.at > input.now || own.life !== row.deaths)) {
        this.own.delete(row.id);
        own = undefined;
      }
      if (own) {
        own.gen = gen;
        own.seen = false;
      }
      if (!row.alive) continue;
      const last = latest(input.sighting(row.id), own);
      if (last && input.now - last.at < LAST_SEEN_FADE) this.ghosts.push({ x: last.x, y: last.y, team: row.team, fade: 1 - (input.now - last.at) / LAST_SEEN_FADE });
    }
    // A soldier who left the game is forgotten.
    for (const [id, r] of this.own) if (r.gen !== gen) this.own.delete(id);
    return this;
  }

  /** The local eye's record of `s` after this frame: kept for its present life only (a respawn is a new body). */
  private remember(s: KnownSoldier, sees: boolean, now: number, gen: number): SeenRecord | undefined {
    let r = this.own.get(s.id);
    // A new life (a respawn), or the sim went back in time (a restart: the same ids again).
    if (r && (r.at > now || (s.alive && r.life !== s.deaths))) {
      this.own.delete(s.id);
      r = undefined;
    }
    if (r) r.gen = gen;
    // Only a living body is a sighting (a corpse in view says nothing of the next life).
    if (sees && s.alive) {
      if (!r) this.own.set(s.id, (r = { x: s.x, y: s.y, at: now, life: s.deaths, seen: true, gen }));
      r.x = s.x;
      r.y = s.y;
      r.at = now;
      r.life = s.deaths;
      r.seen = true;
    } else if (r) {
      r.seen = false;
    }
    return r;
  }
}

/** The more recent of two sightings. */
function latest(a: SeenRecord | undefined, b: SeenRecord | undefined): SeenRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  return b.at > a.at ? b : a;
}

/** Seen right now — or killed in sight a moment ago, its killing round still in flight (it shows alive until it lands). */
function seenNow(s: KnownSoldier, team: SeenRecord | undefined, own: SeenRecord | undefined, last: SeenRecord | undefined, now: number): boolean {
  if (s.alive) return !!team?.seen || !!own?.seen;
  return !!last && now - last.at <= DEATH_GRACE;
}

function blip(s: KnownSoldier, alive: boolean): RadarBlip {
  return { x: s.x, y: s.y, aim: s.aim, team: s.team, alive };
}
