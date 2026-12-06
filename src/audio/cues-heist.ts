/**
 * Heist heard (docs/plan M14; the handler table is audio/cues.ts): what the heist's own events sound like.
 *
 * - `heist` — the alarm raised: a sharp sting, in the head (the siren is a loop: audio/siren.ts); its clock run out:
 *   two soft notes. A safe opened: its bolts, then its door. Loot taken up, put down, set down for good in a way out. A thief cuffed: the first
 *   bracelet as the guard starts, the second and the lock as he is caught. A guard taken down: the sap's thud. A door
 *   locked down by the alarm: its bolt thrown. The end: the win's notes or the loss's,
 *   by the side the local player is on.
 * - `alert` — a guard's alert changed: his handset is heard where he stands (a sound in the world, as his step is);
 *   and a low sting, in the head, when he has noticed something and the local player is whom he noticed or can see
 *   him — never for a guard out of sight who heard a noise: a sting says nothing of where anyone is, and nothing of
 *   a guard the player has no way to know of.
 * - `lamp` (after the switch's own click) — the lamps of its circuits tick as they go dark or catch, the nearest
 *   few; a fuse box's lever cuts a building's power: it winds down, or comes back.
 * - `noise` — a bag riding on a running back.
 *
 * What each thing sounds like is its sound look's (client/looks/heist/sounds.ts), by its definition's id.
 */
import { DOOR_LOOKS, SWITCH_LOOKS } from "../client/looks/fixture-looks";
import { LOOT_SOUNDS, SAFE_SOUNDS } from "../client/looks/heist/sounds";
import type { SimEventMap } from "../sim/events";
import { ALERT } from "../sim/guards/alert";
import { HEIST_PHASE, HEIST_SIDE } from "../sim/heist/types";
import { makeCue as cue, type Cue, type CueWorld, type LampSpot } from "./cue-table";

/** A circuit's lamps heard ticking as it goes dark or comes back: the nearest this many. */
export const LAMPS_HEARD = 3;
/** A safe's bolts are judged for walls from this height (m): its door's middle. */
const SAFE_Z = 0.6;
/** A handset hangs at a guard's shoulder (m). */
const RADIO_Z = 1.4;

/** A sting: in the head, the local player's own voice (nothing steals it). */
const inHead = (name: "sting" | "suspicion", variant: string, e: { x: number; y: number }): Cue => cue(name, e.x, e.y, { positional: false, local: true, variant });

export function heistCues(e: SimEventMap["heist"], w: CueWorld, out: Cue[]): void {
  const mine = e.by === w.localId || e.target === w.localId;
  switch (e.what) {
    case "phase":
      if (e.phase === HEIST_PHASE.Alarm) out.push(inHead("sting", "alarm", e));
      else if (e.phase === HEIST_PHASE.Caution) out.push(inHead("sting", "caution", e));
      return;
    case "safe": {
      const sound = SAFE_SOUNDS[e.note];
      if (!sound) return;
      out.push(cue("safe", e.x, e.y, { z: SAFE_Z, variant: "bolts", echo: true, local: mine, source: e.by }));
      out.push(cue("safe", e.x, e.y, { z: SAFE_Z, variant: "door", delay: sound.door, local: mine, source: e.by }));
      return;
    }
    case "loot":
      if (LOOT_SOUNDS[e.note]) out.push(cue("loot", e.x, e.y, { z: 0.5, variant: "take", local: mine, source: e.by }));
      return;
    case "lootDropped":
      // (Its note says why it was put down; what it is, the thing itself says.)
      if (LOOT_SOUNDS[w.defOf?.(e.entityId) ?? ""]) out.push(cue("loot", e.x, e.y, { variant: "drop", surface: w.floorSurface(e.x, e.y), local: mine, source: e.by }));
      return;
    case "secured":
      // Loot carried out: set down in the way out, for good.
      if (LOOT_SOUNDS[e.note]) out.push(cue("loot", e.x, e.y, { variant: "drop", surface: w.floorSurface(e.x, e.y), local: mine, source: e.by }));
      return;
    case "cuffing":
      out.push(cue("cuffs", e.x, e.y, { z: 0.6, variant: "ratchet", local: mine, source: e.by }));
      return;
    case "caught":
      out.push(cue("cuffs", e.x, e.y, { z: 0.6, variant: "lock", local: mine, source: e.by }));
      return;
    case "takedown":
      // A sap's blow: a dull thud on the back of the head.
      out.push(cue("bodyHit", e.x, e.y, { z: 1.4, weapon: "baton", amount: 30, local: mine, source: e.by }));
      return;
    case "freed":
      out.push(cue("cuffs", e.x, e.y, { z: 0.6, variant: "release", local: mine, source: e.by }));
      return;
    case "lockdown": {
      // The alarm locks a door: its bolt thrown, in what it is made of.
      const look = DOOR_LOOKS.find(w.defOf?.(e.entityId) ?? "");
      if (look) out.push(cue("door", e.x, e.y, { z: 1, variant: "unlock", surface: look.sound === "steel" ? "metal" : "wood" }));
      return;
    }
    case "window":
      // Breakable window shattered: crisp glass burst carrying across the yard.
      out.push(cue("build", e.x, e.y, { z: 1.1, variant: "glass", gain: 1.4, echo: true, local: mine, source: e.by }));
      return;
    case "police":
      // The police called: the alarm's own sting says it. Come, the loss's notes are the `lost` that follows.
      return;
    case "won":
    case "lost": {
      // The thieves' win is the guards' loss: the notes are the local player's side's.
      const thief = (w.teamOf?.(w.localId) ?? HEIST_SIDE.Thieves) === HEIST_SIDE.Thieves;
      out.push(inHead("sting", (e.what === "won") === thief ? "win" : "lose", e));
      return;
    }
  }
}

export function alertCues(e: SimEventMap["alert"], w: CueWorld, out: Cue[]): void {
  const at = w.soldierAt(e.soldierId);
  if (!at) return;
  const radio = (variant: string): Cue => cue("radio", at.x, at.y, { z: RADIO_Z, variant, source: e.soldierId });
  if (e.level >= ALERT.Alarmed) {
    out.push(radio("alarm"));
    return;
  }
  if (e.level <= ALERT.Calm) {
    out.push(radio("clear"));
    return;
  }
  // Wary again after an alarm (its clock ran out): no word of his, no sting — the mode's own notes say it.
  if (e.was > e.level) return;
  out.push(radio("query"));
  if (e.target === w.localId || w.seesSoldier?.(e.soldierId)) out.push(inHead("suspicion", e.why, at));
}

const byDistance = (from: { x: number; y: number }) => (a: LampSpot, b: LampSpot): number => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y);

/** After the switch's click: its lamps tick as they go dark or catch (the nearest few); a breaker's lever takes the power with it. */
export function lampCues(e: SimEventMap["lamp"], w: CueWorld, out: Cue[]): void {
  if (e.count <= 0) return;
  const local = e.soldierId === w.localId;
  if (SWITCH_LOOKS.find(e.def)?.sound === "breaker") out.push(cue("power", e.x, e.y, { z: e.z, variant: e.on ? "up" : "down", echo: true, local }));
  // Those that are now as the switch left them (a lamp both switched off and cut stays dark when one is undone).
  const lamps = (w.lampsOn?.(e.circuit) ?? []).filter((l) => l.lit === e.on);
  const ear = w.soldierAt(w.localId) ?? e;
  [...lamps].sort(byDistance(ear)).slice(0, LAMPS_HEARD).forEach((l, i) => out.push(cue("lamp", l.x, l.y, { z: l.z, variant: e.on ? "on" : "off", delay: i * 0.03 })));
}

/** A noise that is a bag on a running back (its definition's sound look). */
export function noiseCues(e: SimEventMap["noise"], w: CueWorld, out: Cue[]): void {
  const sound = LOOT_SOUNDS[e.source];
  if (sound) out.push(cue("loot", e.x, e.y, { z: 1, variant: "jangle", gain: sound.jangle, local: e.by === w.localId, source: e.by }));
}
