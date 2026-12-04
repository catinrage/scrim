/**
 * Decoys (the `decoy` entity kind; docs/plan/milestones/arcana.md "a decoy entity that emits sound events on a
 * script"): a thing that lies somewhere and makes the sounds of someone who is not there.
 *
 * A decoy plays its definition's script (`DecoyDef`: sim/decoys/types.ts) — running footsteps, bursts of a gun,
 * that gun's reload, rests — round and round for its `life`, as a phantom would make them: one soldier who runs to
 * and fro along a line past the decoy (the longest open floor through it, within its range; never into a wall),
 * stops, fires where he stands, reloads, runs on. Each sound is a `sound` event (sim/sounds.ts): exactly what an
 * ear gets of the real thing it cannot see — so the bots' ears, the HUD's rings and the audio take it through the
 * code that takes a real shot, step or reload, the hearing rule cuts it by walls and doors as it cuts those, and a
 * bot that hears it goes to look: a place heard, never a target.
 *
 * - **The gun** is its owner's own (`gunOf`: the first gun it carries, in the mode it is in), heard as that gun is —
 *   through its suppressor if it wears one —, at that gun's rate and with that gun's reload. No gun: its shots and
 *   reloads are silence.
 * - **Whose it is**: the sounds are put down to its owner, so its owner's enemies hear them and its friends' bots
 *   do not stir. Its owner's side is told which sounds are its own (`decoy` "sound", just before each `sound`: a
 *   side's event, as a ping is); nobody else is told anything.
 * - **What shows of it**: where it lies and what left it there (`item`: its look). What it plays and where it is in
 *   that is the server's alone (sim/field-groups.ts).
 *
 * `startDecoy` is its one factory: a projectile's `decoy` payload calls it (sim/projectiles/payloads.ts), and
 * whatever else may leave one — a building — calls it with its own definition; `stopDecoy` ends one early.
 * Deterministic: its rhythm's small unevenness is a hash of its id and the beat (no dice: nothing here draws).
 */
import { hash2 } from "../../core/rng";
import * as smath from "../../core/smath";
import { ITEMS } from "../content";
import type { SimContext, SimRead } from "../context";
import type { ItemInstance } from "../items/inventory";
import { fireOf } from "../items/modes";
import { MAG_STAGES, reloadOf, SHELL_PUMP, SHELL_START } from "../items/reload";
import type { ItemDef, ItemId } from "../items/types";
import { MOVE } from "../soldiers";
import { SOUND_OF, type HeardSound } from "../sounds";
import { AIM_HEIGHT, TICK_DT } from "../types";
import { PHASE, type EntityKindDef } from "../world/entity";
import { MUZZLE_DISTANCE } from "../items/wielder";
import type { DecoyBeat, DecoyDef, DecoyEntity } from "./types";
import type { KnownSoldier } from "../known";

export type { DecoyBeat, DecoyDef, DecoyEntity } from "./types";

export const DECOY = {
  /** Lines through it that are tried for its phantom's run (evenly round the half turn), and the step they are felt out by (m). */
  lines: 8,
  feel: 0.25,
  /** A gun fired a press at a time is fired this much slower than its fastest (a hand's rhythm, not a machine's). */
  tap: 1.6,
  /** How uneven its rhythm is: each gap this share longer or shorter at the most. */
  uneven: 0.12,
  /** Shells a tube is fed in a reload it fakes, at the most. */
  shells: 4,
  /** The pace of a phantom with no gun to carry (m/s). */
  pace: 4.9,
} as const;

/** What starts a decoy: where, whose, what left it (its look), what it plays — and the gun it sounds as, when its owner is not the one to ask. */
export interface DecoyStart {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly owner: number;
  readonly team: number;
  readonly item: ItemId;
  readonly def: DecoyDef;
  /** The gun it sounds as and its mode (absent: its owner's own, `gunOf`). */
  readonly gun?: { readonly item: ItemId; readonly mode: number } | null;
}

export const DECOY_KIND: EntityKindDef<DecoyEntity> = {
  id: "decoy",
  phase: PHASE.Deployed,
  layers: 0,
  extent: () => 0,
  interpolate: false,
  roundScoped: true,
  step: stepDecoy,
  clear: (ctx, e) => stopDecoy(ctx, e, "round"),
};

/** Does `def` fire rounds a `shot` at a time, each heard for itself (not a spinning gun's stream, which is a roar)? */
const isGun = (def: ItemDef, it: Pick<ItemInstance, "mode">): boolean => fireOf(def, it)?.kind === "hitscan" && def.spin === undefined;

/** The gun soldier `s` carries that a decoy of its would sound as: the first in its inventory's order (null: it carries none). */
export function gunOf(s: Readonly<Pick<KnownSoldier, "items">>): { item: ItemId; mode: number } | null {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    if (isGun(def, it)) return { item: def.id, mode: def.modes ? it.mode : -1 };
  }
  return null;
}

/** How far the floor is open from (x, y) along (ux, uy), up to `range` m (felt out a little at a time: nothing stands in the way). */
function clear(ctx: Pick<SimRead, "map">, x: number, y: number, ux: number, uy: number, range: number): number {
  let d = 0;
  while (d + DECOY.feel <= range) {
    const tx = Math.floor(x + ux * (d + DECOY.feel));
    const ty = Math.floor(y + uy * (d + DECOY.feel));
    if (!ctx.map.inBounds(tx, ty) || ctx.map.heightAt(tx, ty) > 0) break;
    d += DECOY.feel;
  }
  return d;
}

/** A decoy starts at `at`: its entity (its one factory), its phantom's line chosen, its owner's side told (`decoy` "start"). */
export function startDecoy(ctx: SimContext, at: DecoyStart): DecoyEntity {
  const def = at.def;
  // (Its owner off the roster itself: the world's index of the soldiers is the tick's, and a decoy may be left between two.)
  const owner = ctx.state.soldiers.find((o) => o.id === at.owner);
  const gun = at.gun === undefined ? (owner ? gunOf(owner) : null) : at.gun;
  const id = ctx.state.nextId;
  // The line its phantom runs along: of DECOY.lines through it, the one with the most open floor (the first of the
  // longest: which is tried first turns with its id, so two decoys in one yard do not run the same way).
  let axis = 0;
  let lo = 0;
  let hi = 0;
  const turn = hash2(id, 0x5e, 0xdec0) * Math.PI;
  for (let i = 0; i < DECOY.lines; i++) {
    const a = turn + (i * Math.PI) / DECOY.lines;
    const ux = smath.cos(a);
    const uy = smath.sin(a);
    const fore = clear(ctx, at.x, at.y, ux, uy, def.range);
    const back = clear(ctx, at.x, at.y, -ux, -uy, def.range);
    if (fore + back > hi - lo) {
      axis = a;
      lo = -back;
      hi = fore;
    }
  }
  const speed = gun ? ITEMS.get(gun.item).runSpeed : DECOY.pace;
  const e = ctx.world.spawn(DECOY_KIND, {
    x: at.x,
    y: at.y,
    z: at.z,
    vx: 0,
    vy: 0,
    vz: 0,
    angle: hash2(id, 0x11, 0xdec0) * Math.PI * 2,
    owner: at.owner,
    team: at.team,
    item: at.item,
    age: 0,
    life: def.life,
    script: def.script.map((b) => ({ ...b })),
    beat: -1,
    left: 0,
    wait: def.delay,
    gun: gun?.item ?? "",
    mode: gun?.mode ?? -1,
    speed,
    axis,
    lo,
    hi,
    at: 0,
    way: 1,
    foot: 0,
  });
  ctx.emit("decoy", { entityId: e.id, ownerId: e.owner, team: e.team, item: e.item, what: "start", x: e.x, y: e.y, z: e.z, time: e.life });
  return e;
}

/** Decoy `e` falls silent now (`reason`: its `entityEnd`'s): its owner's side told (`decoy` "end"), then it is gone. */
export function stopDecoy(ctx: SimContext, e: DecoyEntity, reason: string): void {
  ctx.emit("decoy", { entityId: e.id, ownerId: e.owner, team: e.team, item: e.item, what: "end", x: e.x, y: e.y, z: e.z, time: 0 });
  ctx.world.remove(e, reason);
}

/** The audible stages of the reload of `def`, each with the seconds from it to the next (the last: to the reload's end). */
export function reloadBeats(def: ItemDef): (readonly [string, number])[] {
  const reload = reloadOf(def);
  if (reload.kind === "mag") return (reload.stages ?? MAG_STAGES).map(([stage, share]) => [stage, share * reload.time] as const);
  if (reload.kind !== "shell") return [];
  const shells = Math.max(1, Math.min(DECOY.shells, def.ammo?.magazine ?? 1));
  const out: (readonly [string, number])[] = [["start", (reload.start ?? SHELL_START) + reload.perShell]];
  for (let i = 0; i < shells; i++) out.push(["shell", i < shells - 1 ? reload.perShell : 0]);
  out.push(["bolt", reload.pump ?? SHELL_PUMP]);
  return out;
}

/** Is the gun `def` in `mode` fired with its trigger held down (its rounds come at its own exact rate)? */
function heldDown(def: ItemDef, mode: number): boolean {
  const fire = fireOf(def, mode >= 0 ? { mode } : null);
  return fire !== undefined && "trigger" in fire && fire.trigger.press === "hold";
}

/** The seconds between two rounds of the gun `def` in `mode`, as a hand fires it: its cycle; a press at a time, slower. */
export function shotGap(def: ItemDef, mode: number): number {
  const fire = fireOf(def, mode >= 0 ? { mode } : null);
  if (!fire || !("trigger" in fire)) return 0;
  return (60 / fire.trigger.rpm) * (heldDown(def, mode) ? 1 : DECOY.tap);
}

/** A gap of about `s` seconds for beat `n` of decoy `e`: uneven by a hash of the two, never by the dice. */
const uneven = (e: Readonly<DecoyEntity>, n: number, s: number): number => s * (1 + (hash2(e.id, n, 0x7a11) * 2 - 1) * DECOY.uneven);

/** The gun decoy `e` sounds as (undefined: none). */
const gunDef = (e: Readonly<DecoyEntity>): ItemDef | undefined => (e.gun === "" ? undefined : ITEMS.find(e.gun));

/** What is left to do of `beat` as decoy `e` comes to it: steps to run, rounds to fire, stages to work; 0 for a rest (or a beat it cannot play). */
function countOf(e: Readonly<DecoyEntity>, beat: DecoyBeat): number {
  const gun = gunDef(e);
  switch (beat.kind) {
    case "steps":
      return Math.max(1, Math.round((beat.time * e.speed) / MOVE.stride));
    case "shots": {
      const gap = gun ? shotGap(gun, e.mode) : 0;
      return gap > 0 ? Math.max(1, Math.min(beat.count, 1 + Math.floor(beat.time / gap))) : 0;
    }
    case "reload":
      return gun ? reloadBeats(gun).length : 0;
    case "rest":
      return 0;
  }
}

/** How long a beat `e` cannot play (or a rest) is silent for (s). */
function restOf(_e: Readonly<DecoyEntity>, beat: DecoyBeat): number {
  if (beat.kind === "rest" || beat.kind === "shots") return beat.time;
  if (beat.kind === "reload") return 1.5;
  return 0;
}

/** One sound of decoy `e`: its owner's side told it is its own (`decoy`), then the sound itself (`sound`). */
function sound(ctx: SimContext, e: DecoyEntity, s: Omit<HeardSound, "by">): void {
  ctx.emit("decoy", { entityId: e.id, ownerId: e.owner, team: e.team, item: e.item, what: "sound", x: s.x, y: s.y, z: s.z, time: 0 });
  ctx.emit("sound", { ...s, by: e.owner });
}

/** Where the phantom of `e` stands (into `out`). */
function phantom(e: Readonly<DecoyEntity>, out: { x: number; y: number }): void {
  out.x = e.x + smath.cos(e.axis) * e.at;
  out.y = e.y + smath.sin(e.axis) * e.at;
}

const spot = { x: 0, y: 0 };

/** The next sound of the beat `e` is in; its `wait` set to the gap after it. */
function play(ctx: SimContext, e: DecoyEntity, beat: DecoyBeat): void {
  const n = e.beat * 64 + e.left;
  const gun = gunDef(e);
  if (beat.kind === "steps") {
    // A stride on along its line; at the end of the open floor it turns back.
    const next = e.at + e.way * MOVE.stride;
    if (next > e.hi || next < e.lo) e.way = -e.way;
    e.at = Math.max(e.lo, Math.min(e.hi, e.at + e.way * MOVE.stride));
    phantom(e, spot);
    sound(ctx, e, { of: SOUND_OF.Step, x: spot.x, y: spot.y, z: 0, foot: e.foot, surface: ctx.map.floorSurface(Math.floor(spot.x), Math.floor(spot.y)), speed: e.speed });
    e.foot = e.foot === 0 ? 1 : 0;
    e.wait += uneven(e, n, MOVE.stride / e.speed);
  } else if (beat.kind === "shots" && gun) {
    // From where it stands, the way it was going: its muzzle a hand's reach ahead at the chest's height.
    // (Pulled in to where it stands when a wall is nearer than that, as a gun's muzzle is.)
    phantom(e, spot);
    const aim = e.way > 0 ? e.axis : e.axis + Math.PI;
    const ux = smath.cos(aim);
    const uy = smath.sin(aim);
    const reach = clear(ctx, spot.x, spot.y, ux, uy, MUZZLE_DISTANCE + DECOY.feel) >= MUZZLE_DISTANCE ? MUZZLE_DISTANCE : 0;
    sound(ctx, e, { of: SOUND_OF.Shot, x: spot.x + ux * reach, y: spot.y + uy * reach, z: AIM_HEIGHT, item: gun.id, ...(e.mode >= 0 ? { mode: e.mode } : {}), angle: aim });
    // (A held trigger keeps its exact rate; a press at a time is a hand's.)
    e.wait += heldDown(gun, e.mode) ? shotGap(gun, e.mode) : uneven(e, n, shotGap(gun, e.mode));
  } else if (beat.kind === "reload" && gun) {
    const stages = reloadBeats(gun);
    const [stage, gap] = stages[stages.length - e.left] ?? ["bolt", 0];
    phantom(e, spot);
    sound(ctx, e, { of: SOUND_OF.Reload, x: spot.x, y: spot.y, z: 0, item: gun.id, stage });
    e.wait += gap;
  }
  e.left--;
}

/** One tick of a decoy: it ages, and when its wait is over plays the next sound of its beat — or comes to its next beat. */
function stepDecoy(ctx: SimContext, e: DecoyEntity): void {
  e.age += TICK_DT;
  if (e.age >= e.life) {
    stopDecoy(ctx, e, "spent");
    return;
  }
  e.wait -= TICK_DT;
  // (A wait may run out on a beat with nothing left, and the next may be a rest: at most a beat or two a tick.)
  for (let guard = 0; e.wait <= 1e-9 && e.script.length > 0 && guard <= e.script.length; guard++) {
    if (e.left <= 0) {
      e.beat = (e.beat + 1) % e.script.length;
      const beat = e.script[e.beat]!;
      e.left = countOf(e, beat);
      if (e.left <= 0) e.wait += Math.max(TICK_DT, restOf(e, beat));
      continue;
    }
    play(ctx, e, e.script[e.beat]!);
  }
}
