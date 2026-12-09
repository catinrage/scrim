/**
 * Scrim Standard Library — Reusable Shrinking Storm / Safe Zone Kit (`runStormZone`).
 *
 * Built strictly on the public `"scrim"` SDK (`dice`, `math`, `every`, `players`, `vfx`, `tables`, `store`).
 * Powers Battle Royale and any shrinking-arena game, automatically rendering the storm ring on the map
 * (`vfx.addDecal`) and replicating live geometry to Scrim Surface Radar (`tables: "std:storm"`).
 */
import { announce } from "./chat";
import { dice, math, seconds } from "./core";
import { on } from "./events";
import { players } from "./players";
import { store } from "./store";
import { every } from "./timers";
import type { Vec } from "./types";
import { tables } from "./ui";
import { vfx } from "./vfx";
import { world } from "./world";

/** One phase of a shrinking storm zone. */
export interface StormPhase {
  /** Hold duration before shrinking begins (seconds). */
  readonly wait: number;
  /** Shrink duration from previous radius to next radius (seconds). */
  readonly shrink: number;
  /** Target radius as a fraction of the initial radius (0..1). */
  readonly radiusRatio: number;
  /** Damage per second dealt to players outside the circle. */
  readonly dps: number;
}

/** Configuration for `runStormZone`. */
export interface StormZoneConfig {
  readonly phases?: readonly StormPhase[];
  readonly center?: Vec;
  readonly initialRadius?: number;
  readonly color?: string;
  readonly onPhase?: (phase: number, snap: StormZoneSnapshot) => void;
}

/** Replicated storm zone state published to `tables.get("std:storm", "zone")`. */
export interface StormZoneSnapshot {
  readonly phase: number;
  readonly active: boolean;
  readonly shrinking: boolean;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetRadius: number;
  readonly dps: number;
  readonly nextChangeAt: number;
}

/** Handle returned by `runStormZone`. */
export interface StormZoneHandle {
  state(): StormZoneSnapshot;
  reset(): void;
  stop(): void;
}

const DEFAULT_PHASES: readonly StormPhase[] = [
  { wait: 25, shrink: 30, radiusRatio: 0.62, dps: 4 },
  { wait: 20, shrink: 28, radiusRatio: 0.36, dps: 8 },
  { wait: 15, shrink: 25, radiusRatio: 0.16, dps: 14 },
  { wait: 10, shrink: 20, radiusRatio: 0.0, dps: 22 },
];

interface StormInternal {
  phase: number;
  shrinking: boolean;
  phaseStart: number;
  startX: number;
  startY: number;
  startR: number;
  x: number;
  y: number;
  radius: number;
  targetX: number;
  targetY: number;
  targetR: number;
  dps: number;
  nextChangeAt: number;
  baseRadius: number;
}

/**
 * Run a deterministic multi-phase shrinking safe zone with damage outside the circle, map decals,
 * and automatic Scrim Surface Radar visualization (`std:storm`).
 */
export function runStormZone(config: StormZoneConfig = {}): StormZoneHandle {
  const phases = config.phases && config.phases.length > 0 ? config.phases : DEFAULT_PHASES;
  const color = config.color ?? "#3ec8ff";

  const pickNestedTarget = (cx: number, cy: number, curR: number, nextR: number): Vec => {
    const slack = Math.max(0, curR - nextR) * 0.65;
    if (slack <= 0.1) return { x: cx, y: cy };
    const ang = dice.range(0, Math.PI * 2);
    const dist = dice.range(0, slack);
    const map = world.map();
    return {
      x: Math.max(3, Math.min(map.width - 3, cx + math.cos(ang) * dist)),
      y: Math.max(3, Math.min(map.height - 3, cy + math.sin(ang) * dist)),
    };
  };

  const toSnap = (s: StormInternal): StormZoneSnapshot => ({
    phase: s.phase,
    active: true,
    shrinking: s.shrinking,
    x: s.x,
    y: s.y,
    radius: s.radius,
    targetX: s.targetX,
    targetY: s.targetY,
    targetRadius: s.targetR,
    dps: s.dps,
    nextChangeAt: s.nextChangeAt,
  });

  const publish = (s: StormInternal): void => {
    store.set("std:stormState", { ...s });
    const snap = toSnap(s);
    tables.set("std_storm", "zone", { ...snap });
    if (s.radius > 0.4) {
      vfx.addDecal("std_storm_ring", {
        x: s.x,
        y: s.y,
        style: "ring",
        radius: Math.min(60, s.radius),
        color,
      });
    } else {
      vfx.removeDecal("std_storm_ring");
    }
  };

  const load = (): StormInternal | null => {
    const raw = store.get("std:stormState") as Record<string, unknown> | undefined;
    if (!raw || typeof raw.radius !== "number") return null;
    return raw as unknown as StormInternal;
  };

  const reset = (): void => {
    const map = world.map();
    const cx = config.center?.x ?? map.width * 0.5;
    const cy = config.center?.y ?? map.height * 0.5;
    const baseR = config.initialRadius ?? math.hypot(map.width, map.height) * 0.42;
    const p0 = phases[0]!;
    const nextR = baseR * p0.radiusRatio;
    const tgt = pickNestedTarget(cx, cy, baseR, nextR);
    const now = seconds();
    const init: StormInternal = {
      phase: 1,
      shrinking: false,
      phaseStart: now,
      startX: cx,
      startY: cy,
      startR: baseR,
      x: cx,
      y: cy,
      radius: baseR,
      targetX: tgt.x,
      targetY: tgt.y,
      targetR: nextR,
      dps: p0.dps,
      nextChangeAt: now + p0.wait,
      baseRadius: baseR,
    };
    publish(init);
  };

  if (!load()) reset();

  const offReset = on("reset", () => reset());

  const tickTimer = every(0.25, () => {
    const s = load();
    if (!s) return;
    const now = seconds();
    const pDef = phases[Math.min(phases.length - 1, Math.max(0, s.phase - 1))]!;

    if (!s.shrinking) {
      if (now >= s.nextChangeAt) {
        s.shrinking = true;
        s.phaseStart = now;
        s.startX = s.x;
        s.startY = s.y;
        s.startR = s.radius;
        s.nextChangeAt = now + Math.max(1, pDef.shrink);
        announce(`Storm Phase ${s.phase} closing in!`);
        config.onPhase?.(s.phase, toSnap(s));
      }
    } else {
      const dur = Math.max(0.5, pDef.shrink);
      const t = Math.min(1, Math.max(0, (now - s.phaseStart) / dur));
      s.x = s.startX + (s.targetX - s.startX) * t;
      s.y = s.startY + (s.targetY - s.startY) * t;
      s.radius = s.startR + (s.targetR - s.startR) * t;
      if (t >= 1) {
        s.x = s.targetX;
        s.y = s.targetY;
        s.radius = s.targetR;
        if (s.phase < phases.length) {
          s.phase += 1;
          s.shrinking = false;
          const nextDef = phases[s.phase - 1]!;
          s.dps = nextDef.dps;
          s.targetR = s.baseRadius * nextDef.radiusRatio;
          const tgt = pickNestedTarget(s.x, s.y, s.radius, s.targetR);
          s.targetX = tgt.x;
          s.targetY = tgt.y;
          s.phaseStart = now;
          s.nextChangeAt = now + nextDef.wait;
        }
      }
    }

    // Apply storm damage to living players outside the safe circle
    if (s.dps > 0) {
      const dmg = s.dps * 0.25;
      for (const p of players.all({ alive: true })) {
        if (p.isSummon) continue;
        if (math.hypot(p.x - s.x, p.y - s.y) > s.radius) {
          p.damage(dmg, -1, "storm");
        }
      }
    }

    publish(s);
  });

  return {
    state() {
      const s = load();
      return s
        ? toSnap(s)
        : { phase: 1, active: false, shrinking: false, x: 0, y: 0, radius: 99, targetX: 0, targetY: 0, targetRadius: 99, dps: 0, nextChangeAt: 0 };
    },
    reset,
    stop() {
      tickTimer.cancel();
      offReset();
      vfx.removeDecal("std_storm_ring");
      tables.clear("std_storm");
    },
  };
}
