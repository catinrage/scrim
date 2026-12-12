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

/** Material m's finish (FINISH_*). */
int mFinish(int m) { return int(mdl(m, MAT_X + 1).y + 0.5); }

/**
 * Material m at hit h: n the world normal (glass reads its angle), anim the part's animation and animA the draw's
 * (action, light, spin, heat); px a pixel in the drawing space.
 */
MLook mMaterial(int m, MHit h, vec3 n, int anim, vec4 animA, float px) {
  // Its texels: row m of the atlas's material columns.
  vec4 m0 = mdl(m, MAT_X);
  vec4 m1 = mdl(m, MAT_X + 1);
  MLook l;
  l.alb = m0.rgb;
  l.spec = m0.a;
  l.gloss = m1.x;
  l.emi = vec3(0.0);
  // How much of it is there: a clear plate (polycarbonate) lets most of what is behind it through.
  l.a = 1.0 - mdl(m, MAT_X + 2).w;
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
  } else if (finish == FINISH_FABRIC) {
    // Woven cloth (an armour's cordura, canvas, jute): its ripstop grid (\`grain\` cells a metre) of heavier threads
    // and the fine crossing of the weave in each cell; only close up.
#ifndef MODEL_HELD
    vec2 w = vec2(q.x + q.z * 0.6, q.y - q.z * 0.6) * max(grain, 1.0);
    float grid = smoothstep(px * 2.0, px * 5.0, 1.0 / max(grain, 1.0));
    if (grid > 0.01) {
      vec2 f = abs(fract(w) - 0.5);
      float rip = smoothstep(0.36, 0.46, max(f.x, f.y));
      float thread = sin(w.x * 25.13) * sin(w.y * 25.13) * smoothstep(px * 2.0, px * 5.0, 0.25 / max(grain, 1.0));
      l.alb *= 1.0 + grid * (0.13 * rip + 0.07 * thread);
    }
#endif
  } else if (finish == FINISH_HEX) {
    // A stealth suit's weave (as the soldier's CAMO_HEX: render/glsl/entity-soldier-skins.ts weave): hexagonal cells,
    // their ridges a shade darker, a sheen band running over them; the cells only close up.
#ifndef MODEL_HELD
    vec2 hq = vec2(q.x + q.z * 0.6, q.y - q.z * 0.6) * max(grain, 1.0);
    vec2 ha = mod(hq, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 hb = mod(hq - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 hc = abs(dot(ha, ha) < dot(hb, hb) ? ha : hb);
    float ridge = (1.0 - smoothstep(0.03, 0.09, 0.5 - max(dot(hc, vec2(0.5, 0.866)), hc.x))) * smoothstep(px * 1.5, px * 4.0, 1.0 / max(grain, 1.0));
    float sheen = smoothstep(0.8, 1.0, sin(q.y * 9.0 + q.x * 4.0 - TIME * 1.7));
    l.alb *= (1.0 - 0.32 * ridge) * (1.0 + (0.35 + 1.6 * ridge) * sheen);
#endif
  } else if (finish == FINISH_GLASS) {
    // The coating's tint, stronger at a glancing look, lit by the sky.
    float glance = 1.0 - clamp(n.z, 0.0, 1.0);
    l.emi = mdl(m, MAT_X + 3).rgb * (0.35 + 1.3 * glance) * (0.25 + dot(uSky.rgb, vec3(0.3, 0.5, 0.2)));
#ifndef MODEL_HELD
    // Dust on automotive glass. The reflected band shifts as the pane turns
    // under the sky, while the rubber seal and grit stay fixed to its rim.
    if (grain > 0.0) {
      float uv = q.x + 0.37 * q.y + 0.29 * n.y;
      float sky = smoothstep(-0.2, 0.24, uv);
      float band = 1.0 - smoothstep(0.016, 0.087, abs(uv - 0.1));
      float seal = smoothstep(0.014, 0.027 + px, h.edge);
      float grit = vnoise(q.xy * grain);
      l.emi *= seal * (0.32 + 1.38 * sky + 1.1 * band + 0.23 * grit);
      l.alb *= 0.4 + seal * (0.45 + 0.5 * grit);
      l.alb += vec3(0.1, 0.068, 0.036) * grit * seal * exp(-h.edge * 23.0);
    }
#endif
  } else if (finish == FINISH_EMISSIVE) {
    l.emi = mdl(m, MAT_X + 3).rgb;
  } else if (finish == FINISH_LIVERY) {
    // Paint in the draw's colour (a vehicle's livery: the material's albedo tints it).
    l.alb *= gLivery;
#ifndef MODEL_HELD
    // Vehicle panels. Large patches of sun fade, road grit caught in the
    // seams and the occasional scrape through the paint to the primer.
    vec2 uv = q.xy + q.z * vec2(0.51, 0.87);
    float fade = vnoise(uv * 5.2);
    float dirt = vnoise(uv * 37.0);
    float fine = 1.0 - smoothstep(0.006, 0.025, px);
    float grainy = (hashF(uv * 280.0) - 0.5) * fine;
    float seam = exp(-h.edge * 18.0);
    float mud = smoothstep(0.46, 1.16, 0.5 * fade + 0.51 * dirt + 0.43 * seam + 0.25 * grainy);
    float chip = smoothstep(0.81, 0.99, dirt * seam + 0.36 * grainy);
    float streak = vnoise(uv * vec2(6.0, 174.0));
    float scrape = smoothstep(0.8, 0.94, streak) * smoothstep(0.58, 0.84, dirt) * fine;
    l.alb *= 0.76 + 0.36 * fade + 0.17 * grainy;
    l.alb = mix(l.alb, vec3(0.165, 0.11, 0.063), mud * 0.61);
    l.alb = mix(l.alb, mdl(m, MAT_X + 2).rgb, max(chip, scrape));
    l.alb *= 1.0 - 0.36 * seam;
    l.spec *= 1.0 - 0.77 * mud;
#endif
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
    if (finish == FINISH_PAINT || finish == FINISH_LIVERY) w = smoothstep(0.3, 0.42, w);
    l.alb = mix(l.alb, mdl(m, MAT_X + 2).rgb, w);
    l.spec = mix(l.spec, max(l.spec, 0.7), w);
  }
  if (anim == ANIM_LIGHT) l.emi = mdl(m, MAT_X + 3).rgb * animA.y;
  // A tail lamp (a vehicle's): bright under the brakes, a dim running light with the lights on.
  else if (anim == ANIM_BRAKE) l.emi = mdl(m, MAT_X + 3).rgb * max(animA.x, animA.y * 0.28);
  else if ((anim == ANIM_HEAT || anim == ANIM_SPIN) && animA.w > 0.12) {
    // Hot steel (a barrel after a long burst; rotary barrels heat as they spin): a dull red that brightens to orange.
    float heat = animA.w;
    vec3 hot = mix(vec3(0.85, 0.05, 0.008), vec3(2.5, 0.72, 0.1), smoothstep(0.35, 1.0, heat));
    l.emi += hot * heat * heat * heat * 0.5;
    l.alb *= 1.0 - 0.45 * smoothstep(0.3, 0.9, heat);
  }
#ifndef MODEL_HELD
  if (gScorch > 0.0) {
    // A burnt-out hull: soot over everything, rust where the paint burnt off, the glass and the lamps dead; while it
    // burns, embers glowing through the char.
    float n1 = vnoise(q.xy * 6.0 + q.z * 4.0);
    float n2 = vnoise(q.yz * 31.0 + q.x * 17.0);
    vec3 soot = mix(vec3(0.016, 0.014, 0.013), vec3(0.17, 0.075, 0.035), smoothstep(0.52, 0.8, n1)) * (0.65 + 0.7 * n2);
    l.alb = mix(l.alb, soot, gScorch * 0.94);
    l.spec *= 1.0 - 0.85 * gScorch;
    l.gloss = mix(l.gloss, 5.0, gScorch);
    l.emi *= 1.0 - gScorch;
    if (gEmbers > 0.0) {
      float e = vnoise(q.xy * 9.0 + q.z * 5.0 + vec2(uCam2.y * 0.9, -uCam2.y * 0.6));
      float f = 0.75 + 0.25 * sin(uCam2.y * 7.0 + q.x * 13.0);
      l.emi += vec3(2.8, 0.75, 0.12) * gEmbers * smoothstep(0.6, 0.9, e) * f;
    }
  }
  if (gGhost > 0.5) {
    // A plan held up (a builder's): no surface of its own — light in the plan's colour, green where it may stand
    // and red where it may not, brighter where it turns from the eye, breathing.
    vec3 tint = gGhost > 1.5 ? vec3(1.0, 0.13, 0.08) : vec3(0.16, 1.0, 0.4);
    l.alb = tint * 0.04;
    l.emi = tint * (0.2 + 0.55 * (1.0 - clamp(n.z, 0.0, 1.0))) * (0.85 + 0.15 * sin(uCam2.y * 4.5));
    l.spec = 0.0;
  }
#endif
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
  } else if (detail == DETAIL_TREAD) {
    float rho = length(q.yz) / max(r, 1e-4);
    if (h.face != 0) {
      // A wheel's side: the tyre's wall, the steel rim inside it with its holes, the hub and its nuts (they turn).
      float rim = 1.0 - smoothstep(0.6, 0.64, rho);
      l.alb = mix(l.alb, vec3(0.26, 0.27, 0.28), rim);
      l.spec = mix(l.spec, 0.7, rim);
      l.gloss = mix(l.gloss, 34.0, rim);
      float a = atan(q.z, q.y);
      float fade = smoothstep(px * 1.5, px * 3.0, 0.2 * r);
      float holes = (1.0 - smoothstep(0.3, 0.42, abs(fract(a * 0.9549 + 0.25) - 0.5) * 2.0)) * step(0.32, rho) * step(rho, 0.5) * fade;
      l.alb *= 1.0 - 0.85 * holes;
      float hub = 1.0 - smoothstep(0.17, 0.2, rho);
      l.alb = mix(l.alb, vec3(0.1, 0.1, 0.11), hub);
      // The lip of the rim, a bright ring.
      l.alb += vec3(0.12) * (1.0 - smoothstep(0.0, 0.04, abs(rho - 0.62))) * fade;
    } else {
      // A tyre's lugs: chevrons across its width, n round it (they turn with the wheel), on its running face.
      float fade = smoothstep(px * 1.5, px * 3.5, 6.2832 * r / max(n, 1.0));
      float v = fract(around * n + abs(u - 0.5) * 0.9) - 0.5;
      float groove = (1.0 - smoothstep(0.12, 0.26, abs(v))) * fade * step(0.06, u) * step(u, 0.94);
      l.alb *= 1.0 - 0.6 * groove;
      l.spec *= 1.0 - 0.5 * groove;
      nq.yz += vec2(-q.z, q.y) / max(r, 1e-4) * sign(v) * groove * 0.35;
    }
  }
}
`;
