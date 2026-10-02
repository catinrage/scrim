/**
 * The events a player may get (docs/plan principle 6; M7): a tick's events judged one by one against the player's
 * view, each by its type's rule (sim/interest/event-classes.ts), and the events the filter makes of its own.
 *
 * Each of the tick's events comes out, for one player, as:
 * - **itself**, whole — it is everyone's, its side's, its own or a friend's, or the player perceives where it
 *   happened (a field its side alone may know veiled: a rule's `veil`; and, seen by its place alone, naming nobody
 *   the player does not know: a spark on a wall is seen, who fired the round is not);
 * - a **`sound`** — the player does not see it and its sound reaches the player's ear: the event's fields as the ear
 *   knows them, from where it was made;
 * - a **`kill`** — a death it does not see: the kill feed's row and no place;
 * - **nothing**.
 * A round's line seen only in part is cut to the part seen (a `bullet` whose muzzle is out of sight starts where it
 * comes into view, and names no shooter the player does not know).
 *
 * And the filter's own, by what the player's replica holds from this tick on (sim/interest/knowledge.ts):
 * - **`entity`** for every thing that came into it — first, before anything is said of the thing — and
 *   **`entityEnd`** for every one that went out of it: the world's own `entityEnd`, with its reason, when the thing
 *   truly ended in the player's sight; else one saying "unseen" (it is still there, out of sight) or "gone" (it ended
 *   unseen, and the player sees the empty place only now) — with its `areaEnd` and `smokeEnd` when it was an area;
 * - **`tile`** for every tile learnt: the world's own when it changed in sight this tick, else one marked `late`.
 *
 * Judged once the tick is whole, by the state the tick left: a soldier that has left the game, or a thing that is no
 * more, has no body to be seen by — such an event is seen by the place it names, or not at all.
 *
 * Pure but for `out`: nothing of the sim or the knowledge is written.
 */
import * as smath from "../../core/smath";
import { AREA } from "../areas/area";
import type { AreaEntity } from "../areas/types";
import { AREAS } from "../content";
import type { SimRead } from "../context";
import type { SimEventMap, SimEventType } from "../events";
import { hearsAt } from "../perception/hearing";
import { viewReaches, viewSeesPoint } from "../perception/player";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import type { Entity } from "../world/entity";
import { ruleOf, type EventClass, type EventRule, type Spot } from "./event-classes";
import { entityPerceived, type Looking } from "./kinds";
import type { Ear, Knowledge } from "./knowledge";

/**
 * An event as a server holds it and a link carries it: its type, the tick it happened in and its number within that
 * tick (its stamp: core/events.ts `EventStamp`), and its fields as they were emitted.
 */
export interface TickEvent<K extends SimEventType = SimEventType> {
  readonly type: K;
  readonly tick: number;
  readonly seq: number;
  readonly payload: SimEventMap[K];
}

/** What the player's replica held before this tick's state: its soldiers, and its entities with their kinds. */
export interface Held {
  readonly soldiers: ReadonlySet<number>;
  readonly entities: ReadonlyMap<number, string>;
}

/** Why a thing left a player's replica without ending in its sight: it is still there, unseen; or it ended unseen. */
export const LEFT = { unseen: "unseen", gone: "gone" } as const;

/** How many points of a line are looked at, at most, and how far apart (m). */
const LINE = { most: 12, every: 2 } as const;

type Payload = Record<string, unknown>;

const spot: Spot = { x: 0, y: 0, z: 0 };
const spotB: Spot = { x: 0, y: 0, z: 0 };

function soldierOf(ctx: SimRead, id: number): Soldier | undefined {
  if (id < 0) return undefined;
  for (const s of ctx.state.soldiers) if (s.id === id) return s;
  return undefined;
}

/** Is the event the player's own, or a friend's: one of the soldiers it is about is itself, or on its side? */
function ours(at: Looking, ids: readonly number[] | undefined): boolean {
  if (!ids) return false;
  const { ctx, view } = at;
  for (const id of ids) {
    if (id < 0) continue;
    if (id === view.id) return true;
    const s = soldierOf(ctx, id);
    if (s && view.id >= 0 && friendly(ctx.state, view, s)) return true;
  }
  return false;
}

/** The player sees the place: by the line to it, or — a bright thing — on its screen whatever stands between. */
function placeSeen(at: Looking, p: Readonly<Spot>, glow: number | undefined): boolean {
  if (viewSeesPoint(at.ctx, at.view, p.x, p.y, p.z)) return true;
  return glow !== undefined && viewReaches(at.ctx, at.view, p.x, p.y, 0);
}

/**
 * How far along the line a → b (0..1) the player first sees it, looking at its ends and at points between; -1: it
 * sees none of it.
 */
function lineSeen(at: Looking, a: Readonly<Spot>, b: Readonly<Spot>): number {
  const len = smath.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.min(LINE.most, Math.ceil(len / LINE.every)));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (viewSeesPoint(at.ctx, at.view, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)) return t;
  }
  return -1;
}

/** The thing the event happens to is in the player's sight now (its own or a friend's: always). */
function thingSeen(at: Looking, e: Readonly<Entity>): boolean {
  const { ctx, view } = at;
  if (view.id >= 0 && (e.owner === view.id || (e.team >= 0 && friendly(ctx.state, view, { id: e.owner, team: e.team })))) return true;
  return entityPerceived(at, e);
}

const SEEN = 1;
const PLACED = 2;

/**
 * Does the player see the event happen, by its rule (SEEN)? And where did it happen, for its sound — into `where`
 * (PLACED: it has a place)?
 *
 * What happens on a body or to a thing that is still there is seen with that body or thing — a soldier the player
 * knows by more than its ears, a thing in its sight (and one it may know: a hidden mine's click is not seen by
 * whoever has not found it). Anything else — and what happened to a thing that is no more — is seen by the place
 * the event names: a point, either of two, a line.
 */
function perceives(at: Looking, rule: EventRule<SimEventType>, e: SimEventMap[SimEventType], where: Spot): number {
  const { ctx } = at;
  let subject = false;
  let seen = false;
  let placed = false;
  if (rule.body) {
    const s = soldierOf(ctx, rule.body(e));
    if (s) {
      subject = true;
      seen = at.eyes.has(s.id);
      placed = set(where, s.x, s.y, 1);
    }
  }
  if (!subject && rule.thing) {
    const thing = ctx.world.get(rule.thing(e));
    if (thing) {
      subject = true;
      seen = thingSeen(at, thing);
      placed = set(where, thing.x, thing.y, thing.z + 0.5);
    }
  }
  if (rule.at) {
    // Where the event says it happened is where it sounds from.
    rule.at(e, spot);
    placed = set(where, spot.x, spot.y, spot.z);
    if (!subject) {
      seen = placeSeen(at, spot, rule.glow);
      if (!seen && rule.at2) {
        rule.at2(e, spotB);
        seen = placeSeen(at, spotB, rule.glow);
      }
    }
  } else if (rule.line) {
    rule.line(e, spot, spotB);
    if (!placed) placed = set(where, spot.x, spot.y, spot.z);
    if (!subject) seen = lineSeen(at, spot, spotB) >= 0;
  }
  return (seen ? SEEN : 0) | (placed ? PLACED : 0);
}

function set(out: Spot, x: number, y: number, z: number): true {
  out.x = x;
  out.y = y;
  out.z = z;
  return true;
}

/** The event's own fields as a hearer gets them: what the ear cannot know at rest. */
function hushed(rule: EventRule<SimEventType>, payload: Payload): Payload {
  const hush = typeof rule.hush === "function" ? rule.hush(payload as never) : rule.hush;
  return hush ? { ...payload, ...(hush as Payload) } : { ...payload };
}

/** Event `ev` as the player gets it whole: itself — or, where it holds what its side alone may know, a copy with that veiled from anyone else. */
function whole(at: Looking, rule: EventRule<SimEventType>, ev: TickEvent): TickEvent {
  const veil = rule.veil?.(ev.payload as never);
  if (!veil) return ev;
  const { ctx, view } = at;
  if (view.id < 0 || friendly(ctx.state, view, { id: -1, team: veil.side })) return ev;
  return { type: ev.type, tick: ev.tick, seq: ev.seq, payload: { ...ev.payload, ...veil.fields } as SimEventMap[SimEventType] };
}

const make = <K extends SimEventType>(type: K, payload: SimEventMap[K], tick: number, seq: number): TickEvent => ({ type, tick, seq, payload });

/**
 * Event `ev`, seen where it happened by a player it is not about: whole, but whoever — and whatever — it names that
 * the player does not know is nobody (a spark on a wall is seen; who fired the round is not). The names are the ones
 * a hearer never learns (`hush`: those it sets to nobody).
 */
function seenAs(at: Looking, before: Held, k: Readonly<Knowledge>, rule: EventRule<SimEventType>, ev: TickEvent): TickEvent {
  const hush = rule.hush;
  if (!hush || typeof hush === "function") return whole(at, rule, ev);
  const payload = ev.payload as unknown as Payload;
  let blank: Payload | null = null;
  for (const key in hush) {
    if ((hush as Payload)[key] !== -1) continue;
    const id = payload[key];
    if (typeof id !== "number" || id < 0 || at.soldiers.has(id) || k.entities.has(id) || before.entities.has(id)) continue;
    (blank ??= {})[key] = -1;
  }
  const seen = whole(at, rule, ev);
  return blank ? { type: ev.type, tick: ev.tick, seq: ev.seq, payload: { ...seen.payload, ...blank } as SimEventMap[SimEventType] } : seen;
}

/**
 * The events of this tick the player may get, in the order they happened, and the filter's own (see the file's
 * comment), into `out`. `before`: what its replica held; `k`: what it holds now (`stateFor` has run); `things`: the
 * entities of the state made for it. An event that comes whole is the very one given (never written to).
 */
export function eventsFor(at: Looking, ear: Readonly<Ear> | null, before: Held, k: Readonly<Knowledge>, things: readonly Entity[], events: readonly TickEvent[], out: TickEvent[] = []): TickEvent[] {
  out.length = 0;
  const { ctx, view } = at;
  const tick = ctx.state.tick;
  const now = k.entities;
  // What came into its replica: said first.
  let lead = -1;
  for (const e of things) {
    if (before.entities.has(e.id)) continue;
    out.push(make("entity", { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, owner: e.owner }, tick, lead--));
  }
  const ended = new Set<number>();
  const told = new Set<number>();
  const w = ctx.map.w;
  let last = -1;
  const where: Spot = { x: 0, y: 0, z: 0 };
  for (const ev of events) {
    if (ev.seq > last) last = ev.seq;
    const rule = ruleOf(ev.type);
    const payload = ev.payload as never;
    const to: EventClass = typeof rule.to === "function" ? rule.to(payload) : rule.to;
    if (to === "server") {
      // The world's own word of a thing leaving, or a tile changing, when the player's replica learnt it this tick.
      const id = leaver(ev);
      if (id >= 0) {
        if (before.entities.has(id) && !now.has(id)) {
          out.push(ev);
          ended.add(id);
        }
      } else if (ev.type === "tile") {
        const e = ev.payload as SimEventMap["tile"];
        const i = e.ty * w + e.tx;
        if (k.news.includes(i)) {
          out.push(ev);
          told.add(i);
        }
      }
      continue;
    }
    if (to === "public" || view.id < 0) {
      out.push(whole(at, rule, ev));
      continue;
    }
    const of = rule.of?.(payload);
    if (to === "owner") {
      if (of?.includes(view.id)) out.push(ev);
      continue;
    }
    if (to === "team") {
      const side = rule.side?.(payload);
      if ((side && friendly(ctx.state, view, side)) || of?.includes(view.id)) out.push(whole(at, rule, ev));
      continue;
    }
    // Seen, or heard.
    if (view.all || ours(at, of)) {
      out.push(whole(at, rule, ev));
      continue;
    }
    if (ev.type === "bullet") {
      const cut = bulletFor(at, ev as TickEvent<"bullet">);
      if (cut) out.push(cut);
      continue;
    }
    const got = perceives(at, rule, payload, where);
    if ((got & SEEN) !== 0) {
      out.push(seenAs(at, before, k, rule, ev));
      continue;
    }
    // A death it does not see: the kill feed's row.
    if (ev.type === "death") {
      const d = ev.payload as SimEventMap["death"];
      out.push(make("kill", { victimId: d.victimId, victimKind: d.victimKind, killerId: d.killerId, source: d.source, headshot: d.headshot, damageType: d.damageType, assisterId: d.assisterId, flashAssist: d.flashAssist }, ev.tick, ev.seq));
    }
    if (to !== "heard" || !ear || (got & PLACED) === 0) continue;
    const loud = typeof rule.sound === "function" ? rule.sound(ctx, payload) : (rule.sound ?? 0);
    const sound = typeof loud === "number" ? { reach: loud } : loud;
    if (!(sound.reach > 0) || hearsAt(ctx, ear.x, ear.y, { x: where.x, y: where.y, ...sound }, ear.share) <= 0) continue;
    out.push(make("sound", { of: ev.type, x: where.x, y: where.y, z: where.z, event: hushed(rule, ev.payload as unknown as Payload) }, ev.tick, ev.seq));
  }
  // What went out of its replica without the world saying so in its sight.
  for (const [id, kind] of before.entities) {
    if (now.has(id) || ended.has(id)) continue;
    const there = ctx.world.get(id);
    out.push(make("entityEnd", { entityId: id, kind, reason: there ? LEFT.unseen : LEFT.gone }, tick, ++last));
    if (kind !== AREA.id || !there) continue;
    const area = there as AreaEntity;
    out.push(make("areaEnd", { areaId: id, def: area.def, reason: LEFT.unseen, x: area.x, y: area.y }, tick, ++last));
    if (AREAS.find(area.def)?.sight) out.push(make("smokeEnd", { smokeId: id }, tick, ++last));
  }
  // The tiles it learnt late: as they are.
  for (const i of k.news) {
    if (told.has(i)) continue;
    const tx = i % w;
    const ty = Math.floor(i / w);
    const map = ctx.map;
    const rec = ctx.state.tiles.find((c) => c.i === i);
    out.push(make("tile", { tx, ty, hp: rec?.hp ?? 0, broke: false, solid: map.solidAt(tx, ty), height: map.heightAt(tx, ty), wall: map.wallAt(tx, ty), flags: map.flagsAt(tx, ty), late: true }, tick, ++last));
  }
  return out;
}

/** The entity whose leaving the world event `ev` says (its `entityEnd`, an area's `areaEnd`, a cloud's `smokeEnd`), or -1. */
function leaver(ev: TickEvent): number {
  if (ev.type === "entityEnd") return (ev.payload as SimEventMap["entityEnd"]).entityId;
  if (ev.type === "areaEnd") return (ev.payload as SimEventMap["areaEnd"]).areaId;
  return ev.type === "smokeEnd" ? (ev.payload as SimEventMap["smokeEnd"]).smokeId : -1;
}

/**
 * A round's line as the player sees it: whole when its muzzle is in sight; cut to start where it comes into sight
 * otherwise, naming its shooter only if the player knows that body; null when none of it is seen.
 */
function bulletFor(at: Looking, ev: TickEvent<"bullet">): TickEvent | null {
  const e = ev.payload;
  const z1 = e.z1 ?? e.z;
  const a: Spot = { x: e.x0, y: e.y0, z: e.z };
  const b: Spot = { x: e.x1, y: e.y1, z: z1 };
  const t = lineSeen(at, a, b);
  if (t < 0) return null;
  const known = at.eyes.has(e.soldierId);
  if (t === 0 && known) return ev;
  const dx = e.x1 - e.x0;
  const dy = e.y1 - e.y0;
  return make("bullet", { ...e, soldierId: known ? e.soldierId : -1, x0: e.x0 + dx * t, y0: e.y0 + dy * t, z: e.z + (z1 - e.z) * t, z1, mountId: known ? e.mountId : undefined }, ev.tick, ev.seq);
}
