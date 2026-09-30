/**
 * Riot shields (ROADMAP Phase 4; the sim's plate is sim/melee/): each
 * soldier's shield drawn where it is — up in front on the off arm, slung on
 * the back, swinging between them, lying by a fallen bearer (shield-marks.ts
 * `shieldPlace`) — with the `model` entity shader, after its bearer (its clear
 * plate lays over him); the marks rounds and blades leave on its plate, each a
 * small model on the face where it struck; and what a blow on it throws off
 * when its tracer gets there (the sim's `block`): sparks off the plate, a puff
 * of pale dust; a shield that breaks bursts into shards.
 *
 * A soldier the fog of war hides (the soldiers system's rule: friends always,
 * enemies eye to eye) hides his shield too. `__echo.ext.shields.stats()`.
 */
import type { SimEventMap } from "../../sim/events";
import { ITEMS } from "../../sim/content";
import { eyeHeight } from "../../sim/stance";
import type { Soldier } from "../../sim/state";
import { shieldOf } from "../../sim/melee/shield-plate";
import { friendly } from "../../sim/teams/teams";
import { registerDebug } from "../debug-ext";
import { lookOf, type ShieldLook } from "../looks";
import { drawLying, drawModel, NO_ANIM2, placeOf, type ModelPlace } from "../looks/model-draw";
import { modelRow } from "../looks/models";
import { GLOW_KIND, LIT_KIND } from "../particles";
import { livePose } from "../rig/anchors";
import { ORDER } from "../rig/draw";
import { DRAW_SCALE } from "../rig/space";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { TracerClock } from "../tracer";
import { scale, SPARK } from "./effects-palette";
import { addMark, faceAt, markOf, onShield, shieldPlace, type Mark, type ShieldPlace } from "./shield-marks";

/** What each bearer's shield keeps: which one it is (its uid), its marks. */
interface Held {
  uid: number;
  marks: Mark[];
}

export interface ShieldStats {
  drawn: number;
  marks: number;
}

/** Drawn just after its bearer, marks just after it. */
const AFTER = 0.02;

export function shieldsSystem(): ClientSystem {
  const held = new Map<number, Held>();
  const stats: ShieldStats = { drawn: 0, marks: 0 };
  const tracers = new TracerClock();
  const place = placeOf();
  const markPlace = placeOf();
  const at: ShieldPlace = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  const pt = { x: 0, y: 0, z: 0 };
  const unsub: (() => void)[] = [];
  let seed = 0.37;
  const rand = (): number => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  /** What `s`'s shield keeps (its marks start over for a new one). */
  function keep(s: Soldier, uid: number): Held {
    let h = held.get(s.id);
    if (!h || h.uid !== uid) {
      h = { uid, marks: [] };
      held.set(s.id, h);
    }
    return h;
  }

  function attach(ctx: ClientContext): void {
    const ev = ctx.sim.events;
    unsub.push(tracers.follow(ev));
    unsub.push(ev.on("block", (e) => tracers.when(`b${e.soldierId}`, e.attackerId, e.source, e.x, e.y, () => struck(ctx, e))));
    unsub.push(ev.on("spawn", (e) => held.delete(e.soldierId)));
    unsub.push(ev.on("leave", (e) => held.delete(e.soldierId)));
    unsub.push(ev.on("reset", () => held.clear()));
    registerDebug("shields", { stats: () => ({ ...stats }) });
  }

  /** A blow landed on a shield (its tracer is there): its mark, its sparks and dust; its shards if it broke. */
  function struck(ctx: ClientContext, e: SimEventMap["block"]): void {
    const s = ctx.sim.soldier(e.soldierId);
    const look = lookOf(e.item)?.shield;
    const pose = livePose(e.soldierId);
    if (!s || !look || !pose) return;
    const h = held.get(s.id);
    if (h && !e.broke) addMark(h.marks, markOf(e, pose, ITEMS.get(e.item).worn?.passive.block?.reach ?? 0.45, rand()));
    if (!visible(ctx, s)) return;
    if (e.damageType === "explosive") return;
    sparks(ctx, e, look);
    if (e.broke) shatter(ctx, e, look);
  }

  /** Sparks off the plate out of the face it was struck on, a puff of pale dust, lead flecks. */
  function sparks(ctx: ClientContext, e: SimEventMap["block"], look: ShieldLook): void {
    const pellet = e.damageType === "pellet";
    const n = Math.round(look.sparks * (pellet ? 0.4 : 1) * (0.6 + Math.min(1, e.damage / 60)));
    const face = Math.atan2(e.ny, e.nx);
    for (let i = 0; i < n; i++) {
      const a = face + (rand() - 0.5) * 2.2;
      const v = 2 + rand() * 5;
      ctx.glow.spawn({ x: e.x + e.nx * 0.02, y: e.y + e.ny * 0.02, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand() * 2.6 - 0.4, life: 0.12 + rand() * 0.25, size: 0.014 + rand() * 0.012, color: scale(SPARK, 0.7 + rand() * 0.6), kind: GLOW_KIND.Spark, stretch: 0.05, drag: 2, gravity: 7, walls: true });
    }
    ctx.glow.spawn({ x: e.x + e.nx * 0.03, y: e.y + e.ny * 0.03, z: e.z, life: 0.07, size: pellet ? 0.05 : 0.09, color: [3.2, 2.9, 2.4], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.06 });
    ctx.lit.spawn({ x: e.x + e.nx * 0.04, y: e.y + e.ny * 0.04, z: e.z, vx: e.nx * 0.7, vy: e.ny * 0.7, vz: 0.2, life: 0.5 + rand() * 0.4, size: 0.04, sizeEnd: pellet ? 0.14 : 0.24, color: look.shards, alpha: 0.28, drag: 3.5, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.02 });
  }

  /** The plate gives: shards of it burst out and fall, glittering. */
  function shatter(ctx: ClientContext, e: SimEventMap["block"], look: ShieldLook): void {
    for (let i = 0; i < 34; i++) {
      const a = Math.atan2(e.ny, e.nx) + Math.PI + (rand() - 0.5) * 2.6;
      const v = 1 + rand() * 3.5;
      ctx.lit.spawn({ x: e.x, y: e.y, z: 0.4 + rand() * 1.3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rand() * 2.5, life: 3 + rand() * 3, size: 0.02 + rand() * 0.035, color: scale(look.shards, 0.8 + rand() * 0.5), gravity: 9.8, kind: LIT_KIND.Slab, stretch: rand() * 1.2, walls: true, restitution: 0.25, friction: 0.5, slide: 9, angle: rand() * Math.PI * 2, spin: (rand() - 0.5) * 30, fadeIn: 1e-4, fadeOut: 1 });
    }
    for (let i = 0; i < 12; i++) {
      const a = rand() * Math.PI * 2;
      ctx.glow.spawn({ x: e.x, y: e.y, z: 0.5 + rand(), vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, vz: rand() * 2, life: 0.35, size: 0.012, color: [2.4, 2.6, 3.0], kind: GLOW_KIND.Spark, stretch: 0.03, gravity: 6, walls: true });
    }
  }

  /** The soldiers system's fog of war: the local player and friends always, anyone else seen eye to eye. */
  function visible(ctx: ClientContext, s: Soldier): boolean {
    if (s.id === ctx.localId) return true;
    const me = ctx.sim.soldier(ctx.localId);
    return (me !== undefined && friendly(ctx.sim.state, me, s)) || ctx.visibility.canSeeSoldier(s.x, s.y, eyeHeight(s));
  }

  function update(_ctx: ClientContext, frame: FrameInfo): void {
    tracers.advance(frame.dt, frame.time);
  }

  function draw(ctx: ClientContext, _frame: FrameInfo, out: Parameters<NonNullable<ClientSystem["draw"]>>[2]): void {
    stats.drawn = stats.marks = 0;
    const cam = ctx.camera.view();
    for (const s of ctx.sim.state.soldiers) {
      const it = shieldOf(s);
      const pose = livePose(s.id);
      if (!it || !pose || (pose.shield === undefined && s.alive)) continue;
      const h = keep(s, it.uid);
      if (!visible(ctx, s)) continue;
      const look = lookOf(it.def);
      if (!look) continue;
      const row = modelRow(look.model);
      const order = (s.id === ctx.localId ? ORDER.local : ORDER.soldier) + AFTER;
      if (!s.alive || pose.fallen > 0.5) {
        // Down with its bearer: it lies on its back beside him.
        drawLying(out, cam, row, pose.handL.x * DRAW_SCALE.xy, pose.handL.y * DRAW_SCALE.xy, 0, pose.aim, ORDER.corpse + AFTER);
        stats.drawn++;
        continue;
      }
      shieldPlace(pose, at);
      put(place, at, s, 0);
      drawModel(out, cam, row, place, order);
      stats.drawn++;
      const marks = look.shield?.marks;
      if (!marks) continue;
      for (const m of h.marks) {
        const face = faceAt(m.y);
        onShield(at, face.x, m.y, m.z, pt);
        markPlace.x = pt.x;
        markPlace.y = pt.y;
        markPlace.z = pt.z;
        // Its face in the plate's (a mark's +z out of it): pitched down the leaning plate.
        markPlace.yaw = at.yaw + face.turn;
        markPlace.pitch = at.pitch - Math.PI / 2;
        markPlace.roll = m.turn;
        markPlace.scale = m.size * DRAW_SCALE.xy;
        markPlace.anim = NO_ANIM;
        markPlace.anim2 = NO_ANIM2;
        markPlace.baseX = s.x;
        markPlace.baseY = s.y;
        markPlace.floor = eyeHeight(s);
        markPlace.shadow = 0;
        drawModel(out, cam, modelRow(marks[m.kind] ?? marks[0]), markPlace, order + 0.001);
        stats.marks++;
      }
    }
  }

  return {
    name: "shields",
    attach,
    update,
    draw,
    dispose() {
      for (const u of unsub) u();
      unsub.length = 0;
      held.clear();
    },
  };
}

const NO_ANIM = [0, 0, 0, 0] as const;

/** A model place for the shield at `at` on soldier `s` (its fog of war judged at his eyes). */
function put(p: ModelPlace, at: ShieldPlace, s: Soldier, roll: number): void {
  p.x = at.x;
  p.y = at.y;
  p.z = at.z;
  p.yaw = at.yaw;
  p.pitch = at.pitch;
  p.roll = roll;
  p.scale = -1;
  p.anim = NO_ANIM;
  p.anim2 = NO_ANIM2;
  p.baseX = s.x;
  p.baseY = s.y;
  p.floor = eyeHeight(s);
  p.shadow = 0;
}
