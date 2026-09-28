/**
 * Training dummy (soldier track): a burlap sack body with a painted target on
 * a post, a sack head tied at the neck, straw-stuffed arms on a crossbar, and
 * two crossed planks for a foot. It wobbles when hit, topples along the blow
 * when it "dies" and swings back up when it resets (client/rig/dummy.ts).
 *
 * uP[0]: base x, y, facing (rad), alpha
 * uP[1]: tilt direction (rad), tilt angle (0 upright .. PI/2 flat), time, seed
 */
import { SOLDIER_PRELUDE } from "./entity-soldier-common";

export const DUMMY_FS = /* glsl */ `${SOLDIER_PRELUDE}
const vec3 BURLAP = vec3(0.52, 0.41, 0.26);
const vec3 STRAW = vec3(0.66, 0.54, 0.26);
const vec3 TIMBER = vec3(0.3, 0.19, 0.1);

vec3 rotAbout(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }

void main() {
  setupRay();
  float px = pxSize();
  vec2 base = uP[0].xy;
  float facing = uP[0].z;
  float tiltDir = uP[1].x;
  float tilt = uP[1].y;
  float seed = uP[1].w;
  vec3 axis = normalize(cross(vec3(0.0, 0.0, 1.0), vec3(cos(tiltDir), sin(tiltDir), 0.0)));
  vec3 U = rotAbout(vec3(0.0, 0.0, 1.0), axis, tilt);
  vec3 F = rotAbout(yawFwd(facing), axis, tilt);
  vec3 R = cross(U, F);
  // The foot pivots at its edge on the side it falls to.
  vec3 B = vec3(base, 0.06) + vec3(cos(tiltDir), sin(tiltDir), 0.0) * 0.18 * sin(tilt);
  Surf s = surfEmpty();

  // Crossed planks on the floor.
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    float ang = facing + float(i) * PI * 0.5 + PI * 0.25;
    vec2 q = flatAt(0.05, base, ang);
    float d = sdRoundBox(q, vec2(0.3, 0.045), 0.01);
    float grain = 0.85 + 0.2 * vnoise(q * vec2(40.0, 6.0) + seed * 9.0);
    lay(s, cover(d, px), 0.05, flatNormal(vec2(0.0, sign(q.y)), d, 0.02, 0.8, ang), TIMBER * grain, vec3(0.0), 0.1, 10.0);
  }
  Hit post = tube(B, B + U * 1.25, 0.035, 0.03, px);
  layHit(s, post, TIMBER, vec3(0.0), 0.1, 10.0);

  // The sack body, stitched down the middle, with a target painted on the front.
  Hit body = ellipsoid(B + U * 1.0, F, R, U, vec3(0.15, 0.21, 0.3), px);
  vec3 q = body.q;
  float weave = 0.88 + 0.12 * (sin(q.y * 90.0) * sin(q.z * 90.0) * 0.5 + 0.5);
  vec3 col = BURLAP * weave * (0.85 + 0.25 * vnoise(q.yz * 6.0 + seed * 5.0));
  float rr = length(vec2(q.y, q.z - 0.15)) * 3.2;
  float rings = step(0.25, q.x) * (1.0 - step(1.0, rr)) * step(0.5, fract(rr * 1.5 + 0.25));
  col = mix(col, vec3(0.6, 0.08, 0.05), rings);
  float stitch = (1.0 - smoothstep(0.015, 0.035, abs(q.y))) * step(q.x, 0.2);
  col *= 1.0 - 0.3 * stitch;
  layHit(s, body, col, vec3(0.0), 0.08, 8.0);

  // Straw arms on a crossbar.
  Hit bar = tube(B + U * 1.22 - R * 0.36, B + U * 1.22 + R * 0.36, 0.028, 0.028, px);
  layHit(s, bar, TIMBER, vec3(0.0), 0.1, 10.0);
  for (int i = 0; i < 2 + LOOP_ZERO; i++) {
    float sd = i == 0 ? -1.0 : 1.0;
    Hit arm = tube(B + U * 1.22 + R * (sd * 0.18), B + U * 1.18 + R * (sd * 0.34) + F * 0.04, 0.055, 0.045, px);
    float tuft = step(0.85, arm.s);
    layHit(s, arm, mix(BURLAP * 0.9, STRAW, tuft), vec3(0.0), 0.08, 8.0);
  }
  // The head: a smaller sack tied off with rope.
  Hit rope = tube(B + U * 1.33 - R * 0.07, B + U * 1.33 + R * 0.07, 0.035, 0.035, px);
  layHit(s, rope, vec3(0.45, 0.38, 0.25), vec3(0.0), 0.1, 10.0);
  Hit head = ellipsoid(B + U * 1.47, F, R, U, vec3(0.12, 0.12, 0.13), px);
  float face = step(0.55, head.q.x) * (1.0 - smoothstep(0.1, 0.16, abs(abs(head.q.y) - 0.3))) * (1.0 - smoothstep(0.06, 0.1, abs(head.q.z - 0.15)));
  layHit(s, head, mix(BURLAP * (0.9 + 0.15 * vnoise(head.q.xy * 8.0)), vec3(0.12, 0.08, 0.05), face), vec3(0.0), 0.08, 8.0);

  bodyOutAt(s, base, EYE_H, 0.1 * darkness(), vec3(0.6, 0.6, 0.55), uP[0].w);
}
`;
