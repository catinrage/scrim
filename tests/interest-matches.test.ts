/**
 * Who sees what, over whole matches (docs/plan M7.7; principle 6): bots fight in several modes while a server's
 * filter (sim/interest/) makes each watched player's state and events tick by tick, and every tick is held against
 * the rule worked out beside it (tests/interest-oracle.ts):
 *
 * - **nothing it could not perceive or own**: the bodies in a player's state are exactly the ones it knows — its
 *   own, its friends', those it or its team sees, those it hears; of each, the fields of its groups are the truth
 *   and every other field is as a soldier at rest has it; a thing or a tile changes in its state only while it
 *   could see or hear the place; an event reaches it only by its class, and names nobody it does not know;
 * - **everything it does perceive is there**: every such body, as it is; its own and its friends' things; every
 *   event that is its own;
 * - **what it cannot know cannot change what it is sent**: the same tick with every hidden fact scrambled — other
 *   players' ammunition and timers, the bots' minds, the dice, what the server alone knows of each thing, the other
 *   side's secrets — gives the same state, to the bit.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { BUTTON, type Command } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { entityFieldGroup, GROUPS, ITEM_GROUPS, projectEntity, SOLDIER_GROUPS, STATE_GROUPS, type FieldGroup } from "../src/sim/field-groups";
import { hashValue } from "../src/sim/hash";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_SIDE } from "../src/sim/heist/types";
import type { SimEvent, SimEventMap } from "../src/sim/events";
import { classOf, copyKnowledge, interestOf, LATELY_TICKS, rosterOf, ruleOf, soundReach, stateFor, type ClientFrame, type Spot, type TickEvent } from "../src/sim/interest";
import { newItem, type ItemInstance } from "../src/sim/items/inventory";
import { playerView, viewHolds } from "../src/sim/perception/player";
import { pingSeenBy } from "../src/sim/pings";
import { createMatch, type MatchRecipe } from "../src/sim/recipe";
import { heardOf } from "../src/sim/sounds";
import { Sim } from "../src/sim/sim";
import { createSoldier, type SimState, type Soldier } from "../src/sim/state";
import { friendly } from "../src/sim/teams/teams";
import type { Entity } from "../src/sim/world/entity";
import { kindOf } from "../src/sim/world/kinds";
import { serve, type Served } from "./interest-fixtures";
import { hears, hums, knows, lifted, maySee, onItsScreen, weakFields } from "./interest-oracle";
import { cmd } from "./sim-fixtures";

const REST = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []) as unknown as Record<string, unknown>;
const SOLDIER = SOLDIER_GROUPS as Readonly<Record<string, FieldGroup>>;
const ITEM = ITEM_GROUPS as Readonly<Record<string, FieldGroup>>;
const { public: PUBLIC, presence: PRESENCE, team: TEAM, owner: OWNER } = GROUPS;

/** The fields of a soldier a player gets as they are, by how it knows the body; every other field is at rest. */
function trueGroups(how: string, spectator: boolean): FieldGroup[] {
  if (spectator || how === "own") return ["public", "presence", "team", "owner"];
  return how === "friend" ? ["public", "presence", "team"] : ["public", "presence"];
}

/** Known, and not by the player's own eyes (the radar's, its ears', by its light): sent trimmed. */
const weak = (how: string, spectator: boolean): boolean => !spectator && /team|ears|light/.test(how);

/** A body known only so, against the truth: its public fields as they are, what that knowledge gives as it gives it, the rest at rest. */
function checkWeak(tick: number, got: Soldier, truth: Soldier, how: string): void {
  const g = got as unknown as Record<string, unknown>;
  const t = truth as unknown as Record<string, unknown>;
  const given = weakFields(truth, how);
  for (const key of Object.keys(SOLDIER)) {
    if (key === "items" || key === "hand") continue;
    const want = SOLDIER[key] === "public" ? t[key] : key in given ? given[key] : REST[key];
    if (JSON.stringify(g[key]) !== JSON.stringify(want)) expect({ tick, soldier: truth.name, how, field: key, got: g[key] }).toEqual({ tick, soldier: truth.name, how, field: key, got: want });
  }
  // In its hands: nothing — but, heard, the barrel that spins or the fuel that pours, by what it is and how it spins;
  // and, known by its light, the lamp it throws it from, by its kind (sim/lamp.ts: how strong a beam).
  const inHand = truth.items.find((it) => it.uid === truth.hand);
  const def = inHand ? ITEMS.find(inHand.def) : undefined;
  const humming = how.includes("ears") && inHand && def && (def.spin || def.fire?.kind === "stream") ? inHand : undefined;
  const lamp = how.includes("light") ? truth.items.find((it) => ITEMS.find(it.def)?.worn?.lamp) : undefined;
  const items = [...(humming ? [[humming.uid, humming.def, humming.spin]] : []), ...(lamp ? [[lamp.uid, lamp.def, 0]] : [])];
  expect({ tick, items: got.items.map((it) => [it.uid, it.def, it.spin]), hand: got.hand }).toEqual({ tick, items, hand: humming ? humming.uid : (REST.hand as number) });
}

/** A body in a player's state against the truth: the fields of its groups as they are, the rest at rest. */
function checkBody(tick: number, got: Soldier, truth: Soldier, how: string, spectator: boolean, seen: (id: number) => boolean): void {
  if (weak(how, spectator)) return checkWeak(tick, got, truth, how);
  const groups = trueGroups(how, spectator);
  const g = got as unknown as Record<string, unknown>;
  const t = truth as unknown as Record<string, unknown>;
  const own = groups.includes("owner");
  for (const key of Object.keys(SOLDIER)) {
    if (key === "items") continue;
    // (Which guards notice it is its own to know of the guards it sees: M8b hardening.)
    const want = key === "noticedBy" && how === "own" && !spectator ? truth.noticedBy.filter((n) => seen(n.by)) : groups.includes(SOLDIER[key]!) ? t[key] : REST[key];
    if (JSON.stringify(g[key]) !== JSON.stringify(want)) expect({ tick, soldier: truth.name, how, field: key, got: g[key] }).toEqual({ tick, soldier: truth.name, how, field: key, got: want });
  }
  // What it carries: whole to its owner; else each by its kind, the one in hand by how it is set, none by what is in it.
  expect(got.items.map((it) => [it.uid, it.def])).toEqual(truth.items.map((it) => [it.uid, it.def]));
  for (let i = 0; i < truth.items.length; i++) {
    const mine = got.items[i] as unknown as Record<string, unknown>;
    const real = truth.items[i] as unknown as Record<string, unknown>;
    const fresh = newItem({ nextItemUid: 0 }, truth.items[i]!.def) as unknown as Record<string, unknown>;
    for (const key of Object.keys(ITEM)) {
      if (ITEM[key] === "server") {
        if (own) continue;
        expect({ tick, item: real.def, key, got: mine[key] }).toEqual({ tick, item: real.def, key, got: fresh[key] });
      } else if (ITEM[key] === "owner" && !own) expect({ tick, item: real.def, key, got: mine[key] }).toEqual({ tick, item: real.def, key, got: fresh[key] });
      else if (own) expect({ tick, item: real.def, key, got: mine[key] }).toEqual({ tick, item: real.def, key, got: real[key] });
    }
  }
}

interface Watch {
  readonly served: Served;
  /** The frames of the last tick, by player: what each one's state held of the world's things then. */
  readonly prev: Map<number, ClientFrame>;
  /** Every body the match has left, by soldier and life ("id:life"): where it fell. */
  readonly falls: Map<string, { x: number; y: number }>;
  /** By player: when its own eyes last saw each soldier, and in which life (the rule's "lately": sim/interest/bodies.ts LATELY). */
  readonly eyed: Map<number, Map<number, { tick: number; life: number }>>;
}

/**
 * How player `me` knows `s` this tick, as the rule says it (`knows`), with what its eyes saw lately: seen now, that is
 * kept; not seen now but known another way within LATELY_TICKS of it, in the same life — "lately": sent as it was
 * while seen; not known at all, forgotten.
 */
function knowsNow(w: Watch, sim: Sim, me: Soldier | undefined, s: Soldier): string {
  const k = knows(sim, me, s);
  if (!me || s.id === me.id) return k;
  let eyed = w.eyed.get(me.id);
  if (!eyed) w.eyed.set(me.id, (eyed = new Map()));
  const tick = sim.state.tick;
  if (k === "eyes") {
    eyed.set(s.id, { tick, life: s.deaths });
    return k;
  }
  if (k === "") eyed.delete(s.id);
  if (!/team|ears|light/.test(k)) return k;
  const had = eyed.get(s.id);
  if (!had) return k;
  if (!s.alive || had.life !== s.deaths || tick - had.tick > LATELY_TICKS || tick < had.tick) {
    eyed.delete(s.id);
    return k;
  }
  return "lately";
}

const spot: Spot = { x: 0, y: 0, z: 0 };
const spotB: Spot = { x: 0, y: 0, z: 0 };
const recordOf = (f: ClientFrame | undefined, id: number): Entity | undefined => f?.state.entities.find((e) => e.id === id);
const idsOf = (payload: object, keys: readonly string[]): number[] => keys.map((k) => (payload as Record<string, unknown>)[k]).filter((v): v is number => typeof v === "number" && v >= 0);

/** Every invariant of one player's frame at this tick (see the file's comment). */
function checkFrame(w: Watch, player: number): void {
  const { sim, events } = w.served;
  const st = sim.state;
  const tick = st.tick;
  const f = w.served.frame(player);
  const prev = w.prev.get(player);
  const me = sim.soldier(player);
  const spectator = !me;
  const open = lifted(sim, me);

  // ---- The bodies: exactly the ones it knows, each by its groups.
  const how = new Map<number, string>();
  for (const s of st.soldiers) {
    const k = knowsNow(w, sim, me, s);
    if (k !== "") how.set(s.id, k);
  }
  expect({ tick, player, bodies: f.state.soldiers.map((s) => s.id) }).toEqual({ tick, player, bodies: [...how.keys()] });
  const seen = (id: number): boolean => ["eyes", "friend", "open"].includes(how.get(id) ?? "");
  for (const got of f.state.soldiers) checkBody(tick, got, sim.soldier(got.id)!, how.get(got.id)!, spectator, seen);

  // ---- The state's own fields.
  const from = st as unknown as Record<string, unknown>;
  const mine = f.state as unknown as Record<string, unknown>;
  for (const key of Object.keys(STATE_GROUPS) as (keyof SimState)[]) {
    const group = (STATE_GROUPS as Readonly<Record<string, FieldGroup>>)[key];
    if (key === "roster" || key === "soldiers" || key === "mode") continue;
    if (group === "public") expect({ tick, key, same: JSON.stringify(mine[key]) === JSON.stringify(from[key]) }).toEqual({ tick, key, same: true });
    // (One the state does not hold — lag compensation's, until a command asks for it: sim/rewind.ts — is in no share either.)
    if (group === "server") expect({ tick, key, got: mine[key] }).toEqual({ tick, key, got: !(key in from) ? undefined : Array.isArray(from[key]) ? [] : 0 });
  }
  // (The players: something summoned has no row.)
  expect(rosterOf(f.state).map((r) => [r.id, r.name, r.team, r.alive, r.kills, r.deaths])).toEqual(st.soldiers.filter((s) => !s.summon).map((s) => [s.id, s.name, s.team, s.alive, s.kills, s.deaths]));
  expect(f.state.sightings).toEqual(spectator ? st.sightings : st.sightings.filter((r) => r.team === me.team));
  expect(f.state.pings).toEqual(spectator ? st.pings : st.pings.filter((p) => pingSeenBy(st, me, p)));

  // ---- The world's things: what is its own or a friend's is there, as it is; nothing changes for it out of sight.
  const side = (e: Entity): boolean => !!me && (e.owner === me.id || (e.team >= 0 && friendly(st, me, { id: e.owner, team: e.team })));
  for (const e of st.entities) {
    if (!spectator && !open && !side(e)) continue;
    const rule = interestOf(e.kind);
    if (!spectator && !open && rule.may) continue;
    const got = recordOf(f, e.id);
    const crew = (e as { seats?: readonly number[] }).seats?.includes(player) === true;
    const groups = PUBLIC | PRESENCE | (spectator || side(e) ? TEAM : 0) | (spectator || crew || e.owner === player ? OWNER : 0);
    if (!got) expect({ tick, player, missing: `${e.kind} ${e.id}` }).toEqual({ tick, player, missing: "" });
    else if (side(e) || spectator) expect({ tick, id: e.id, got }).toEqual({ tick, id: e.id, got: projectEntity(e, groups) as Entity });
  }
  for (const got of f.state.entities) {
    // Nothing of the server's own, ever; nothing of an owner's unless it is its own.
    const truth = sim.world.get(got.id);
    const ownIt = spectator || got.owner === player || (got as { seats?: readonly number[] }).seats?.includes(player) === true;
    for (const key of Object.keys(got)) {
      const group = entityFieldGroup(got.kind, key);
      expect({ tick, kind: got.kind, key, server: group === "server" }).toEqual({ tick, kind: got.kind, key, server: false });
      if (group === "owner") expect({ tick, kind: got.kind, key, own: ownIt }).toEqual({ tick, kind: got.kind, key, own: true });
    }
    // Changed, or new: only while its place could be seen or heard (or it is its side's).
    const before = recordOf(prev, got.id);
    if (!prev || (before && JSON.stringify(before) === JSON.stringify(got))) continue;
    if (spectator || open || !truth || side(truth)) {
      // (Gone from the world and still changing for the player: never.)
      expect({ tick, id: got.id, gone: !truth && !spectator && !open }).toEqual({ tick, id: got.id, gone: false });
      continue;
    }
    const light = interestOf(truth.kind).light?.(sim, truth) ?? 0;
    const lit = light > 0 && onItsScreen(sim, me!, truth.x, truth.y, light);
    const seen = lit || maySee(sim, me, truth.x, truth.y, sizeOf(sim, truth)) || hums(me!, truth.x, truth.y, interestOf(truth.kind).hum?.(sim, truth) ?? 0) || knownCarrier(f, truth);
    if (!seen) expect({ tick, player, changedUnseen: `${truth.kind} ${truth.id}`, at: [truth.x, truth.y] }).toEqual({ tick, player, changedUnseen: "", at: [] });
  }
  // What it kept and is no more goes from its state only when it sees the place.
  if (prev && !spectator && !open) {
    for (const before of prev.state.entities) {
      if (recordOf(f, before.id) || sim.world.get(before.id) || !interestOf(before.kind).keeps?.(before)) continue;
      const real = w.served.events.some((e) => e.type === "entityEnd" && (e.payload as { entityId: number }).entityId === before.id);
      if (!real && !maySee(sim, me, before.x, before.y, sizeOf(sim, before))) expect({ tick, player, forgotUnseen: `${before.kind} ${before.id}` }).toEqual({ tick, player, forgotUnseen: "" });
    }
  }

  // ---- Tiles and lamps: a change reaches its state only where it could see the place.
  if (prev && !spectator && !open) {
    const width = sim.map.w;
    const tiles = new Map(prev.state.tiles.map((c) => [c.i, JSON.stringify(c)]));
    for (const c of f.state.tiles) {
      if (tiles.get(c.i) === JSON.stringify(c)) continue;
      const tx = c.i % width;
      const ty = Math.floor(c.i / width);
      if (!maySee(sim, me, tx + 0.5, ty + 0.5, 0.75)) expect({ tick, player, tileLearntUnseen: [tx, ty] }).toEqual({ tick, player, tileLearntUnseen: [] });
    }
  }

  // ---- The events: each by its class, naming nobody it does not know.
  const real = new Map(events.map((e) => [e.seq, e]));
  const known = new Set(f.state.soldiers.map((s) => s.id));
  for (const s of prev?.state.soldiers ?? []) known.add(s.id);
  for (const ev of f.events) {
    if (ev.type === "kill") {
      const death = real.get(ev.seq);
      expect({ tick, kill: death?.type }).toEqual({ tick, kill: "death" });
      expect(Object.keys(ev.payload).sort()).toEqual(["assisterId", "damageType", "flashAssist", "headshot", "killerId", "source", "victimId", "victimKind"]);
      continue;
    }
    const src0 = real.get(ev.seq);
    // A shot, a step, a reload out of sight — or a decoy's: the one record an ear gets (sim/sounds.ts), and nobody's
    // unless the player knows that body. (Its own side's decoy's comes whole: below.)
    if (ev.type === "sound" && !spectator && !open && src0 && !ownOrFriends(sim, me!, ruleOf(src0.type).of?.(src0.payload as never) ?? [])) {
      const rec = ev.payload as SimEventMap["sound"];
      expect(["shot", "step", "reload", "sound"]).toContain(src0.type);
      const want = src0.type === "sound" ? (src0.payload as SimEventMap["sound"]) : heardOf({ type: src0.type, ...src0.payload } as SimEvent, sim.soldier((src0.payload as { soldierId: number }).soldierId));
      // What the ear has of it: what it is, and about where (a metre's grid) — not the muzzle, its height, nor the aim.
      const { angle: _aim, ...told } = want!;
      const placed = { ...told, x: Math.round(want!.x), y: Math.round(want!.y), z: Math.round(want!.z) };
      expect({ tick, sound: { ...rec, by: 0 } }).toEqual({ tick, sound: { ...placed, by: 0 } });
      expect({ tick, of: rec.of, heard: hears(sim, me!, want!.x, want!.y, want!.z, soundReach(rec)) }).toEqual({ tick, of: rec.of, heard: true });
      // Whose it is: nobody's — or a body the player knows, and never a decoy's owner's.
      if (rec.by !== -1) expect({ tick, of: rec.of, by: rec.by, known: known.has(rec.by) && src0.type !== "sound" && rec.by === want!.by }).toEqual({ tick, of: rec.of, by: rec.by, known: true });
      continue;
    }
    if (ev.type === "heard") {
      const heard = ev.payload as SimEventMap["heard"];
      const src = src0!;
      expect({ tick, of: heard.of }).toEqual({ tick, of: src.type });
      const rule = ruleOf(src.type);
      expect(rule.as).toBeUndefined();
      const reach = typeof rule.sound === "function" ? rule.sound(sim, src.payload as never) : (rule.sound ?? 0);
      // Heard coords are quantized to SOUND_GRID (1 m), which can nudge an edge-of-reach sound up to ~0.71 m.
      expect({ tick, of: heard.of, heard: hears(sim, me!, heard.x, heard.y, heard.z, reach + 1) }).toEqual({ tick, of: heard.of, heard: true });
      // Nobody it does not know is named.
      for (const id of idsOf(heard.event, ["soldierId", "attackerId", "ownerId", "owner", "pilotId", "by", "shooterId"])) if (src.type !== "death") expect({ tick, of: heard.of, named: id, known: known.has(id) }).toEqual({ tick, of: heard.of, named: id, known: true });
      continue;
    }
    if (ev.type === "remains") {
      // A body the match did leave, where it fell — told of when the place could be seen (one gone: then, or at once).
      const body = ev.payload as SimEventMap["remains"];
      const fall = w.falls.get(`${body.soldierId}:${body.life}`);
      expect({ tick, body: [body.soldierId, body.life], at: fall ? [fall.x, fall.y] : null }).toEqual({ tick, body: [body.soldierId, body.life], at: [body.x, body.y] });
      if (!spectator && !open && !body.gone) expect({ tick, player, body: [body.soldierId, body.life], toldInSight: maySee(sim, me, body.x, body.y, 2.5) }).toEqual({ tick, player, body: [body.soldierId, body.life], toldInSight: true });
      continue;
    }
    const src = real.get(ev.seq);
    // The filter's own (a thing come into its state, gone out of it, a tile learnt late) carry no stamp of the sim's.
    if (!src || src.type !== ev.type) {
      expect(["entity", "entityEnd", "areaEnd", "smokeEnd", "tile"]).toContain(ev.type);
      continue;
    }
    if (spectator) continue;
    const rule = ruleOf(ev.type);
    const to = classOf(ev.type, src.payload as never);
    if (to === "public" || to === "server") continue;
    const of = rule.of?.(src.payload as never) ?? [];
    const ours = of.some((id) => id === player || (id >= 0 && !!sim.soldier(id) && friendly(st, me!, sim.soldier(id)!)));
    if (to === "owner") {
      expect({ tick, type: ev.type, mine: of.includes(player) }).toEqual({ tick, type: ev.type, mine: true });
      continue;
    }
    if (to === "team") {
      const s = rule.side?.(src.payload as never);
      expect({ tick, type: ev.type, side: (!!s && friendly(st, me!, s)) || of.includes(player) }).toEqual({ tick, type: ev.type, side: true });
      continue;
    }
    if (open || ours) continue;
    // Seen: its place, the body it happens on, or the thing it happens to could be perceived.
    let seen = false;
    // (What hands on a mount did is seen with the mount.)
    const mount = (src.payload as { mountId?: number }).mountId;
    const mounted = rule.body && mount !== undefined ? sim.world.get(mount) : undefined;
    if (mounted && (maySee(sim, me, mounted.x, mounted.y, sizeOf(sim, mounted)) || side(mounted))) seen = true;
    if (rule.body && !mounted && known.has(rule.body(src.payload as never))) seen = true;
    if (rule.thing) {
      const thing = sim.world.get(rule.thing(src.payload as never));
      if (thing && (maySee(sim, me, thing.x, thing.y, sizeOf(sim, thing)) || side(thing))) seen = true;
    }
    if (rule.at) {
      rule.at(src.payload as never, spot);
      if (maySee(sim, me, spot.x, spot.y) || (rule.glow !== undefined && viewHolds(playerView(sim, player), spot.x, spot.y, rule.glow))) seen = true;
      if (rule.wide && viewHolds(playerView(sim, player), spot.x, spot.y, rule.wide(src.payload as never))) seen = true;
    }
    if (rule.at2) {
      rule.at2(src.payload as never, spot);
      if (maySee(sim, me, spot.x, spot.y)) seen = true;
    }
    if (rule.line) {
      rule.line(src.payload as never, spot, spotB);
      for (let t = 0; t <= 1 && !seen; t += 1 / 24) if (maySee(sim, me, spot.x + (spotB.x - spot.x) * t, spot.y + (spotB.y - spot.y) * t)) seen = true;
    }
    if (!seen) expect({ tick, player, sentUnseen: ev.type as string, payload: src.payload as object }).toEqual({ tick, player, sentUnseen: "", payload: {} });
    // Seen by its place: it names no soldier the player does not know (a death's names are the kill feed's).
    if (ev.type !== "death") for (const id of idsOf(ev.payload, ["soldierId", "attackerId", "ownerId", "pilotId", "shooterId"])) expect({ tick, type: ev.type, named: id, known: known.has(id) }).toEqual({ tick, type: ev.type, named: id, known: true });
  }
  // Everything that is its own reaches it: whole, or — a thing's coming and going — as the filter says it.
  if (!spectator) {
    const delivered = new Set(f.events.filter((e) => e.type !== "heard" && e.type !== "kill").map((e) => e.seq));
    for (const src of events) {
      const to = classOf(src.type, src.payload as never);
      if (to === "server" || to === "team") continue;
      const of = ruleOf(src.type).of?.(src.payload as never) ?? [];
      if (to === "public" || of.includes(player)) expect({ tick, type: src.type, delivered: delivered.has(src.seq) }).toEqual({ tick, type: src.type, delivered: true });
    }
    // And every death is told: the death itself, or the kill feed's row.
    for (const src of events) if (src.type === "death") expect(f.events.some((e) => e.seq === src.seq && (e.type === "death" || e.type === "kill"))).toBe(true);
  }
  w.prev.set(player, f);
}

/** Is one of the soldiers `ids` the player `me`, or a friend of its? */
const ownOrFriends = (sim: Sim, me: Readonly<Soldier>, ids: readonly number[]): boolean => ids.some((id) => id === me.id || (id >= 0 && !!sim.soldier(id) && friendly(sim.state, me, sim.soldier(id)!)));

/** How far round its middle a thing's parts lie (m): what its kind's index buckets it by and a little — or, further, how far it throws light. */
const sizeOf = (sim: Sim, e: Entity): number => Math.max(kindOf(e).extent(e) + 0.75, interestOf(e.kind).light?.(sim, e) ?? 0);

/** The carried thing's carrier (loot on a back, cuffs on wrists) is a body the player knows. */
function knownCarrier(f: ClientFrame, e: Entity): boolean {
  const id = (e as { carrier?: number; on?: number }).carrier ?? (e as { on?: number }).on ?? -1;
  return id >= 0 && f.state.soldiers.some((s) => s.id === id);
}

/** A twin of `sim` at this tick, with everything player `player` may not know scrambled. */
function scrambled(sim: Sim, player: number): Sim {
  const twin = new Sim(sim.map.data, { mode: sim.state.mode.id });
  twin.loadState(sim.snapshot());
  const st = twin.state;
  const me = twin.soldier(player);
  st.rng ^= 0x5a5a5a5a;
  st.rngBots ^= 0x1234;
  st.rngCosmetic ^= 0x4321;
  st.nextId += 100;
  st.nextItemUid += 100;
  st.nextPingId += 7;
  for (const s of st.soldiers) {
    // The server's own of everyone.
    s.shotCount += 11;
    s.spawnIndex += 1;
    s.missed += 2;
    s.pinged.push(1.5);
    s.ledger.push({ by: 1, damage: 3, flash: false } as never);
    if (s.bot) {
      s.bot.mode = s.bot.mode === "patrol" ? "engage" : "patrol";
      s.bot.targetId += 3;
    }
    // (A spectator is nobody's rival: only the server's own is kept from it.)
    if (s.id === player || !me) continue;
    // Another player's own.
    s.fireCooldown += 0.3;
    s.reloadTimer += 0.4;
    s.drawTimer += 0.1;
    s.burst += 2;
    s.spread += 0.02;
    s.recoil += 0.01;
    s.burstLeft += 1;
    s.charge += 0.2;
    s.punch += 0.05;
    s.punchVel += 0.3;
    s.respawnTimer += 1;
    s.lastHand = 7;
    s.picks.push(5);
    s.putAway = 9;
    s.buttons ^= 0xff;
    s.triggerArmed = !s.triggerArmed;
    s.lastHit = { attackerId: 1, source: "x", angle: 1, damage: 5, time: 2 } as never;
    for (const it of s.items) {
      it.reserve += 13;
      it.regen += 0.5;
      it.count += 1;
      it.locked = !it.locked;
    }
    if (!friendly(st, me, s)) s.armour += 17;
  }
  for (const e of st.entities) {
    const rec = e as unknown as Record<string, unknown>;
    const ownIt = !me || e.owner === player || (e as { seats?: readonly number[] }).seats?.includes(player) === true;
    for (const key of Object.keys(rec)) {
      const group = entityFieldGroup(e.kind, key);
      if (key === "dead" || (group !== "server" && !(group === "owner" && !ownIt))) continue;
      const v = rec[key];
      if (typeof v === "number") rec[key] = v + 3;
      else if (typeof v === "string") rec[key] = `${v}x`;
    }
    const item = rec.item as ItemInstance | undefined;
    // Its visible stack and ammunition are inspectable; its partial regeneration remains private.
    if (!ownIt && item && typeof item === "object") item.regen += 0.5;
  }
  // The other sides' knowledge.
  for (const r of st.sightings) if (me && r.team !== me.team) r.x += 4;
  for (const p of st.pings) if (me && !pingSeenBy(st, me, p)) p.x += 4;
  const heist = heistOf(st);
  if (heist && me && me.team !== HEIST_SIDE.Guards) Object.assign(heist, { seenX: heist.seenX + 9, seenY: heist.seenY + 9, seenAt: heist.seenAt + 3, seenId: 99, seenBy: 98, sights: [{ id: 5, at: 1 }], suspicions: [{ x: 1, y: 1, at: 1, by: 2, why: "noise" }] });
  return twin;
}

/** What `player` cannot know cannot change its state: the same tick, scrambled, gives the same state. */
function checkBlind(w: Watch, player: number): void {
  const sim = w.served.sim;
  const k = w.served.knowledge(player);
  const twin = scrambled(sim, player);
  const a = stateFor(sim, playerView(sim, player), copyKnowledge(k)).state;
  const b = stateFor(twin, playerView(twin, player), copyKnowledge(k)).state;
  if (hashValue(a) !== hashValue(b)) expect(b).toEqual(a);
}

interface MatchPlan {
  readonly recipe: MatchRecipe;
  readonly ticks: number;
  /** Which soldiers are watched (by their place in the roster; -1: a spectator). */
  readonly watch: readonly number[];
  /** Commands for the humans, by tick. */
  readonly drive?: (sim: Sim, t: number) => Map<number, Command>;
  readonly setup?: (sim: Sim) => void;
}

/**
 * Play `plan`, holding every watched player's every tick to the rule; how often each was sent an enemy's body, a
 * sound, a kill row — and how often its own body came with who is noticing it (a heist's guards: sim/guards/noticed.ts).
 */
function play(plan: MatchPlan): { enemies: number; sounds: number; kills: number; hiddenTicks: number; byLight: number; noticed: number; unseenNotice: number; sim: Sim } {
  const { sim } = createMatch(plan.recipe);
  plan.setup?.(sim);
  const players = plan.watch.map((i) => (i < 0 ? -1 : sim.state.soldiers[i]!.id));
  const w: Watch = { served: serve(sim, players), prev: new Map(), falls: new Map(), eyed: new Map() };
  const tally = { enemies: 0, sounds: 0, kills: 0, hiddenTicks: 0, byLight: 0, noticed: 0, unseenNotice: 0, sim };
  for (let t = 0; t < plan.ticks; t++) {
    w.served.step(plan.drive?.(sim, t));
    for (const e of w.served.events) {
      if (e.type !== "death") continue;
      const d = e.payload as SimEventMap["death"];
      w.falls.set(`${d.victimId}:${sim.soldier(d.victimId)?.deaths}`, { x: d.x, y: d.y });
    }
    for (const player of players) {
      checkFrame(w, player);
      if (t % 16 === 5) checkBlind(w, player);
      const me = sim.soldier(player);
      if (!me) continue;
      const f = w.served.frame(player);
      tally.enemies += f.state.soldiers.filter((s) => !friendly(sim.state, me, s)).length;
      tally.hiddenTicks += sim.state.soldiers.length - f.state.soldiers.length;
      tally.byLight += f.state.soldiers.filter((s) => knows(sim, me, sim.soldier(s.id)!).includes("light")).length;
      tally.sounds += f.events.filter((e) => e.type === "sound").length;
      tally.kills += f.events.filter((e) => e.type === "kill").length;
      // Who is noticing it: its own to know — the truth, in its own body, of the guards it sees —, and in nobody else's copy of that body.
      const own = f.state.soldiers.find((s) => s.id === player)!;
      expect(own.noticedBy).toEqual(me.noticedBy.filter((n) => ["eyes", "friend", "open"].includes(knows(sim, me, sim.soldier(n.by)!))));
      if (own.noticedBy.length < me.noticedBy.length) tally.unseenNotice++;
      if (own.noticedBy.length > 0) tally.noticed++;
      for (const s of f.state.soldiers) if (s.id !== player) expect({ tick: sim.state.tick, of: s.id, noticedBy: s.noticedBy }).toEqual({ tick: sim.state.tick, of: s.id, noticedBy: [] });
    }
  }
  return tally;
}

describe("who sees what, tick by tick", () => {
  test("a team deathmatch: three a side on Dust Yard, a player of each team and a spectator", () => {
    const tally = play({ recipe: { mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 21 }, ticks: 64 * 14, watch: [0, 1, -1] });
    // The match did hide, show and sound: enemies in and out of sight, shots heard unseen (few: what a body the team
    // sees does comes whole).
    expect(tally.enemies).toBeGreaterThan(100);
    expect(tally.hiddenTicks).toBeGreaterThan(100);
    expect(tally.sounds).toBeGreaterThan(0);
  }, 120_000);

  test("a free-for-all: nobody is anybody's friend, nothing is shared", () => {
    const tally = play({ recipe: { mode: "dm", map: DUST_YARD, bots: [5], seed: 5 }, ticks: 64 * 12, watch: [0, 2] });
    expect(tally.hiddenTicks).toBeGreaterThan(200);
    expect(tally.sim.state.sightings).toEqual([]);
    // Shots heard unseen, deaths told by the feed's row alone.
    expect(tally.sounds).toBeGreaterThan(10);
    expect(tally.kills).toBeGreaterThan(0);
  }, 120_000);

  test("the sandbox: a player among its bots at war, the racks and the dummies, and what the panel is asked for on the way — a gun, a truck", () => {
    let player = -1;
    const tally = play({
      recipe: { mode: "sandbox", map: DUST_YARD, bots: [2, 3], seed: 9, options: { players: [{ name: "Player", team: 0 }] } },
      ticks: 64 * 12,
      // The player, one of the other side, a spectator.
      watch: [0, 1, -1],
      setup: (sim) => {
        player = sim.state.soldiers[0]!.id;
        expect(sim.state.soldiers.slice(0, 2).map((s) => [s.isBot, s.team])).toEqual([[false, 0], [true, 1]]);
      },
      drive: (sim, t) => {
        const me = sim.soldier(player)!;
        if (t === 40) sim.dispatch({ type: "give", id: player, item: "scattergun" });
        if (t === 90) expect(sim.dispatch({ type: "spawnVehicle", def: "pickup", x: me.x + 6, y: me.y, angle: 0.4 })).toBeGreaterThan(0);
        return new Map([[player, cmd({ moveX: Math.cos(t * 0.007), moveY: Math.sin(t * 0.013), aimAngle: t * 0.011, aimDist: 9, buttons: t % 90 < 30 ? BUTTON.Fire : 0 })]]);
      },
    });
    // It hid and showed, and sounded: the other side in and out of sight, shots and steps heard unseen.
    expect(tally.enemies).toBeGreaterThan(100);
    expect(tally.hiddenTicks).toBeGreaterThan(200);
    expect(tally.sounds).toBeGreaterThan(0);
    // The sandbox's own things were there to be sent, or not: racks, dummies, the truck.
    expect(new Set(tally.sim.state.entities.map((e) => e.kind)).size).toBeGreaterThan(2);
  }, 120_000);

  test("a heist: the thief never gets a guard it cannot perceive, nor what the guards know — and the guards not what the thief has done", () => {
    let thief = -1;
    const tally = play({
      recipe: { mode: "heist", map: HEIST_TEST, seed: 7, bots: [0, 2], options: { players: [{ name: "thief", team: 0 }] } },
      ticks: 64 * 16,
      watch: [0, 1],
      setup: (sim) => {
        thief = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Thieves)!.id;
      },
      // The thief runs for the office, in the open: it will be seen.
      drive: (_sim, t) => new Map([[thief, cmd({ moveX: 1, moveY: t % 128 < 64 ? -0.2 : 0.2, aimAngle: 0, aimDist: 8 })]]),
    });
    const truth = heistOf(tally.sim.state)!;
    // The guards did see it: an alarm was raised, and the truth knows where.
    expect(truth.alarms).toBeGreaterThan(0);
    expect(truth.seenAt).toBeGreaterThan(0);
    expect(tally.hiddenTicks).toBeGreaterThan(50);
    // The thief was told who was noticing it, tick by tick (what its HUD's fans are drawn from) — nobody else was —, and
    // never of a guard it did not see (one noticing it from out of its sight, in this run).
    expect(tally.noticed).toBeGreaterThan(30);
    expect(tally.unseenNotice).toBeGreaterThan(0);
  }, 120_000);

  test("a dark night, every torch on: a body out of sight is known by the beam it throws where the player sees it fall", () => {
    let torches = 0;
    const tally = play({
      // Midnight, no moon: the darkest night, and every bot's torch on.
      recipe: { mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 33, options: { hour: 0, moonlight: 0 } },
      ticks: 64 * 12,
      watch: [0, 1],
      // Nobody has night vision to wear instead (a bot with goggles down carries no light): every tick, as they respawn with them.
      drive: (sim) => {
        for (const s of sim.state.soldiers) {
          if (s.items.some((it) => ITEMS.get(it.def).worn?.passive?.darkSight)) s.items = s.items.filter((it) => !ITEMS.get(it.def).worn?.passive?.darkSight);
          if (s.flashlight) torches++;
        }
        return new Map();
      },
    });
    expect(torches).toBeGreaterThan(64 * 12);
    expect(tally.hiddenTicks).toBeGreaterThan(100);
    // The dark hid some who stood in the open; a beam gave some away who stood out of sight.
    expect(tally.byLight).toBeGreaterThan(0);
  }, 120_000);

  test("the big map, the fog of war off for everyone: every body, still nobody's ammunition", () => {
    const tally = play({ recipe: { mode: "tdm", map: DUST_VALLEY, bots: [3, 3], seed: 9, options: { rules: { fogOfWar: false } } }, ticks: 64 * 5, watch: [0, 3] });
    expect(tally.hiddenTicks).toBe(0);
  }, 120_000);
});
