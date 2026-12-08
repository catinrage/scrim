/**
 * The state a player may have (docs/plan principle 6 "the server only sends a client what its player may know"; M7):
 * what a server puts behind its send-side seam, built from the field groups (sim/field-groups.ts) and the player's
 * view (sim/perception/player.ts).
 *
 * `stateFor(ctx, view, knowledge)` is a whole `SimState` — every field there, so a client's replica loads it as any
 * state (`Sim.loadState`) and nothing reads a hole — holding only what the player may know:
 *
 * - **public** fields as they are: the clock, the rules, the teams and their scores, the environment;
 * - the **mode's state** as its side may know it (`GameModeDef.project`: a heist's guards keep what they know);
 * - the **soldiers** whose bodies it knows (sim/interest/bodies.ts) — its own, its friends', those it or its team
 *   sees, those it hears, those whose light it sees — each by its groups, whole; **nobody else is in the list**:
 *   they are rows of the roster in it (`state.roster`: sim/interest/roster.ts);
 * - the **entities** it knows (sim/interest/kinds.ts), and the **tiles** and **lamps**, as it last saw each
 *   (sim/interest/knowledge.ts: what changed out of its sight is still as it was, for it);
 * - its side's **sightings** and **pings**;
 * - of what is the **server's** — the dice, the id counters — nothing: they are there, at zero.
 *
 * What is lifted with the fog (the match's rule off, a spectator, the dead where the mode lets them watch all:
 * `view.all`) is the hiding of places, never of ownership: such a player still gets no other player's ammunition —
 * only a spectator, who is nobody's rival, gets everything but the server's own.
 *
 * It moves the knowledge on (what the player's replica holds from now), and nothing else: the state is only read.
 *
 * What it answers is to be read, never written, and read now: what is everyone's — the public fields, the mode's
 * state, a side's own records — is the state's own (the next tick writes it), and what is cut for the player is the
 * filter's (the copies a knowledge keeps). Whoever keeps a share past the next one copies it (a server's shadow of
 * what a seat was sent, the snapshot a client loads).
 */
import type { SimWhole } from "../context";
import { GROUPS, STATE_GROUPS, type FieldGroup } from "../field-groups";
import { nobodys, type PlayerView } from "../perception/player";
import { pingSeenBy } from "../pings";
import type { SimState, Soldier } from "../state";
import { modeById, type ModeState } from "../teams/mode-registry";
import type { Entity } from "../world/entity";
import { bodyGroups, LATELY, LATELY_TICKS, UNSEEN } from "./bodies";
import { earOf } from "./ear";
import { interestOf, type Looking } from "./kinds";
import { learnLamps, learnThings, learnTiles, type Knowledge } from "./knowledge";
import { bodyOf, newPass, rosterIn, type Pass } from "./pass";
import { scriptsFor } from "../scripts/shown";

/** What a server sends a player of the state: the state it may have, everyone's public row in it. */
export interface ClientState {
  readonly state: SimState;
  /** How the player knows what is in it: what its event filter asks with (sim/interest/events-for.ts). */
  readonly looking: Looking;
}

/** The mode's state as the view's side may know it. */
function modeFor(ctx: Pick<SimWhole, "state">, view: Readonly<PlayerView>): ModeState {
  const st = ctx.state;
  const mode = modeById(st.mode.id);
  // (A spectator sees every side's; a player with the fog off still plays for one, and one who watches with a side knows that side's.)
  const all = nobodys(view);
  return mode.project && !all ? mode.project(st.mode.state, { team: view.team, all }, st) : st.mode.state;
}

const EYES = GROUPS.public | GROUPS.presence;

/**
 * `groups`, the way the player knows soldier `s` now (`bodyGroups`), with what its own eyes saw of it lately: seen now,
 * that is remembered (`k.eyed`); not seen now but known some other way (its team sees it, it is heard, its light
 * shows) within LATELY_TICKS of it, in the same life, it is sent as it was while seen — as long as its client takes to
 * fade it out, so that it fades as it stood, not as what the other way gives —, and still not as seen, for what
 * happens on it (sim/interest/bodies.ts LATELY). One known no other way is gone at once, as ever: its client fades the
 * copy it last had.
 */
function lately(k: Knowledge, view: Readonly<PlayerView>, s: Readonly<Soldier>, tick: number, groups: number): number {
  if (nobodys(view) || s.id === view.id) return groups;
  if (groups === EYES) {
    const had = k.eyed.get(s.id);
    if (had) {
      had.tick = tick;
      had.life = s.deaths;
    } else k.eyed.set(s.id, { tick, life: s.deaths });
    return groups;
  }
  if ((groups & UNSEEN) === 0) {
    if (groups === 0) k.eyed.delete(s.id);
    return groups;
  }
  const had = k.eyed.get(s.id);
  if (!had) return groups;
  if (!s.alive || had.life !== s.deaths || tick - had.tick > LATELY_TICKS || tick < had.tick) {
    k.eyed.delete(s.id);
    return groups;
  }
  return EYES | (groups & UNSEEN) | LATELY;
}

/** What a field nobody may know is sent as: nothing of what it holds, in its own shape. */
export function nothing(v: unknown): unknown {
  if (typeof v === "number") return 0;
  if (typeof v === "string") return "";
  if (typeof v === "boolean") return false;
  return Array.isArray(v) ? [] : null;
}

/**
 * The player's own soldier in `soldiers` with its `noticedBy` (owner: Heist's guards noticing it) cut to the guards in
 * `eyes` — those it sees. A copy where that cuts anything (the one in the list may be another player's too: a pass's).
 */
function trimNotice(soldiers: Soldier[], id: number, eyes: ReadonlySet<number>): void {
  const at = soldiers.findIndex((s) => s.id === id);
  const own = at < 0 ? undefined : soldiers[at]!;
  if (!own || own.noticedBy.every((n) => eyes.has(n.by))) return;
  soldiers[at] = { ...own, noticedBy: own.noticedBy.filter((n) => eyes.has(n.by)) };
}

/**
 * The state the player with view `view` may have (see the file's comment); `k`: what it knew, moved on to what it
 * knows now. `pass`: what is made once for every player of this pass (sim/interest/pass.ts: the copies that do not
 * depend on who looks); absent, this player's alone.
 */
export function stateFor(ctx: SimWhole, view: Readonly<PlayerView>, k: Knowledge, pass: Pass = newPass()): ClientState {
  const st = ctx.state;
  const ear = earOf(ctx, view);
  // Who it knows: its own body, its friends', those it or its team sees, those it hears, those whose light it sees.
  const soldiers: Soldier[] = [];
  const known = new Set<number>();
  const eyes = new Set<number>();
  // (The groups it knows each by, where scripts keep anything of soldiers: what of it it may know — sim/scripts/shown.ts.)
  const seen = st.scripts ? new Map<number, number>() : null;
  for (const s of st.soldiers) {
    const groups = lately(k, view, s, st.tick, bodyGroups(ctx, view, ear, s));
    if (groups === 0) continue;
    // Unseen bodies (BY_EAR / BY_LIGHT / BY_TEAM / LATELY) only expose public script fields, never presence.
    seen?.set(s.id, (groups & UNSEEN) !== 0 ? GROUPS.public : groups);
    soldiers.push(bodyOf(pass, s, groups));
    known.add(s.id);
    if ((groups & UNSEEN) === 0) eyes.add(s.id);
  }
  // Which guards notice it is its own to know — of the guards it sees: one out of its sight is nobody it knows of.
  if (view.id >= 0) trimNotice(soldiers, view.id, eyes);
  // The world as it last saw each place.
  const at: Looking = { ctx, view, soldiers: known, eyes };
  const entities: Entity[] = [];
  learnThings(at, ear, k, entities, pass);
  if (!view.all) {
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i]!;
      const patch = interestOf(e.kind).veil?.(at, e);
      if (patch) entities[i] = { ...e, ...patch };
    }
  }
  learnTiles(ctx, view, k);
  learnLamps(ctx, view, k);
  // What it holds now, by kind: the very map it had, where nothing came into its replica or went out of it (the
  // event filter tells by that whether there is anything to say: sim/interest/events-for.ts).
  let things = k.entities;
  let moved = things.size !== entities.length;
  for (let i = 0; !moved && i < entities.length; i++) moved = things.get(entities[i]!.id) !== entities[i]!.kind;
  if (moved) {
    things = new Map<number, string>();
    for (const e of entities) things.set(e.id, e.kind);
  }
  k.soldiers = known;
  k.entities = things;
  const spectator = nobodys(view);
  // (Whose records a sighting is: its team's — membership, not a relation.)
  const team = view.team;
  // Field by field, in the state's own order: what is public as it is; what this filter knows how to share, shared;
  // anything else — the server's own, a field no rule here knows yet — as nothing.
  const from = st as unknown as Record<string, unknown>;
  const groups = STATE_GROUPS as Readonly<Record<string, FieldGroup>>;
  const out: Record<string, unknown> = {};
  for (const key in from) {
    switch (key as keyof SimState) {
      case "soldiers":
        out[key] = soldiers;
        break;
      case "entities":
        out[key] = entities;
        break;
      case "tiles":
        // (The knowledge's own list: made anew when a tile is learnt, never written to — whoever is handed it reads it.)
        out[key] = k.tiles;
        break;
      case "lamps":
        out[key] = k.lamps.slice();
        break;
      case "mode":
        out[key] = { id: st.mode.id, state: modeFor(ctx, view) };
        break;
      case "sightings":
        // Its side's: a team that shares what its members see has its own records.
        out[key] = spectator ? st.sightings : view.shares ? st.sightings.filter((r) => r.team === team) : [];
        break;
      case "pings":
        out[key] = spectator ? st.pings : st.pings.filter((p) => pingSeenBy(st, view, p));
        break;
      case "scripts":
        // Key by key, as the scripts showed them (sim/scripts/shown.ts): of a soldier, by the groups it is known by here.
        out[key] = st.scripts
          ? scriptsFor(st.scripts, { soldierGroups: (id) => seen?.get(id) ?? 0, knowsEntity: (id) => things.has(id), team: spectator ? -1 : team, all: spectator })
          : from[key];
        break;
      default:
        out[key] = groups[key] === "public" ? from[key] : nothing(from[key]);
    }
  }
  // Everyone's row, beside the bodies it knows.
  out.roster = rosterIn(pass, ctx, view);
  return { state: out as unknown as SimState, looking: at };
}
