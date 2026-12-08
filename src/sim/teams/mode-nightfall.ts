/**
 * Nightfall: survive until dawn. One night is one match (sim/nightfall/types.ts; its rules the modules there, its
 * numbers content/nightfall.ts).
 *
 * - **Sides** (by team index): team 0 the survivors, team 1 the Hollow, hostile to each other.
 * - **The night falls and passes**: its environment opens at dusk (19:30) and the hour runs forward to dawn (05:30)
 *   over the night's length (`timeLimit`: 7 minutes), the moon dimming toward the middle — the world darkens through
 *   the day's own machinery, and the dark rules follow (sim/nightfall/night.ts).
 * - **Survivors** carry a sidearm, one long gun of a short list, a knife, one flare and their flashlights, no armour,
 *   no more ammunition than they carry; whatever lies on the map is theirs to take. They win if any of them is alive
 *   at dawn.
 * - **The Hollow wake** at the first minute's end: one survivor in eight (at least one) turns where it stands, by the
 *   dice. The Hollow are fast, tough, clawed, see in the dark, carry no light and take nothing up; strong light slows
 *   them, a flare's sears them, the dark mends them (sim/nightfall/light.ts). A survivor who falls rises Hollow where
 *   it fell a few seconds later; a Hollow that falls comes back at the dark edge after a wait (sim/nightfall/turning.ts,
 *   spawns.ts). They win when no survivor is left.
 * - **The world plays along**: the map's lamps on their circuits and its fuse box work for everyone.
 * - **Who comes in**: before the Hollow wake, a survivor; after, Hollow (`seat`, `onJoin`). No sandbox tools.
 * - **What each may know**: where a fallen survivor will rise is not everyone's (sim/nightfall/secrets.ts); the rest of
 *   the night's state is.
 * - **The bots** think with the night's brain (sim/nightfall/bots/): the soldier brain with each side's plan over it.
 * - **Options**: the content's NIGHTFALL_OPTIONS (the night's length, the wake, the hours, the moon, the waits, the
 *   share that turns, the pause before the next night).
 */
import { HOLLOW_KIT, NIGHTFALL_GUNS, NIGHTFALL_OPTIONS, NIGHTFALL_TEAMS, SURVIVOR_KIT } from "../content/nightfall";
import type { SimContext } from "../context";
import type { LoadoutEntry } from "../items/inventory";
import { NIGHTFALL_BRAIN_ID } from "../nightfall/bots/types";
import { stepHollowLight } from "../nightfall/light";
import { stepNight } from "../nightfall/night";
import { count, nextNight, stepResult } from "../nightfall/result";
import { nightfallFor } from "../nightfall/secrets";
import { darkEdge, placeNear } from "../nightfall/spawns";
import { announce, hollowAwake, isHollow, isSurvivor, nightOn } from "../nightfall/state";
import { bringBack, fell, joined, ration, wake, waitingOf } from "../nightfall/turning";
import { NIGHTFALL_MODE, NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, type NightfallState } from "../nightfall/types";
import { spawnInTurn, type SpawnSpot } from "../respawn";
import type { Soldier } from "../state";
import { flingGun, scoreEnemyKill } from "./mode-sandbox";
import type { GameModeDef, ModeOptions } from "./mode-registry";

/** A knob of the night: the options' over NIGHTFALL_OPTIONS. */
const knob = (o: ModeOptions, k: keyof typeof NIGHTFALL_OPTIONS): number => {
  const v = o[k];
  return typeof v === "number" && Number.isFinite(v) ? v : NIGHTFALL_OPTIONS[k];
};

/** A night as it begins: dusk, nobody turned, nobody waiting; the hour and the moon written. */
export function startNight(ctx: SimContext, o: ModeOptions, night = 1): NightfallState {
  const st: NightfallState = {
    phase: NIGHTFALL_PHASE.Evening,
    night,
    startedAt: ctx.state.time,
    endedAt: -1,
    length: Math.max(1, knob(o, "timeLimit")),
    wakeAfter: Math.max(0, knob(o, "wakeAfter")),
    duskHour: knob(o, "duskHour"),
    dawnHour: knob(o, "dawnHour"),
    moonEdge: knob(o, "moonEdge"),
    moonMiddle: knob(o, "moonMiddle"),
    riseAfter: Math.max(0, knob(o, "riseAfter")),
    hollowBack: Math.max(0, knob(o, "hollowBack")),
    wakeShare: Math.min(1, Math.max(0, knob(o, "wakeShare"))),
    intermission: Math.max(0, knob(o, "intermission")),
    ammo: Math.min(1, Math.max(0, knob(o, "ammo"))),
    result: NIGHTFALL_RESULT.Playing,
    winner: -1,
    turns: [],
    waiting: [],
    dawnSurvivors: [],
    survivors: 0,
    hollow: 0,
  };
  stepNight(ctx, st);
  return st;
}

/** The night's knobs as `st` holds them: what the next night begins with. */
const knobsOf = (st: Readonly<NightfallState>): ModeOptions => ({
  timeLimit: st.length,
  wakeAfter: st.wakeAfter,
  duskHour: st.duskHour,
  dawnHour: st.dawnHour,
  moonEdge: st.moonEdge,
  moonMiddle: st.moonMiddle,
  riseAfter: st.riseAfter,
  hollowBack: st.hollowBack,
  wakeShare: st.wakeShare,
  intermission: st.intermission,
  ammo: st.ammo,
});

/** The long gun a survivor carries: the one it asked for when it is one of the night's, else the list's in turn. */
function gunOf(s: Soldier): string {
  if (s.spawnPrimary !== null && NIGHTFALL_GUNS.includes(s.spawnPrimary)) return s.spawnPrimary;
  return NIGHTFALL_GUNS[s.id % NIGHTFALL_GUNS.length]!;
}

/** What a soldier carries: a survivor its gun and kit, a Hollow its claws. */
function loadoutOf(s: Soldier): readonly LoadoutEntry[] {
  if (isHollow(s)) return HOLLOW_KIT;
  return [gunOf(s), ...SURVIVOR_KIT].map((item) => ({ item }));
}

/** Where a soldier is put (sim/nightfall/spawns.ts): a risen survivor where it fell, a Hollow at the dark edge, a survivor at the spawns. */
function spawnOf(ctx: SimContext, s: Soldier, st: NightfallState, joining: boolean): SpawnSpot | null {
  const w = joining ? undefined : waitingOf(st, s.id);
  if (w?.rise) return placeNear(ctx, s, w.x, w.y, w.angle);
  if (isHollow(s)) return darkEdge(ctx, s, joining);
  return spawnInTurn(ctx, s, joining);
}

/** The night's tick: the clock, the wake, those whose wait is over, light and dark on the Hollow, the counts, the end. */
function tickNight(ctx: SimContext, st: NightfallState): void {
  if (!nightOn(st)) {
    if (st.intermission > 0 && ctx.state.time - st.endedAt >= st.intermission) nextNight(ctx, st, startNight(ctx, knobsOf(st)));
    return;
  }
  stepNight(ctx, st);
  if (st.phase === NIGHTFALL_PHASE.Evening && ctx.state.time - st.startedAt >= st.wakeAfter) {
    const n = wake(ctx, st);
    st.phase = NIGHTFALL_PHASE.Night;
    announce(ctx, "wake", { value: n });
  }
  bringBack(ctx, st);
  stepHollowLight(ctx);
  count(ctx, st);
  stepResult(ctx, st);
}

export const NIGHTFALL: GameModeDef<NightfallState> = {
  id: NIGHTFALL_MODE,
  name: "Nightfall",
  teams: NIGHTFALL_TEAMS,
  // No armour, no more rounds than are carried, nobody protected where it stands up.
  rules: { infiniteAmmo: false, spawnProtection: 0, armour: false },
  options: NIGHTFALL_OPTIONS,
  env: { hour: NIGHTFALL_OPTIONS.duskHour, moonlight: NIGHTFALL_OPTIONS.moonEdge, moves: true },
  // Seven survivors with the player; the Hollow are made by the night.
  bots: [7, 0],
  map: "depot",
  setup: (ctx, options) => startNight(ctx, options),
  loadout: (_ctx, s) => loadoutOf(s),
  spawnAt: (ctx, s, st, joining) => spawnOf(ctx, s, st, joining),
  // Nobody comes back by the clock: the night brings them back (sim/nightfall/turning.ts `bringBack`).
  respawnDelay: () => null,
  onKill: (ctx, victim, info, st, assist) => {
    if (!nightOn(st)) return;
    scoreEnemyKill(ctx, victim, info, assist);
    fell(ctx, st, victim, info.attackerId, info.angle);
  },
  // A survivor's gun falls with it; a Hollow's claws are its own.
  onDeath: (ctx, victim, info) => {
    if (isSurvivor(victim)) flingGun(ctx, victim, info);
  },
  frozen: (_ctx, st) => !nightOn(st),
  tick: (ctx, st) => tickNight(ctx, st),
  // Hollow that are in the night from its start (a match's own) stand where they are put until the Hollow wake.
  thinks: (_ctx, s, st) => !isHollow(s) || hollowAwake(st),
  brain: () => NIGHTFALL_BRAIN_ID,
  project: (st, viewer) => nightfallFor(st, viewer),
  tools: false,
  link: true,
  // A player away: a bot keeps its place and hands it back; gone, the bot has it for good.
  away: "bot",
  gone: "bot",
  // One who comes into a night under way is Hollow at once, at the dark edge (and on a server, seated with them).
  onJoin: (ctx, s, st) => {
    if (nightOn(st) && hollowAwake(st)) joined(ctx, st, s);
    else ration(st, s);
  },
  seat: (_ctx, st) => (nightOn(st) && hollowAwake(st) ? NIGHTFALL_SIDE.Hollow : NIGHTFALL_SIDE.Survivors),
  home: (st, s) => (st.turns.some((t) => t.id === s.id) ? NIGHTFALL_SIDE.Survivors : s.team),
};
