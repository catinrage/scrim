/**
 * The `entities` client system (foundation §3.10, F7, P7c): the world's
 * entities drawn by kind. Each frame it walks `state.entities` in id order,
 * takes each one's pose between ticks from the Interpolator (which keeps the
 * kinds that ask to be interpolated: `kindOf(e).interpolate`), applies the
 * fog of war once (the renderer's `visible`, else renderers/fog.ts: an
 * enemy's thing the eye cannot see at its height is not drawn) and hands it
 * to its kind's renderer (ENTITY_RENDERERS, client/renderers/). Renderers
 * keep what they need per entity; the system tells them when an entity joins
 * the world (`entity`: an id a restart reuses starts afresh), leaves it
 * (`entityEnd`) and when the sim restarts (`reset`).
 *
 * Registers `__scrim.ext.entities`: `stats()` — what each kind drew and hid
 * last frame, and what each renderer keeps.
 */
import { registerDebug } from "../debug-ext";
import type { Pose } from "../interpolate";
import { ENTITY_RENDERERS, type EntityRenderer } from "../renderers";
import { seenByEye } from "../renderers/fog";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import type { DrawLists } from "../frame-builder";
import type { KnownEntity } from "../../sim/known";
import { devourTarget } from "./arcana/devour-target";

export interface EntityStats {
  /** Drawn last frame, by kind. */
  drawn: Record<string, number>;
  /** Hidden by the fog of war last frame. */
  hidden: number;
  /** Per-entity entries each renderer keeps, by kind. */
  held: Record<string, number>;
}

export function entitiesSystem(): ClientSystem {
  const renderers: EntityRenderer[] = ENTITY_RENDERERS.map((make) => make());
  const byKind = new Map<string, EntityRenderer>();
  for (const r of renderers) {
    if (byKind.has(r.kind)) throw new Error(`Two renderers for the entity kind "${r.kind}"`);
    byKind.set(r.kind, r);
  }
  const drawn: Record<string, number> = {};
  const stats = { hidden: 0 };
  const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
  const offs: (() => void)[] = [];

  const visible = (ctx: ClientContext, r: EntityRenderer, e: KnownEntity): boolean => (r.visible ? r.visible(ctx, e, pose) : seenByEye(ctx, e.owner, e.team, pose.x, pose.y, pose.z));

  return {
    name: "entities",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("entity", (e) => byKind.get(e.kind)?.forget?.(e.entityId, false)),
        ev.on("entityEnd", (e) => byKind.get(e.kind)?.forget?.(e.entityId, true)),
        ev.on("reset", () => {
          for (const r of renderers) r.reset?.();
        }),
      );
      for (const r of renderers) r.attach?.(ctx);
      registerDebug("entities", {
        stats: (): EntityStats => ({
          drawn: { ...drawn },
          hidden: stats.hidden,
          held: Object.fromEntries(renderers.map((r) => [r.kind, r.held?.() ?? 0])),
        }),
      });
    },
    update(ctx, frame) {
      for (const r of renderers) r.update?.(ctx, frame);
    },
    draw(ctx: ClientContext, frame: FrameInfo, out: DrawLists) {
      for (const r of renderers) drawn[r.kind] = 0;
      stats.hidden = 0;
      const cam = ctx.camera.view();
      for (const e of ctx.sim.state.entities) {
        const r = byKind.get(e.kind);
        if (!r) continue;
        frame.interp.pose(e.id, e.x, e.y, e.z, e.angle, frame.alpha, pose);
        if (!visible(ctx, r, e)) {
          stats.hidden++;
          continue;
        }
        const first = out.entities.items.length;
        r.draw(ctx, frame, e, pose, out, cam);
        if (r.devourable?.(e)) devourTarget(out, `entity:${e.id}`, pose, e.owner, e.team, first);
        drawn[r.kind]!++;
      }
      for (const r of renderers) r.drawAfter?.(ctx, frame, out, cam);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      for (const r of renderers) r.dispose?.();
    },
  };
}
