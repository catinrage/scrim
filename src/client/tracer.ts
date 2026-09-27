/**
 * Tracers (PLAN §4 "Hitscan"): the sim's bullet is instant; its tracer is only
 * a visual, flying at TRACER_SPEED so the eye can follow it. What a bullet
 * strikes shows (effects) and sounds (audio) when its tracer gets there.
 * A leaf module, so the effects and the audio agree on one number.
 */

/** Tracers fly this fast (m/s): slow enough for the eye to follow (PLAN §4). */
export const TRACER_SPEED = 80;

/** Seconds a tracer takes from (x0, y0) to (x1, y1). */
export const tracerTime = (x0: number, y0: number, x1: number, y1: number): number => Math.hypot(x1 - x0, y1 - y0) / TRACER_SPEED;
