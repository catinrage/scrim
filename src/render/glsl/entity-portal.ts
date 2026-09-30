/**
 * A portal (the portal gun; client/renderers/portal.ts): the glowing oval on
 * its wall's face, met by the camera ray — the face's plane is where the ray
 * reaches it, the oval an ellipse there (`half` either side, `bottom` to
 * `top` up) — full of swirling energy round a darker heart, its rim burning
 * bright with sparkles flowing round it, a faint halo off its edge; and its
 * foot's glow on the floor in front. It opens from its centre (`open`), and
 * flares as something goes through (`flare`).
 *
 * Seen from behind its face (the camera over the wall's other side) there is
 * no oval: the wall's top hides it. Seen straight down it is thin, as every
 * face is: its window on the floor (render/portal-views.ts), its light and
 * its sparks carry it there.
 *
 * The quad lies on the floor round the portal (uEnt.z 0), large enough for
 * the oval's projection; it writes the depth of what it draws (the oval's
 * height), so what stands in front of it along the ray covers it.
 *
 * uP[0]: centre xy on the face's line, outward normal xy; uP[1]: half width,
 * bottom, top, open 0..1; uP[2]: rim rgb, seed; uP[3]: core rgb, flare 0..1.
 */
import { ENTITY_PRELUDE } from "./entity-common";

export const PORTAL_FS = /* glsl */ `${ENTITY_PRELUDE}
void main() {
  vec2 c = uP[0].xy;
  vec2 n = uP[0].zw;
  vec2 t = vec2(-n.y, n.x);
  float open = clamp(uP[1].w, 0.0, 1.0);
  float halfW = max(uP[1].x * open, 1e-3);
  float zc = 0.5 * (uP[1].y + uP[1].z);
  float hz = max(0.5 * (uP[1].z - uP[1].y) * open, 1e-3);
  vec3 rim = uP[2].rgb;
  vec3 core = uP[3].rgb;
  float flare = uP[3].w;
  float time = TIME + uP[2].w * 13.0;
  // The camera ray through this pixel: its floor point, and how far it moves in plan per metre up.
  vec2 w = vWorld - uCam.xy;
  vec2 ro = uCam.xy + w * (CAM_H / (CAM_H - uEnt.z));
  vec2 rd = -w / (CAM_H - uEnt.z);
  vec3 col = vec3(0.0);
  float a = 0.0;
  float depthZ = 0.0;
  bool hit = false;
  // The oval: where the ray reaches the face's plane, from its front.
  float dn = dot(rd, n);
  if (dot(uCam.xy - c, n) > 0.0 && dn > 1e-5) {
    float h = dot(c - ro, n) / dn;
    vec2 p = ro + rd * h;
    float u = dot(p - c, t);
    vec2 e = vec2(u / halfW, (h - zc) / hz);
    float r = length(e);
    if (r < 1.22 && h > -0.05 && h < 2.18) {
      float px = max(fwidth(r), 1e-3);
      float ang = atan(e.y, e.x);
      float swirl = fbm(vec2(ang * 2.2 + r * 4.5 - time * 2.4, r * 3.2 - time * 0.8), 3);
      float s = clamp(swirl * 0.55 + 0.5, 0.0, 1.0);
      float threads = pow(s, 3.0);
      // Inside: the deep colour stirred by brighter threads, darker at the heart, brightening toward the rim.
      vec3 inner = core * (0.45 + 0.9 * s) * (0.55 + 0.6 * smoothstep(0.0, 0.9, r)) + rim * threads * 0.55;
      // The rim: a hot band with sparkles running round it.
      float band = smoothstep(0.8, 0.965, r) * (1.0 - smoothstep(0.985, 1.0 + px, r));
      float sparkle = pow(max(0.0, sin(ang * 14.0 - time * 7.0) * 0.5 + 0.5), 12.0) + pow(max(0.0, sin(ang * 23.0 + time * 5.0) * 0.5 + 0.5), 16.0);
      vec3 edgeCol = rim * (1.6 + 1.2 * sparkle + 1.5 * flare);
      float inside = 1.0 - smoothstep(1.0 - px, 1.0 + px, r);
      col = mix(inner * (1.0 + flare), edgeCol, band) * inside;
      a = inside;
      // A halo off its edge (additive).
      col += rim * exp(-max(r - 1.0, 0.0) * 14.0) * step(1.0, r) * (0.45 + 0.4 * flare);
      if (a > 0.002) {
        hit = true;
        depthZ = h;
        col = warFogAt(col, p + n * 0.06, h);
      }
    }
  }
  // Its foot's glow on the floor just in front of it.
  float fw = dot(ro - c, n);
  if (!hit && fw > 0.0) {
    float fu = dot(ro - c, t) / halfW;
    float g = exp(-fw / 0.25) * exp(-fu * fu * 1.8) * (0.12 + 0.3 * flare) * open;
    col += warFogAt(rim * g, ro, 0.0);
  }
  if (a < 0.002 && dot(col, vec3(1.0)) < 0.002) discard;
  outColor = vec4(col, a);
  gl_FragDepth = depthOf(depthZ + (hit ? 0.02 : 0.0));
}
`;
