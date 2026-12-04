/**
 * The events a player may get (docs/plan principle 6; M7): a tick's events judged one by one against the player's
 * view, each by its type's rule (sim/interest/event-classes.ts), and the events the filter makes of its own.
 *
 * Each of the tick's events comes out, for one player, as:
 * - **itself**, whole — it is everyone's, its side's, its own or a friend's, or the player perceives where it
 *   happened (a field its side alone may know veiled: a rule's `veil`; and, seen by its place alone, naming nobody
 *   the player does not know: a spark on a wall is seen, who fired the round is not);
 * - its **sound** — the player does not see it and is in earshot of it (sim/interest/ear.ts): a **`sound`** for a
 *   shot, a loud step or a reload's stage (sim/sounds.ts `heardOf`: what a decoy makes too, field for field), a
 *   **`heard`** for anything else — the event's fields as the ear knows them, from where it was made. Who made it is
 *   nobody, unless the player's replica holds that body (its team sees it, or it is heard all along): then the sound
 *   is that body's, as the ear would put it. What a mount does out of sight is nobody's;
 * - a **`kill`** — a death it does not see: the kill feed's row and no place;
 * - **nothing**.
 * A round's line seen only in part is cut to the part seen (a `bullet` whose muzzle is out of sight starts where it
 * comes into view, and names no shooter the player does not know).
 *
 * And the filter's own, by what the player's replica holds from this tick on (sim/interest/knowledge.ts):
 * - **`entity`** for every thing that came into it — first, before anything is said of the thing — and
 *   **`entityEnd`** for every one that went out of it: the world's own `entityEnd`, with its reason, when the thing
 *   truly ended in the player's sight; else one saying "unseen" (it is still there, out of sight) or "gone" (it ended
 *   unseen, and the player sees the empty place only now: sim/interest/left.ts) — with its `areaEnd` and `smokeEnd`
 *   when it was an area;
 * - **`tile`** for every tile learnt: the world's own when it changed in sight this tick, else one marked `late`;
 * - **`remains`** for a body left behind that the player sees only now — or sees gone (sim/interest/remains.ts).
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
import type { SimWhole } from "../context";
import type { SimEventMap, SimEventType } from "../events";
import { nobodys, viewHolds, viewSeesPoint } from "../perception/player";
import type { HeardSound } from "../sounds";
import type { Soldier } from "../state";
import { friendly } from "../teams/teams";
import type { Entity } from "../world/entity";
import { inEarshot, type Ear } from "./ear";
import { ruleOf, soundReach, type EventClass, type EventRule, type Spot } from "./event-classes";
import { entityPerceived, type Looking } from "./kinds";
import type { Knowledge } from "./knowledge";
import { LEFT } from "./left";
import { learnRemains } from "./remains";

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


/** How many points of a line are looked at, at most, and how far apart (m); how close to where it comes into sight a cut line starts (m). */
const LINE = { most: 12, every: 2, fine: 0.5 } as const;

type Payload = Record<string, unknown>;

const spot: Spot = { x: 0, y: 0, z: 0 };
const spotB: Spot = { x: 0, y: 0, z: 0 };

function soldierOf(ctx: SimWhole, id: number): Soldier | undefined {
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
    if (s && !nobodys(view) && friendly(ctx.state, view, s)) return true;
  }
  return false;
}

/**
 * The player sees the place: by the line to it — or, whatever stands between, where its light falls on its screen
 * (`glow` m: a bright thing) or within `wide` m of it (what spreads that far: a wave, a cone).
 */
function placeSeen(at: Looking, p: Readonly<Spot>, glow: number | undefined, wide: number): boolean {
  if (viewSeesPoint(at.ctx, at.view, p.x, p.y, p.z)) return true;
  if (glow !== undefined && viewHolds(at.view, p.x, p.y, glow)) return true;
  return wide > 0 && viewHolds(at.view, p.x, p.y, wide);
}

/**
 * How far along the line a → b (0..1) the player first sees it, looking at its ends and at points between; -1: it
 * sees none of it. Past its start, the answer is a point the player does not see yet, within LINE.fine m of the first
 * it does: whoever draws the line from there lets its own fog say where it comes into sight (a client's does, step by
 * step: client/systems/effects-guns.ts).
 */
function lineSeen(at: Looking, a: Readonly<Spot>, b: Readonly<Spot>): number {
  const len = smath.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.min(LINE.most, Math.ceil(len / LINE.every)));
  const sees = (t: number): boolean => viewSeesPoint(at.ctx, at.view, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
  for (let i = 0; i <= n; i++) {
    if (!sees(i / n)) continue;
    if (i === 0) return 0;
    // Between the last point unseen and this one: halved until they are close.
    let lo = (i - 1) / n;
    let hi = i / n;
    while ((hi - lo) * len > LINE.fine) {
      const mid = (lo + hi) / 2;
      if (sees(mid)) hi = mid;
      else lo = mid;
    }
    return lo;
  }
  return -1;
}

/** The thing the event happens to is in the player's sight now (its own or a friend's: always). */
function thingSeen(at: Looking, e: Readonly<Entity>): boolean {
  const { ctx, view } = at;
  if (view.id >= 0 && e.owner === view.id) return true;
  if (!nobodys(view) && e.team >= 0 && friendly(ctx.state, view, { id: e.owner, team: e.team })) return true;
  return entityPerceived(at, e);
}

const SEEN = 1;
const PLACED = 2;
/** Scratch of `eventsFor` (it is not re-entered): the things whose end the world itself told the player, the tiles it told. */
const ended = new Set<number>();
const told = new Set<number>();
const where: Spot = { x: 0, y: 0, z: 0 };
const NOTHING: ReadonlyMap<number, string> = new Map();
const bodies: SimEventMap["remains"][] = [];

/**
 * Does the player see the event happen, by its rule (SEEN)? And where did it happen, for its sound — into `where`
 * (PLACED: it has a place)?
 *
 * What happens on a body or to a thing that is still there is seen with that body or thing — a soldier the player
 * knows by more than its ears, a thing in its sight (and one it may know: a hidden mine's click is not seen by
 * whoever has not found it). Anything else — what happened to a thing that is no more, and what a rule says is seen
 * by its place too (`place`) — is seen by the place the event names: a point, either of two, a line.
 */
function perceives(at: Looking, rule: EventRule<SimEventType>, e: SimEventMap[SimEventType], where: Spot): number {
  const { ctx } = at;
  let subject = false;
  let seen = false;
  let placed = false;
  if (rule.body) {
    // What a pair of hands on a mount did happened at the mount (a sentry's gun names its owner, who may be anywhere).
    const mount = mountOf(e);
    const thing = mount >= 0 ? ctx.world.get(mount) : undefined;
    const s = thing ? undefined : soldierOf(ctx, rule.body(e));
    if (thing) {
      subject = true;
      seen = thingSeen(at, thing);
      placed = set(where, thing.x, thing.y, thing.z + 0.5);
    } else if (s) {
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
    if (!subject || (rule.place === true && !seen)) {
      const wide = rule.wide ? rule.wide(e) : 0;
      seen = placeSeen(at, spot, rule.glow, wide);
      if (!seen && rule.at2) {
        rule.at2(e, spotB);
        seen = placeSeen(at, spotB, rule.glow, wide);
      }
    }
  } else if (rule.line) {
    rule.line(e, spot, spotB);
    if (!placed) placed = set(where, spot.x, spot.y, spot.z);
    if (!subject) seen = lineSeen(at, spot, spotB) >= 0;
  }
  // (A sound and nothing else has nobody to be seen making it.)
  return (seen && !rule.bodiless ? SEEN : 0) | (placed ? PLACED : 0);
}

/** The mount an event came from (its `mountId`: sim/events.ts), or -1 — a soldier's own hands, or an event that names none. */
function mountOf(e: SimEventMap[SimEventType]): number {
  const id = (e as { readonly mountId?: number }).mountId;
  return id === undefined ? -1 : id;
}

function set(out: Spot, x: number, y: number, z: number): true {
  out.x = x;
  out.y = y;
  out.z = z;
  return true;
}

const X_COORDS = ["x", "x0", "x1", "x2"] as const;
const Y_COORDS = ["y", "y0", "y1", "y2"] as const;
const Z_COORDS = ["z", "z0", "z1", "z2"] as const;

/**
 * The event's own fields as a hearer gets them: what the ear cannot know at rest, coordinate fields collapsed to the
 * quantized heard spot `(qx, qy, qz)` (unless explicitly hushed), and who did it nobody — unless the player's replica
 * holds that body (`at.soldiers`: its team sees it, or it is heard all along) and it did it with its own hands: then
 * the ear puts the sound to it.
 */
function hushed(at: Looking, rule: EventRule<SimEventType>, payload: Payload, qx: number, qy: number, qz: number): Payload {
  const hush = typeof rule.hush === "function" ? rule.hush(payload as never) : rule.hush;
  const out: Payload = { ...payload };
  if (hush) {
    const mounted = payload.mountId !== undefined;
    for (const key in hush) {
      const rest = (hush as Payload)[key];
      if (rest === -1 && !mounted && at.soldiers.has(payload[key] as number)) continue;
      out[key] = rest;
    }
  }
  const overridden = (k: string): boolean => hush !== undefined && Object.hasOwn(hush, k);
  for (const k of X_COORDS) if (typeof out[k] === "number" && !overridden(k)) out[k] = qx;
  for (const k of Y_COORDS) if (typeof out[k] === "number" && !overridden(k)) out[k] = qy;
  for (const k of Z_COORDS) if (typeof out[k] === "number" && !overridden(k)) out[k] = qz;
  return out;
}

/** Event `ev` as the player gets it whole: itself — or, where it holds what its side alone may know (or server-only data when `side < 0`), a copy with that veiled. */
function whole(at: Looking, rule: EventRule<SimEventType>, ev: TickEvent): TickEvent {
  const veil = rule.veil?.(ev.payload as never);
  if (!veil) return ev;
  const { ctx, view } = at;
  if (veil.side >= 0 && (nobodys(view) || friendly(ctx.state, view, { id: -1, team: veil.side }))) return ev;
  return { type: ev.type, tick: ev.tick, seq: ev.seq, payload: { ...ev.payload, ...veil.fields } as SimEventMap[SimEventType] };
}

const make = <K extends SimEventType>(type: K, payload: SimEventMap[K], tick: number, seq: number): TickEvent => ({ type, tick, seq, payload });

/** The grid a sound heard and not seen is placed on (m): where it rang out, near enough to play it — not the muzzle. */
export const SOUND_GRID = 1;
const onGrid = (v: number): number => Math.round(v / SOUND_GRID) * SOUND_GRID;

/**
 * A `sound` as a hearer gets it: put down to `by`, its fields in one order whoever made it — a soldier's (`heardOf`
 * writes them one way) or a decoy's (which writes them another): nothing of a record, not even how it is laid out,
 * says which. What the ear has of it (M8b hardening): what it is — the event it sounds as, the gun whose voice it is
 * and its mode (a suppressor), a step's floor and pace, a reload's stage — and where it rang out on `SOUND_GRID`: not
 * the muzzle to the centimetre, its height (a stance), nor the aim.
 */
function soundOf(e: Readonly<HeardSound>, by: number): HeardSound {
  const out: HeardSound = { of: e.of, x: onGrid(e.x), y: onGrid(e.y), z: onGrid(e.z), by };
  if (e.item !== undefined) out.item = e.item;
  if (e.mode !== undefined) out.mode = e.mode;
  if (e.stage !== undefined) out.stage = e.stage;
  if (e.foot !== undefined) out.foot = e.foot;
  if (e.surface !== undefined) out.surface = e.surface;
  if (e.speed !== undefined) out.speed = e.speed;
  if (e.far !== undefined) out.far = e.far;
  return out;
}

/**
 * Event `ev`, seen where it happened by a player it is not about: whole, but whoever — and whatever — it names that
 * the player does not know is nobody (a spark on a wall is seen; who fired the round is not). The names are the ones
 * a hearer never learns (`hush`: those it sets to nobody).
 */
function seenAs(at: Looking, before: Held, k: Readonly<Knowledge>, rule: EventRule<SimEventType>, ev: TickEvent): TickEvent {
  // A seen death's killer/victim names are public kill-feed info; never blank them.
  if (ev.type === "death") return whole(at, rule, ev);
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
  // (The same map as before: nothing came into its replica, nothing went out of it — sim/interest/state-for.ts.)
  const moved = before.entities !== now;
  // The dead it comes to see where they fell: said last.
  bodies.length = 0;
  learnRemains(at, k.remains, (body) => bodies.push(body));
  if (!moved && events.length === 0 && k.news.length === 0 && bodies.length === 0) return out;
  // What came into its replica: said first.
  let lead = -1;
  if (moved) {
    for (const e of things) {
      if (before.entities.has(e.id)) continue;
      out.push(make("entity", { entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, owner: e.owner }, tick, lead--));
    }
  }
  ended.clear();
  told.clear();
  const w = ctx.map.w;
  let last = -1;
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
    if (to === "public" || nobodys(view)) {
      out.push(whole(at, rule, ev));
      continue;
    }
    const of = rule.of?.(payload);
    // (One who watches with a side is no soldier: what is a soldier's own is never its.)
    const mine = view.id >= 0 && of?.includes(view.id) === true;
    if (to === "owner") {
      if (mine) out.push(ev);
      continue;
    }
    if (to === "team") {
      const side = rule.side?.(payload);
      if ((side && friendly(ctx.state, view, side)) || mine) out.push(whole(at, rule, ev));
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
    // A death it does not see: the kill feed's row (never a `heard` event for a soldier/dummy death, which would leak location).
    if (ev.type === "death") {
      const d = ev.payload as SimEventMap["death"];
      // (Something summoned falling out of sight is nobody's news: no player died, no row is owed — nor a side changed.)
      if (d.summon === undefined && d.switched === undefined) out.push(make("kill", { victimId: d.victimId, victimKind: d.victimKind, killerId: d.killerId, source: d.source, headshot: d.headshot, damageType: d.damageType, assisterId: d.assisterId, flashAssist: d.flashAssist }, ev.tick, ev.seq));
      if (d.summon === undefined) continue;
    }
    if (to !== "heard" || !ear || (got & PLACED) === 0) continue;
    if (rule.as) {
      // A shot, a step, a reload — or a decoy's — out of sight: the one record an ear gets of it, a false one's too.
      const rec = rule.as(payload, where);
      if (!rec || !inEarshot(ctx, ear, rec.x, rec.y, rec.z, soundReach(rec))) continue;
      const known = !rule.bodiless && mountOf(payload) < 0 && at.soldiers.has(rec.by);
      out.push(make("sound", soundOf(rec, known ? rec.by : -1), ev.tick, ev.seq));
      continue;
    }
    const reach = typeof rule.sound === "function" ? rule.sound(ctx, payload) : (rule.sound ?? 0);
    if (!inEarshot(ctx, ear, where.x, where.y, where.z, reach)) continue;
    const qx = onGrid(where.x);
    const qy = onGrid(where.y);
    const qz = onGrid(where.z);
    out.push(make("heard", { of: ev.type, x: qx, y: qy, z: qz, event: hushed(at, rule, ev.payload as unknown as Payload, qx, qy, qz) }, ev.tick, ev.seq));
  }
  // What went out of its replica without the world saying so in its sight.
  for (const [id, kind] of moved ? before.entities : NOTHING) {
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
  for (const body of bodies) out.push(make("remains", body, tick, ++last));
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
