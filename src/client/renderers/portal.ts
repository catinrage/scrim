/**
 * The `portal` kind's renderer (the portal gun; docs/tracks/portal.md): an
 * open portal is its glowing oval on the wall's face (render/glsl/
 * entity-portal.ts: swirling energy in its end's colours, a burning rim),
 * the coloured light it spills on the floor and the walls round it (a
 * shadowed point light just in front of it), sparks thrown off its rim and
 * motes drifting into it. It opens from its centre over OPEN s; something
 * going through makes it flare (`transit`); closing, it shrinks away over
 * CLOSE s where it was (`portalClose`: drawn after the world's entities).
 * Its window on the floor is the portal system's (client/systems/portals.ts,
 * render/portal-views.ts).
 *
 * Always drawn (a portal is a burning hole in a wall: its light spills like
 * a blast's); the GPU's fog of war still greys what the eye does not see.
 */
import type { PortalEntity } from "../../sim/portals/types";
import { endLook } from "../looks/portal/looks";
import type { DrawLists } from "../frame-builder";
import { GLOW_KIND } from "../particles";
import type { ClientContext, FrameInfo } from "../system";
import { budgeted, TIER } from "../systems/effects-core";
import type { EntityRenderer } from "./types";
import type { Known } from "../../sim/known";

/** Seconds a portal takes to open, and to close. */
export const OPEN = 0.28;
const CLOSE = 0.3;
/** How far the quad reaches round the portal (m): the oval's projection leans up to ~2 m off the face. */
const QUAD = 3.2;
/** Its light: how far in front of the face and how high, its reach, its power. */
const LIGHT = { out: 0.7, z: 1.5, radius: 4.5, power: 0.38 } as const;
/** Sparks off its rim and motes into it, a second, while it is on screen. */
const SPARKS_PER_S = 26;
const MOTES_PER_S = 10;
/** A flare's fall (1/s). */
const FLARE_DECAY = 3.5;
/** Draw order: under the soldiers and dummies (they stand in front of it along the ray and cover it). */
const ORDER = 1.6;

/** A portal as drawn: its place and size, colours, how open it is and its flare. */
interface Shown {
  x: number;
  y: number;
  nx: number;
  ny: number;
  half: number;
  bottom: number;
  top: number;
  end: number;
  open: number;
  flare: number;
  seed: number;
}

const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];
const P2 = [0, 0, 0, 0];
const P3 = [0, 0, 0, 0];

/** Draw portal `s` (the entity `id`; a closing one, none): its oval quad, and its light. */
function drawPortal(out: DrawLists, s: Shown, id?: number): void {
  const look = endLook(s.end);
  P0[0] = s.x;
  P0[1] = s.y;
  P0[2] = s.nx;
  P0[3] = s.ny;
  P1[0] = s.half;
  P1[1] = s.bottom;
  P1[2] = s.top;
  P1[3] = s.open;
  P2[0] = look.rim[0];
  P2[1] = look.rim[1];
  P2[2] = look.rim[2];
  P2[3] = s.seed;
  P3[0] = look.core[0];
  P3[1] = look.core[1];
  P3[2] = look.core[2];
  P3[3] = s.flare;
  const d = out.entities.add("portal", s.x, s.y, 0, 0, QUAD, QUAD, ORDER, P0, P1, P2, P3);
  d.depth = true;
  // A window's view round this end does not show it (it looks out of it: FrameView.hide).
  d.entityId = id;
  if (s.open <= 0.02) return;
  const k = LIGHT.power * s.open * (1 + 0.6 * s.flare);
  out.lights.add({
    x: s.x + s.nx * LIGHT.out,
    y: s.y + s.ny * LIGHT.out,
    z: LIGHT.z,
    color: [look.light[0] * k, look.light[1] * k, look.light[2] * k],
    radius: LIGHT.radius,
    shadows: true,
    priority: 2,
  });
}

export function portalRenderer(): EntityRenderer<Known<PortalEntity>> {
  /** How much each portal flares (by id), from things going through. */
  const flares = new Map<number, number>();
  /** Portals closing: where they were, and when they closed (frame time). */
  const closing: (Shown & { at: number })[] = [];
  const shown: Shown = { x: 0, y: 0, nx: 0, ny: 0, half: 0, bottom: 0, top: 0, end: 0, open: 1, flare: 0, seed: 0 };
  const offs: (() => void)[] = [];
  let now = 0;
  let dt = 0;

  const show = (e: Known<PortalEntity>, time: number): Shown => {
    shown.x = e.x;
    shown.y = e.y;
    shown.nx = e.nx;
    shown.ny = e.ny;
    shown.half = e.half;
    shown.bottom = e.bottom;
    shown.top = e.top;
    shown.end = e.end;
    shown.open = smooth(Math.max(0, time - e.since) / OPEN);
    shown.flare = flares.get(e.id) ?? 0;
    shown.seed = (e.id % 97) / 97;
    return shown;
  };

  return {
    kind: "portal",
    attach(ctx: ClientContext) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("transit", (e) => {
          flares.set(e.from, 1);
          flares.set(e.to, 1);
        }),
        ev.on("portalClose", (e) => {
          const p = { x: e.x, y: e.y, nx: e.nx, ny: e.ny, half: 0.6, bottom: -0.05, top: 2.05, end: e.end, open: 1, flare: 0, seed: (e.entityId % 97) / 97, at: now };
          closing.push(p);
        }),
      );
    },
    update(_ctx, frame) {
      now = frame.time;
      dt = frame.dt;
      for (const [id, f] of flares) {
        const next = f - FLARE_DECAY * frame.dt;
        if (next <= 0) flares.delete(id);
        else flares.set(id, next);
      }
      for (let i = closing.length - 1; i >= 0; i--) if (now - closing[i]!.at > CLOSE) closing.splice(i, 1);
    },
    visible: () => true,
    draw(ctx, frame, e, _pose, out, cam) {
      const s = show(e, frame.time);
      drawPortal(out, s, e.id);
      // Its sparks and motes, while it is anywhere near the screen.
      const hw = (cam.viewHeight * ctx.aspect()) / 2 + 2;
      if (dt > 0 && Math.abs(e.x - cam.x) < hw && Math.abs(e.y - cam.y) < cam.viewHeight / 2 + 2) sparkle(ctx, s, dt);
    },
    drawAfter(_ctx, frame, out) {
      for (const c of closing) {
        c.open = 1 - smooth((frame.time - c.at) / CLOSE);
        if (c.open > 0) drawPortal(out, c);
      }
    },
    forget(id) {
      flares.delete(id);
    },
    reset() {
      flares.clear();
      closing.length = 0;
    },
    held: () => flares.size + closing.length,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** 0..1 eased (smoothstep). */
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** Sparks thrown off the rim (outward and down), motes drifting into the portal from in front of it. */
function sparkle(ctx: ClientContext, s: Shown, dt: number): void {
  const look = endLook(s.end);
  const tx = -s.ny;
  const ty = s.nx;
  const zc = (s.bottom + s.top) / 2;
  const hz = ((s.top - s.bottom) / 2) * s.open;
  const half = s.half * s.open;
  const rng = Math.random;
  const sparks = budgeted(ctx.glow, poisson(SPARKS_PER_S * dt * (1 + 2 * s.flare), rng()), TIER.Cosmetic);
  for (let i = 0; i < sparks; i++) {
    const a = rng() * Math.PI * 2;
    const u = Math.cos(a) * half;
    const z = zc + Math.sin(a) * hz;
    const out = 0.3 + rng() * 1.1;
    const along = (rng() - 0.5) * 0.8;
    ctx.glow.spawn({
      x: s.x + tx * u + s.nx * 0.05,
      y: s.y + ty * u + s.ny * 0.05,
      z,
      vx: s.nx * out + tx * along,
      vy: s.ny * out + ty * along,
      vz: 0.2 + rng() * 0.6,
      gravity: 3.5,
      drag: 1.2,
      life: 0.35 + rng() * 0.45,
      size: 0.018 + rng() * 0.02,
      color: [look.spark[0], look.spark[1], look.spark[2]],
      kind: GLOW_KIND.Spark,
      stretch: 0.03,
      walls: true,
      fadeIn: 1e-3,
    });
  }
  const motes = budgeted(ctx.glow, poisson(MOTES_PER_S * dt, rng()), TIER.Cosmetic);
  for (let i = 0; i < motes; i++) {
    const u = (rng() - 0.5) * half * 1.6;
    const w = 0.5 + rng() * 0.9;
    const z = zc + (rng() - 0.5) * hz * 1.4;
    const life = 0.7 + rng() * 0.5;
    ctx.glow.spawn({
      x: s.x + tx * u + s.nx * w,
      y: s.y + ty * u + s.ny * w,
      z,
      vx: (-s.nx * w - tx * u * 0.5) / life,
      vy: (-s.ny * w - ty * u * 0.5) / life,
      life,
      size: 0.03 + rng() * 0.03,
      sizeEnd: 0.005,
      color: [look.spark[0] * 0.6, look.spark[1] * 0.6, look.spark[2] * 0.6],
      kind: GLOW_KIND.Glow,
      fadeIn: 0.2,
    });
  }
}

/** A whole number of events for a mean `m` this frame (m is small): floor(m) and one more with the fraction's chance. */
const poisson = (m: number, r: number): number => Math.floor(m) + (r < m - Math.floor(m) ? 1 : 0);
