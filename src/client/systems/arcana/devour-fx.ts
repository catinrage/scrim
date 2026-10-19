/** Short, material-preserving afterimages finish a devoured object even after the server has removed it. */
import { forceAt, openFields, type Draw, type Field } from "../../../sim/forces/forces";
import type { ProjectileEntity } from "../../../sim/projectiles/projectile";
import type { Known } from "../../../sim/known";
import { registerDebug } from "../../debug-ext";
import { lookOf, type FieldLook } from "../../looks";
import { GLOW_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import type { ClientContext, ClientSystem } from "../../system";
import { drawDevoured, freezeDraw, type FrozenDraw, type Point } from "./devour-draw";
import type { DevourTarget } from "./devour-target";

interface Afterimage {
  from: Point;
  to: Point;
  owner: number;
  team: number;
  look: FieldLook;
  calls: FrozenDraw[];
  age: number;
  motes: number;
}

const MAX_KEPT = 96;
const TAU = Math.PI * 2;

export function devourSystem(): ClientSystem {
  const watching = new Map<string, Afterimage>();
  const fading = new Map<string, Afterimage>();
  const fields: Field[] = [];
  const live = new Set<string>();
  const draw: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };
  const at: Point = { x: 0, y: 0, z: 0 };
  const offs: (() => void)[] = [];

  function finish(key: string): void {
    const h = watching.get(key);
    if (!h) return;
    watching.delete(key);
    if (fading.size >= MAX_KEPT) fading.delete(fading.keys().next().value!);
    h.age = h.motes = 0;
    fading.set(key, h);
  }

  function source(ctx: ClientContext, target: DevourTarget): { field: Field; look: FieldLook } | null {
    let nearest = Infinity;
    let best: { field: Field; look: FieldLook } | null = null;
    for (const field of fields) {
      if (field.def.kind !== "pull" || !field.def.consume || target.key === `entity:${field.id}`) continue;
      const p = ctx.sim.world.get(field.id) as Known<ProjectileEntity> | undefined;
      const look = p ? lookOf(p.item)?.field : undefined;
      if (!look?.consume) continue;
      const dist = Math.hypot(target.x - field.x, target.y - field.y, target.z - field.z);
      if (dist > look.consume.range || dist >= nearest || !forceAt(ctx.sim.map, field, target.x + 1e-7, target.y, target.z, target.z + 0.05, draw)) continue;
      nearest = dist;
      best = { field, look };
    }
    return best;
  }

  const clear = (): void => { watching.clear(); fading.clear(); };

  return {
    name: "devour",
    attach(ctx) {
      offs.push(ctx.sim.events.on("entityEnd", e => {
        const key = `entity:${e.entityId}`;
        if (e.reason === "devoured") finish(key);
        else watching.delete(key);
      }), ctx.sim.events.on("reset", clear));
      registerDebug("devour", { stats: () => ({ watching: watching.size, fading: fading.size }) });
    },
    update(_ctx, frame) {
      for (const [key, h] of fading) {
        h.age += frame.dt;
        if (h.age >= h.look.consume!.time) fading.delete(key);
      }
    },
    draw(ctx, _frame, out) {
      openFields(ctx.sim, fields);
      live.clear();
      for (const target of out.devour) {
        if (target.consumed) { finish(target.key); continue; }
        if (target.count === 0 || fading.has(target.key)) continue;
        const held = source(ctx, target);
        if (!held) continue;
        live.add(target.key);
        const { field, look } = held;
        const p = ctx.sim.world.get(field.id)!;
        const calls = out.entities.items.slice(target.first, target.first + target.count).map(freezeDraw);
        watching.set(target.key, { from: { x: target.x, y: target.y, z: target.z }, to: { x: field.x, y: field.y, z: p.z + look.lift }, owner: target.owner, team: target.team, look, calls, age: 0, motes: 0 });
        if (watching.size > MAX_KEPT) watching.delete(watching.keys().next().value!);
      }
      for (const key of watching.keys()) if (!live.has(key)) watching.delete(key);
      const cam = ctx.camera.view();
      for (const h of fading.values()) {
        const phase = Math.min(1, h.age / h.look.consume!.time);
        const eased = phase * phase * (3 - 2 * phase);
        const scale = Math.max(0.001, 1 - eased);
        const turn = phase * TAU * h.look.consume!.turns;
        const c = Math.cos(turn), s = Math.sin(turn);
        const dx = h.from.x - h.to.x, dy = h.from.y - h.to.y;
        at.x = h.to.x + (dx * c - dy * s) * (1 - eased);
        at.y = h.to.y + (dx * s + dy * c) * (1 - eased);
        at.z = h.from.z + (h.to.z - h.from.z) * eased;
        if (!seenByEye(ctx, h.owner, h.team, at.x, at.y, at.z)) continue;
        const alpha = 1 - eased;
        for (const call of h.calls) drawDevoured(out, cam, call, h.from, at, scale, alpha, turn);
        const owed = Math.floor(h.age * 36);
        while (h.motes < owed) {
          const a = h.motes++ * 2.4;
          const r = 0.18 * scale;
          ctx.glow.spawn({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r, z: at.z + 0.05, vx: (h.to.x - at.x) * 5, vy: (h.to.y - at.y) * 5, vz: (h.to.z - at.z) * 5, life: 0.18, size: 0.025, sizeEnd: 0.002, color: h.look.color, kind: GLOW_KIND.Spark, swirl: 2, fadeIn: 0.01, fadeOut: 0.16 });
        }
      }
    },
    clearRound: clear,
    dispose() { for (const off of offs) off(); clear(); },
  };
}
