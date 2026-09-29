/**
 * How a model part's surface looks (P7b): its material (the atlas's row 0,
 * client/looks/model-materials.ts) — brushed metal, polymer stipple, wood
 * grain, chipped paint, rubber, coated glass with a glint, a glow —, its worn
 * edges, its animated glow (a weapon light, a hot barrel), and its surface
 * pattern (ribs, serrations, a frag grid, vent holes, knurling, muzzle slots,
 * the bore). Patterns and fine textures fade out where they would be smaller
 * than a few pixels, so a gun at play zoom does not shimmer.
 */
export const MODEL_MATERIALS = /* glsl */ `
/** A part's surface where the ray met it. */
struct MLook { vec3 alb; vec3 emi; float spec; float gloss; float a; };

/**
 * Material m at hit h: n the world normal (glass reads its angle), anim the part's animation and animA the draw's
 * (action, light, spin, heat); px a pixel in the drawing space.
 */
MLook mMaterial(int m, MHit h, vec3 n, int anim, vec4 animA, float px) {
  int at = m * MAT_TEXELS;
  vec4 m0 = mdl(0, at);
  vec4 m1 = mdl(0, at + 1);
  MLook l;
  l.alb = m0.rgb;
  l.spec = m0.a;
  l.gloss = m1.x;
  l.emi = vec3(0.0);
  // How much of it is there: a clear plate (polycarbonate) lets most of what is behind it through.
  l.a = 1.0 - mdl(0, at + 2).w;
  int finish = int(m1.y + 0.5);
  vec3 q = h.q;
  float grain = m1.w;
  if (finish == FINISH_METAL) {
    // Brushed along the part: streaks along x.
#ifndef MODEL_HELD
    float fine = smoothstep(px * 2.0, px * 6.0, 1.0 / max(grain, 1.0));
    if (fine > 0.01) {
      float st = vnoise(vec2(q.x * grain * 0.04, (q.y + q.z) * grain));
      l.alb *= 1.0 + (st - 0.5) * 0.35 * fine;
      l.gloss *= 1.0 + (st - 0.5) * 0.3 * fine;
    }
#endif
  } else if (finish == FINISH_WOOD) {
    // The grain's rings stay (they read at play zoom as the wood's tone); the flecks only close up.
#ifdef MODEL_HELD
    // In the hands: the rings waved by a sine, not noise.
    float wave = sin(q.x * 40.0 + (q.y + q.z) * 90.0) * 0.6;
#else
    float wave = gnoise(vec2(q.x * 14.0, (q.y + q.z) * 30.0));
#endif
    float ring = sin(((q.y + q.z) + q.x * 0.04) * grain * 6.2832 + wave * 2.6);
    l.alb *= mix(0.7, 1.12, 0.5 + 0.5 * ring);
#ifndef MODEL_HELD
    float fine = smoothstep(px * 1.5, px * 4.0, 0.004);
    if (fine > 0.01) l.alb *= 1.0 + (vnoise(vec2(q.x * 260.0, (q.y + q.z) * 70.0)) - 0.5) * 0.2 * fine;
#endif
  } else if (finish == FINISH_POLYMER || finish == FINISH_RUBBER) {
    // Stippled moulding, half a millimetre: only close up.
#ifndef MODEL_HELD
    float fine = smoothstep(px * 1.5, px * 5.0, 0.0006);
    if (fine > 0.01) l.alb *= 1.0 + (vnoise(vec2(q.x + q.z, q.y - q.z * 0.7) * 1800.0) - 0.5) * 0.2 * fine;
#endif
  } else if (finish == FINISH_GLASS) {
    // The coating's tint, stronger at a glancing look, lit by the sky.
    float glance = 1.0 - clamp(n.z, 0.0, 1.0);
    l.emi = mdl(0, at + 3).rgb * (0.35 + 1.3 * glance) * (0.25 + dot(uSky.rgb, vec3(0.3, 0.5, 0.2)));
  } else if (finish == FINISH_EMISSIVE) {
    l.emi = mdl(0, at + 3).rgb;
  }
  // Worn edges: bare metal where paint chips, a paler edge on polymer, polished steel on blued.
  float wear = m1.z;
  float e = 1.0 - smoothstep(0.0, 0.004 + px, h.edge);
  if (wear > 0.0 && e > 0.001) {
#ifdef MODEL_HELD
    float nz = hashF(q.xy * 420.0 + q.z * 170.0);
#else
    float nz = vnoise(q.xy * 420.0 + q.z * 170.0);
#endif
    float w = wear * e * smoothstep(0.2, 0.8, nz * 0.8 + e * 0.5);
    if (finish == FINISH_PAINT) w = smoothstep(0.3, 0.42, w);
    l.alb = mix(l.alb, mdl(0, at + 2).rgb, w);
    l.spec = mix(l.spec, max(l.spec, 0.7), w);
  }
  if (anim == ANIM_LIGHT) l.emi = mdl(0, at + 3).rgb * animA.y;
  else if ((anim == ANIM_HEAT || anim == ANIM_SPIN) && animA.w > 0.12) {
    // Hot steel (a barrel after a long burst; rotary barrels heat as they spin): a dull red that brightens to orange.
    float heat = animA.w;
    vec3 hot = mix(vec3(0.85, 0.05, 0.008), vec3(2.5, 0.72, 0.1), smoothstep(0.35, 1.0, heat));
    l.emi += hot * heat * heat * heat * 0.5;
    l.alb *= 1.0 - 0.45 * smoothstep(0.3, 0.9, heat);
  }
  return l;
}

/**
 * Pattern \`detail\`, n repeats, over a part of half length len and radius r (param: a bore's radius): darkens its
 * grooves and leans the part-frame normal nq into them.
 */
void mDetail(inout MLook l, inout vec3 nq, MHit h, int detail, float n, int shape, float len, float r, float param, float px) {
  vec3 q = h.q;
  float u = mAlong(q.x, len);
  float around = atan(q.z, q.y) / 6.2832;
  if (detail == DETAIL_RIBS || detail == DETAIL_SERRATE) {
    bool ribs = detail == DETAIL_RIBS;
    float fade = smoothstep(px * 2.5, px * 6.0, 2.0 * len / max(n, 1.0));
    float v = fract(u * n) - 0.5;
    float groove = (1.0 - smoothstep(ribs ? 0.12 : 0.05, ribs ? 0.3 : 0.15, abs(v))) * fade;
    l.alb *= 1.0 - (ribs ? 0.38 : 0.3) * groove;
    nq.x += sign(v) * groove * 0.5;
  } else if (detail == DETAIL_GRID) {
    bool ball = shape == SHAPE_BALL;
    vec2 c = ball ? vec2(atan(q.y, q.x) / 6.2832 * n, q.z / max(r, 1e-4) * n * 0.35) : vec2(u * n * 0.5, around * n);
    vec2 f = abs(fract(c) - 0.5);
    float fade = smoothstep(px * 1.5, px * 3.5, (ball ? r * 3.0 : 2.0 * len) / max(n, 1.0));
    float groove = (1.0 - smoothstep(0.03, 0.12, 0.5 - max(f.x, f.y))) * fade;
    l.alb *= 1.0 - 0.5 * groove;
    l.spec *= 1.0 - 0.5 * groove;
  } else if (detail == DETAIL_HOLES) {
    vec2 f = fract(vec2(u * n * 0.25, around * n)) - 0.5;
    float fade = smoothstep(px * 1.5, px * 3.5, 6.2832 * r / max(n, 1.0));
    float hole = (1.0 - smoothstep(0.17, 0.25, length(f * vec2(1.0, 1.2)))) * step(0.12, u) * step(u, 0.88) * fade;
    l.alb = mix(l.alb, vec3(0.006), hole);
    l.spec *= 1.0 - hole;
  } else if (detail == DETAIL_KNURL) {
    float s = n / max(2.0 * len, 1e-4);
    vec2 k = abs(fract(vec2(q.x + q.y + q.z, q.x - q.y - q.z) * s) - 0.5);
    float fade = smoothstep(px * 1.5, px * 3.5, 1.0 / max(s, 1.0));
    float groove = (1.0 - smoothstep(0.06, 0.18, min(k.x, k.y))) * fade;
    l.alb *= 1.0 - 0.35 * groove;
  } else if (detail == DETAIL_SLOTS) {
    float f = abs(fract(around * n) - 0.5);
    float fade = smoothstep(px * 1.5, px * 3.5, 6.2832 * r / max(n, 1.0));
    float slot = (1.0 - smoothstep(0.1, 0.18, f)) * step(0.3, u) * step(u, 0.9) * fade;
    l.alb = mix(l.alb, vec3(0.006), slot);
    l.spec *= 1.0 - slot;
  } else if (detail == DETAIL_BORE && h.face == 1) {
    float bore = 1.0 - smoothstep(param * 0.8, param, length(q.yz));
    l.alb = mix(l.alb, vec3(0.004), bore);
    l.spec *= 1.0 - bore;
  }
}
`;
