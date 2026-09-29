import { ENTITY_PRELUDE } from "./entity-common";

/**
 * Grenades (effects track), drawn a little larger than life so they read from
 * the camera's height. The quad's x axis is the grenade's long axis.
 *
 *  - HE: an olive egg in a frag grid, a steel fuse cap, the spoon along its
 *    side and the pull ring;
 *  - flashbang: a pale steel tube with a black band and rows of vent holes;
 *  - smoke: a dark green-grey canister with a cream band and a stencil stripe.
 *
 * Rolling turns the pattern round the axis (uP[0].y); tumbling end over end
 * in flight foreshortens it (uP[0].z = |cos| of the tumble). Shadow mode
 * (uP[0].w = 1) draws only a soft dark footprint on the ground (uP[1].z its
 * darkness), placed by the CPU along the sun.
 *
 * uP[0]: kind (0 HE, 1 flash, 2 smoke), roll angle, foreshortening 0..1, shadow mode
 * uP[1]: half length (m), radius (m), shadow darkness, 0
 *
 * A body writes its depth (the overhead round: a shell above a palm's crown or
 * a roof stays over it, one under it is covered by it); nothing where it is
 * empty.
 */
export const GRENADE_FS = /* glsl */ `${ENTITY_PRELUDE}
void main() {
  vec2 p = vLocal;
  int kind = int(uP[0].x + 0.5);
  float roll = uP[0].y;
  float fore = clamp(uP[0].z, 0.0, 1.0);
  float L = uP[1].x;
  float R = uP[1].y;
  float px = pxSize();
  Surf s = surfEmpty();
  float Lx = mix(R, L, fore);
  if (uP[0].w > 0.5) {
    // Soft footprint on the ground.
    float d = length(max(abs(p) - vec2(Lx - R * 0.6, 0.0), 0.0)) - R * 0.9;
    float a = (1.0 - smoothstep(-R * 0.6, R * 0.9, d)) * uP[1].z;
    outColor = mistOver(veiled(vec4(0.0, 0.0, 0.0, a), vec3(vWorld, uEnt.z), 0.0), vec3(vWorld, uEnt.z));
    return;
  }
  // Body silhouette: an egg (HE) or a capsule-ended tube.
  float d;
  if (kind == 0) d = sdEllipse(p, vec2(Lx, R));
  else d = sdRoundBox(p, vec2(Lx, R), R * 0.35);
  float body = cover(d, px);
  // Round across the axis; along it the ends curve away.
  float across = clamp(p.y / R, -1.0, 1.0);
  float along = clamp(p.x / max(Lx, 1e-3), -1.0, 1.0);
  float endCurve = kind == 0 ? along : smoothstep(0.7, 1.0, abs(along)) * sign(along);
  vec3 n = normalize(vec3(endCurve * 0.9, across, sqrt(max(1.0 - across * across, 0.0)) + 0.15));
  // Angle round the axis, turning as it rolls.
  float theta = asin(across) + roll;
  vec3 alb;
  float spec = 0.35;
  float gloss = 24.0;
  if (kind == 0) {
    // Olive steel in a frag grid.
    alb = vec3(0.26, 0.3, 0.16);
    float gx = abs(fract(along * 3.0) - 0.5);
    float gy = abs(fract(theta * 6.0 / 6.2832) - 0.5);
    float groove = (1.0 - smoothstep(0.03, 0.12, min(gx, gy)));
    alb *= 1.0 - groove * 0.45;
    n = normalize(n + vec3(0.0, 0.0, -groove * 0.4));
  } else if (kind == 1) {
    // Pale steel, a black band, vent holes.
    alb = vec3(0.6, 0.62, 0.64);
    spec = 0.8;
    gloss = 50.0;
    float band = step(abs(along + 0.1), 0.12);
    alb = mix(alb, vec3(0.06), band);
    vec2 hole = vec2(fract(along * 3.0 + 0.5) - 0.5, fract(theta * 8.0 / 6.2832) - 0.5);
    float holes = (1.0 - step(0.2, length(hole * vec2(1.0, 1.4)))) * step(0.35, abs(along));
    alb = mix(alb, vec3(0.03), holes * 0.9);
  } else {
    // Green-grey canister, a cream band and a stripe.
    alb = vec3(0.24, 0.28, 0.22);
    float band = step(abs(along - 0.05), 0.16);
    alb = mix(alb, vec3(0.78, 0.74, 0.58), band);
    float stripe = step(abs(fract(theta / 6.2832 + 0.25) - 0.5), 0.08) * (1.0 - band);
    alb = mix(alb, vec3(0.7, 0.62, 0.2), stripe * 0.8);
  }
  over(s, alb, n, vec3(0.0), spec, gloss, body);
  // The fuse cap at the +x end (HE, flash) and, on the HE, the spoon along the side and the pull ring.
  if (kind != 2) {
    vec2 c = vec2(Lx + R * 0.15, 0.0);
    float cap = cover(sdRoundBox(p - c, vec2(R * 0.35 * mix(1.0, 0.6, 1.0 - fore), R * 0.42), R * 0.12), px);
    over(s, vec3(0.5, 0.5, 0.5), normalize(vec3(0.0, (p.y) / R, 1.0)), vec3(0.0), 0.9, 40.0, cap);
    if (kind == 0) {
      float spoon = cover(sdSegment(p, c + vec2(0.0, R * 0.55), vec2(-Lx * 0.3, R * 1.02)) - R * 0.12, px);
      over(s, vec3(0.62, 0.62, 0.6), vec3(0.0, 0.3, 0.95), vec3(0.0), 1.0, 50.0, spoon);
      float ring = cover(abs(length(p - c - vec2(R * 0.2, -R * 0.75)) - R * 0.32) - R * 0.07, px);
      over(s, vec3(0.7, 0.7, 0.68), vec3(0.0, 0.0, 1.0), vec3(0.0), 1.0, 60.0, ring);
    }
  }
  // A thin dark rim so it separates from sand.
  float rim = cover(abs(d) - px * 0.6, px) * 0.5;
  over(s, vec3(0.02), vec3(0.0, 0.0, 1.0), vec3(0.0), 0.0, 8.0, rim * body);
  s.h = R;
  // Inside a smoke cloud it fades with the smoke above it (smoke-veil.ts).
  outColor = veiled(finish(s), vec3(vWorld, uEnt.z + R), 0.0);
  // A body in flight writes its depth (EntityDraw.depth: the overhead round): its empty corners must not.
  if (outColor.a < 0.02) discard;
}
`;
