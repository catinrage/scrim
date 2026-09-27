/**
 * The world pass: every pixel casts a ray from the overhead camera through a
 * height field of tiles (ported from Sonic Sense, extended to per-tile heights:
 * floor 0, low 0.95, wall 2.2, tall 3.0 — read from the tile texture), so
 * walls rise with perspective and lean away from the centre of the screen.
 * Writes depth so entities and particles are hidden behind walls.
 *
 * Pipeline per pixel: ray cast → material (MATERIALS) → decals → lighting
 * (LIGHTING: sun, sky, lights, shadows) → fog of war.
 */
import { HEADER, NOISE, SDF, WORLD } from "./common";
import { LIGHTING } from "./lighting";
import { MATERIALS } from "./materials";

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vNdc;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 0.0, 1.0);
}
`;

export const SCENE_FS = /* glsl */ `${HEADER}
${NOISE}
${SDF}
${WORLD}
${LIGHTING}
${MATERIALS}

in vec2 vNdc;
out vec4 outColor;

// face: 0 = a top surface (floor or roof), 1 = a vertical wall face
struct Hit { vec3 pos; vec3 n; ivec2 tile; int face; Tile ti; };

Hit raycast(vec2 F) {
  Hit h;
  vec2 C = uCam.xy;
  vec2 D = F - C;
  const float zTop = MAX_H;
  // Where the camera ray crosses the tallest possible height, and the floor.
  vec2 A = C + D * (1.0 - zTop / CAM_H);
  vec2 B = F;
  vec2 dir = B - A;
  ivec2 t = ivec2(floor(A));
  ivec2 stp = ivec2(dir.x > 0.0 ? 1 : -1, dir.y > 0.0 ? 1 : -1);
  vec2 adir = abs(dir);
  vec2 tDelta = vec2(adir.x > 1e-7 ? 1.0 / adir.x : 1e9, adir.y > 1e-7 ? 1.0 / adir.y : 1e9);
  vec2 fr = A - vec2(t);
  vec2 tMax = vec2(
    adir.x > 1e-7 ? (dir.x > 0.0 ? 1.0 - fr.x : fr.x) * tDelta.x : 1e9,
    adir.y > 1e-7 ? (dir.y > 0.0 ? 1.0 - fr.y : fr.y) * tDelta.y : 1e9
  );
  float sEnter = 0.0;
  int axis = -1;
  for (int i = 0; i < 24 + LOOP_ZERO; i++) {
    Tile ti = tileAt(t);
    float ht = ti.height;
    float sExit = min(min(tMax.x, tMax.y), 1.0);
    float zEnter = zTop * (1.0 - sEnter);
    float zExit = zTop * (1.0 - sExit);
    h.tile = t;
    h.ti = ti;
    if (ht >= zEnter - 1e-4 && ht > 0.0) {
      if (axis < 0) {
        h.pos = vec3(A, zTop);
        h.n = vec3(0.0, 0.0, 1.0);
        h.face = 0;
      } else {
        h.pos = vec3(A + dir * sEnter, zEnter);
        h.n = axis == 0 ? vec3(-float(stp.x), 0.0, 0.0) : vec3(0.0, -float(stp.y), 0.0);
        h.face = 1;
      }
      return h;
    }
    if (ht >= zExit) {
      float s = 1.0 - ht / zTop;
      h.pos = vec3(A + dir * s, ht);
      h.n = vec3(0.0, 0.0, 1.0);
      h.face = 0;
      return h;
    }
    if (sExit >= 1.0) break;
    if (tMax.x < tMax.y) { sEnter = tMax.x; tMax.x += tDelta.x; t.x += stp.x; axis = 0; }
    else { sEnter = tMax.y; tMax.y += tDelta.y; t.y += stp.y; axis = 1; }
  }
  h.pos = vec3(B, 0.0);
  h.n = vec3(0.0, 0.0, 1.0);
  h.face = 0;
  h.tile = ivec2(floor(B));
  h.ti = tileAt(h.tile);
  return h;
}

/** Distance from a point on a solid's top to its nearest exposed (lower) edge, in tiles. */
float topEdgeDist(vec2 p, ivec2 t, float ht) {
  vec2 f = p - vec2(t);
  float top = ht - 0.01;
  float e = 1.0;
  if (heightAt(t + ivec2(-1, 0)) < top) e = min(e, f.x);
  if (heightAt(t + ivec2(1, 0)) < top) e = min(e, 1.0 - f.x);
  if (heightAt(t + ivec2(0, -1)) < top) e = min(e, f.y);
  if (heightAt(t + ivec2(0, 1)) < top) e = min(e, 1.0 - f.y);
  return e;
}

void main() {
  vec2 F = floorAtNdc(vNdc);
  Hit h = raycast(F);
  gl_FragDepth = depthOf(h.pos.z);

  Mat m;
  float ao = 1.0;
  if (h.face == 1) {
    bool alongY = abs(h.n.x) > 0.5;
    float u = alongY ? h.pos.y : h.pos.x;
    m = wallFaceMat(u, h.pos.z, h.n, h.ti.wallMat, h.ti.variant);
    ao = m.ao;
  } else if (h.ti.height > 0.0) {
    m = wallTopMat(h.pos.xy, topEdgeDist(h.pos.xy, h.tile, h.ti.height), h.ti.wallMat, h.ti.flags);
    applyDecals(m, h.pos.xy);
  } else {
    m = floorMat(h.pos.xy, h.ti.floorMat);
    applyDecals(m, h.pos.xy);
    ao = wallAO(h.pos);
  }

  vec3 col = shade(h.pos, m.n, m.albedo, m.spec, m.gloss, ao) + m.emissive;
  col = applyFog(col, h.pos.xy);
  outColor = vec4(col, 1.0);
}
`;
