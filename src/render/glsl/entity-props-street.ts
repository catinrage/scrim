/**
 * Street lamps (world+light track; Dust Valley's roads and squares): a
 * tapering steel pole on a concrete foot, an arm reaching out over the road
 * and the lamp's housing at its end, seen from above; at dusk the housing's
 * rim catches the lamp's own light and a halo blooms round it. The light is
 * a point light under the head (client/systems/map-lights.ts).
 *
 * STREET_FS. uP[0]: x, y (the pole), head height (m), arm length (m).
 * uP[1]: seed, glow 0..1, facing (rad: the arm's direction), scale.
 * uP[2]: light colour rgb (normalised), 0.
 * The quad lies on the floor over the pole and the arm.
 */
import { PROP_PRELUDE } from "./entity-props";

export const STREET_FS = /* glsl */ `${PROP_PRELUDE}
vec4 streetLamp(vec2 c, float zh, float arm, float glowAmt, vec3 lc, float face, float s, out float zOut) {
  vec4 col = vec4(0.0);
  zOut = 0.0;
  vec3 n;
  vec3 l;
  vec2 fwd = vec2(cos(face), sin(face));
  vec2 hc = c + fwd * arm;
  vec3 steel = vec3(0.34, 0.35, 0.34);
  // The housing: a flat box at the arm's end, its underside the (unseen) lamp; the rim lit by it.
  float zHead = hitBox(hc, face, vec2(0.34, 0.15) * s, zh - 0.16, zh, n, l);
  if (zHead > 0.0) {
    vec3 p = rayPoint(zHead);
    float rim = n.z > 0.5 ? 1.0 - smoothstep(0.0, 0.05, min(0.34 * s - abs(l.x), 0.15 * s - abs(l.y))) : 1.0;
    float ridge = n.z > 0.5 ? smoothstep(0.1, 0.0, abs(l.y)) * 0.25 : 0.0;
    vec3 emi = lc * glowAmt * (n.z > 0.5 ? rim * 0.35 : 1.6);
    col = litLayer(steel * (0.9 + ridge), n, emi, 0.5, 40.0, 1.0, p);
    zOut = zHead;
  }
  // The arm, from the pole's top to the head.
  if (col.a < 0.99) {
    float zArm = hitBox(c + fwd * arm * 0.5, face, vec2(arm * 0.5, 0.035 * s), zh - 0.06, zh + 0.01, n, l);
    if (zArm > 0.0) {
      col = under(col, litLayer(steel * 0.85, n, vec3(0.0), 0.5, 30.0, 1.0, rayPoint(zArm)));
      zOut = max(zOut, zArm);
    }
  }
  // The pole, thinning upward, and its concrete foot.
  if (col.a < 0.99) {
    float zPole = hitCylinder(c, 0.075 * s, 0.0, zh + 0.03, n);
    if (zPole > 0.0) {
      vec3 p = rayPoint(zPole);
      float taper = mix(1.0, 0.8, p.z / zh);
      col = under(col, litLayer(steel * taper * (0.85 + 0.25 * vnoise(p.zz * 5.0 + uP[1].x * 9.0)), n, vec3(0.0), 0.5, 36.0, 1.0, p));
      zOut = max(zOut, zPole);
    }
  }
  if (col.a < 0.99) {
    float zFoot = hitCylinder(c, 0.2 * s, 0.0, 0.25, n);
    if (zFoot > 0.0) {
      vec3 p = rayPoint(zFoot);
      col = under(col, litLayer(vec3(0.58, 0.56, 0.52) * (0.85 + 0.2 * vnoise(p.xy * 17.0)), n, vec3(0.0), 0.05, 10.0, 1.0, p));
      zOut = max(zOut, zFoot);
    }
  }
  // The lamp's glow: a hot core under the head that blooms, a wide soft haze round it.
  float d = length(rayO + rayD * (zh - 0.2) - hc);
  gHalo += lc * glowAmt * (exp(-d * 5.0) * 1.1 + exp(-d * 1.4) * 0.12) * mistTransmit(vec3(hc, zh));
  return under(col, contactShadow(c, 0.25 * s, 0.3));
}

void main() {
  setupRay();
  vec2 c = uP[0].xy;
  gSkipCaster = c;
  float zOut;
  vec4 col = streetLamp(c, uP[0].z, uP[0].w, uP[1].y, uP[2].rgb, uP[1].z, uP[1].w, zOut);
  propOut(col, c, zOut);
}
`;
