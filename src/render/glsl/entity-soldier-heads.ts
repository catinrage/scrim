/**
 * The soldier's headgear, one per skin (soldier track; the skin's HEADGEAR,
 * entity-soldier-skins.ts), in the team's colour — the head is what the
 * camera sees first — and each a different shape from above:
 *
 *  - shemagh: cloth wound round the head, its tail down the back (Desert Raiders);
 *  - hood: a cowl over a balaclava, its back falling onto the shoulders (Street Crew);
 *  - headwrap: a tight wrap knotted at the back, its two tails flying (Guerrilla);
 *  - cap: a baseball cap, its bill out over the brow, shades under it (Mercenary);
 *  - helmet: a helmet with a night-vision mount and side rails (Task Force);
 *  - visor: a bigger riot helmet, its smoked shield raised across the brow (Urban SWAT);
 *  - fur hood: a parka hood framing the face in a white fur ruff (Arctic);
 *  - boonie: a wide floppy brim in camo bound in the team's colour, round a crown in it (Recon);
 *  - balaclava: a tight black knit, a head torch's strap round it in the crew's colour and its lamp at the brow (the thieves);
 *  - peak: a peaked cap, its glossy visor, its flat crown piped in the firm's colour, a badge (the guards).
 *  - skull: no headgear at all — a bare skull, its sockets dark (an actor's look: a skeleton).
 *
 * fh / rh / uh: the head's axes (forward, right, up); bob: the head's scale pulse.
 *
 * Each is a shader feature (render/shader-features.ts `HEAD_<NAME>`): where FXC compiles, a match's programs hold only
 * the headgear its teams' kits and its actors wear. A new one is wrapped the same way.
 */
export const SOLDIER_HEADS = /* glsl */ `
void headgear(inout Surf s, vec3 head, vec3 fh, vec3 rh, vec3 uh, float bob, float time, float seed, float px) {
  float k = 1.0 + bob;
#ifndef NO_HEAD_SKULL
  if (HEADGEAR == HEAD_SKULL) {
    // A bare skull, its face turned well up to the camera overhead (level, the dome would hide it): the dome, two
    // sockets dark under the brow, the nose's hole between and under them.
    Hit d = ellipsoid(head + uh * 0.014, fh, rh, uh, vec3(0.102, 0.094, 0.1) * k, px);
    float socket = 1.0 - smoothstep(0.13, 0.2, length(vec2(abs(d.q.y) - 0.33, d.q.z - 0.62)));
    float nose = 1.0 - smoothstep(0.05, 0.1, length(vec2(d.q.y, d.q.z - 0.34)));
    layHit(s, d, FACE * (1.0 - 0.9 * step(0.0, d.q.x) * max(socket, nose)), vec3(0.0), 0.3, 24.0);
    return;
  }
#endif
#ifndef NO_HEAD_SHEMAGH
  if (HEADGEAR == HEAD_SHEMAGH) {
    // The tail hangs down the back of the neck (from above: a fold behind the head, not a spike).
    Hit tail = tube(head - fh * 0.09 - uh * 0.05, head - fh * 0.13 - uh * 0.26 + rh * (0.025 * sin(time * 2.1 + seed * 6.0)), 0.04, 0.03, px);
    layHit(s, tail, TEAM * 0.62, TEAM_EMI * 0.6, 0.05, 10.0);
    Hit w = ellipsoid(head + uh * 0.02, fh, rh, uh, vec3(0.13, 0.121, 0.106) * k, px);
    // Cloth wound round and round: folds running at a slant, a knot at the back.
    float wind = w.q.z * 3.2 + atan(w.q.y, w.q.x) * 0.32;
    float fold = sin(wind * TAU);
    float knot = smoothstep(-0.6, -0.85, w.q.x) * smoothstep(0.5, 0.1, abs(w.q.y));
    vec3 c = TEAM * (0.86 + 0.16 * fold) * (1.0 - 0.2 * knot);
    vec3 n = normalize(w.n + uh * cos(wind * TAU) * 0.25 * (1.0 - knot));
    lay(s, w.a, w.z, n, c, TEAM_EMI, 0.15, 12.0);
    // The eyes' slit where the wrap leaves the face open.
    float slit = step(0.6, w.q.x) * (1.0 - smoothstep(0.08, 0.14, abs(w.q.z + 0.05)));
    lay(s, w.a * slit, w.z + 0.001, w.n, SKIN * 0.6, vec3(0.0), 0.2, 20.0);
    return;
  }
#endif
#ifndef NO_HEAD_HOOD
  if (HEADGEAR == HEAD_HOOD) {
    // The hood's back lies on the shoulders; the cowl over the head, open on the balaclava's eye slit.
    Hit back = tube(head - fh * 0.06 - uh * 0.03, head - fh * 0.15 - uh * 0.22, 0.09, 0.105, px);
    layHit(s, back, TEAM * (0.66 + 0.08 * sin(back.s * 14.0 + back.q.z * 20.0)), TEAM_EMI * 0.7, 0.05, 10.0);
    Hit h = ellipsoid(head + uh * 0.012 - fh * 0.012, fh, rh, uh, vec3(0.142, 0.133, 0.122) * k, px);
    float seam = 1.0 - smoothstep(0.02, 0.05, abs(h.q.y));
    float open = smoothstep(0.52, 0.66, h.q.x) * (1.0 - smoothstep(0.42, 0.55, abs(h.q.y))) * (1.0 - smoothstep(0.1, 0.3, h.q.z));
    float hem = smoothstep(0.42, 0.52, h.q.x) * (1.0 - open) * (1.0 - smoothstep(0.1, 0.35, h.q.z));
    vec3 c = TEAM * (0.8 + 0.14 * vnoise(h.q.yz * 16.0)) * (1.0 - 0.3 * seam);
    c = mix(c, TEAM * 0.5, hem);
    float slit = open * (1.0 - smoothstep(0.05, 0.1, abs(h.q.z + 0.12))) * (1.0 - smoothstep(0.26, 0.34, abs(h.q.y)));
    c = mix(c, mix(FACE, SKIN * 0.7, slit), open);
    layHit(s, h, c, TEAM_EMI * (1.0 - open), 0.06, 10.0);
    return;
  }
#endif
#ifndef NO_HEAD_HEADWRAP
  if (HEADGEAR == HEAD_HEADWRAP) {
    // A tight wrap over the head, the face bare under the brow, a knot at the back and two tails flying from it.
    vec3 knot = head - fh * 0.1 + uh * 0.03;
    float sway = 0.03 * sin(time * 2.6 + seed * 5.0);
    Hit t1 = tube(knot, knot - fh * 0.14 - uh * 0.07 - rh * (0.05 + sway), 0.024, 0.014, px);
    Hit t2 = tube(knot, knot - fh * 0.12 - uh * 0.09 + rh * (0.06 - sway), 0.022, 0.012, px);
    layHit(s, t1, TEAM * 0.7, TEAM_EMI * 0.6, 0.05, 10.0);
    layHit(s, t2, TEAM * 0.62, TEAM_EMI * 0.6, 0.05, 10.0);
    Hit w = ellipsoid(head + uh * 0.018, fh, rh, uh, vec3(0.11, 0.104, 0.094) * k, px);
    float brow = smoothstep(-0.08, 0.06, w.q.z) + (1.0 - smoothstep(0.2, 0.45, w.q.x));
    float wrap = clamp(brow, 0.0, 1.0);
    float band = sin((w.q.z * 2.6 + atan(w.q.y, w.q.x) * 0.2) * TAU);
    vec3 c = mix(FACE, TEAM * (0.84 + 0.12 * band), wrap);
    float knotted = smoothstep(-0.65, -0.9, w.q.x) * smoothstep(0.45, 0.1, abs(w.q.y));
    c *= 1.0 - 0.25 * knotted;
    lay(s, w.a, w.z, w.n, c, TEAM_EMI * wrap, 0.12, 12.0);
    return;
  }
#endif
#ifndef NO_HEAD_CAP
  if (HEADGEAR == HEAD_CAP) {
    // Shades over the eyes, the bill out over them, the crown's six panels and its button.
    Hit shades = ellipsoid(head + fh * 0.072 - uh * 0.012, fh, rh, uh, vec3(0.03, 0.084, 0.022) * k, px);
    layHit(s, shades, GEAR, vec3(0.0), 0.9, 70.0);
    Hit bill = ellipsoid(head + fh * 0.118 + uh * 0.026, fh, rh, uh, vec3(0.085, 0.09, 0.013) * k, px);
    float under = smoothstep(0.1, -0.3, bill.q.z);
    layHit(s, bill, TEAM * mix(0.72, 0.4, under), TEAM_EMI * 0.8, 0.12, 16.0);
    Hit cr = ellipsoid(head + uh * 0.036, fh, rh, uh, vec3(0.104, 0.098, 0.074) * k, px);
    float panel = 1.0 - smoothstep(0.015, 0.04, abs(fract(atan(cr.q.y, cr.q.x) * (3.0 / PI)) - 0.5) * (1.0 - cr.q.z));
    float button = 1.0 - smoothstep(0.12, 0.2, length(cr.q.xy));
    float band = smoothstep(-0.25, -0.45, cr.q.z);
    vec3 c = TEAM * (0.86 + 0.1 * vnoise(cr.q.xy * 18.0)) * (1.0 - 0.18 * panel * (1.0 - button));
    c = mix(c, TEAM * 0.55, max(button * step(0.8, cr.q.z), band));
    layHit(s, cr, c, TEAM_EMI, 0.1, 14.0);
    return;
  }
#endif
#ifndef NO_HEAD_VISOR
  if (HEADGEAR == HEAD_VISOR) {
    // A big riot helmet in the team's colour, its smoked face shield raised over the front of the dome (from above: a
    // glossy black band across the brow), a dark rim.
    Hit h = ellipsoid(head + uh * 0.036, fh, rh, uh, vec3(0.152, 0.142, 0.126) * k, px);
    float rim = smoothstep(-0.1, -0.3, h.q.z);
    float ridge = 1.0 - smoothstep(0.03, 0.06, abs(h.q.y));
    vec3 c = TEAM * (0.8 + 0.2 * vnoise(h.q.xy * 10.0));
    c = mix(c, TEAM * 0.6, ridge * 0.5);
    c = mix(c, vec3(0.02), rim);
    layHit(s, h, c, TEAM_EMI * (1.0 - rim), 0.55, 40.0);
    Hit v = ellipsoid(head + uh * 0.036 + fh * 0.012, fh, rh, uh, vec3(0.16, 0.152, 0.136) * k, px);
    float shield = smoothstep(0.22, 0.34, v.q.x) * smoothstep(-0.3, -0.15, v.q.z);
    float edge = smoothstep(0.22, 0.34, v.q.x) * (1.0 - smoothstep(0.34, 0.46, v.q.x));
    lay(s, v.a * shield, v.z, v.n, mix(GEAR, STRAP, edge), vec3(0.0), 1.0, 90.0);
    return;
  }
#endif
#ifndef NO_HEAD_FURHOOD
  if (HEADGEAR == HEAD_FURHOOD) {
    // The parka's hood in the team's colour; a thick fur ruff round the face (the face shows through its middle).
    Hit h = ellipsoid(head + uh * 0.012 - fh * 0.02, fh, rh, uh, vec3(0.148, 0.14, 0.13) * k, px);
    float seam = 1.0 - smoothstep(0.02, 0.05, abs(h.q.y));
    layHit(s, h, TEAM * (0.8 + 0.12 * vnoise(h.q.yz * 14.0)) * (1.0 - 0.25 * seam), TEAM_EMI, 0.05, 10.0);
    Hit r = ellipsoid(head + fh * 0.07 - uh * 0.006, fh, rh, uh, vec3(0.07, 0.165, 0.16) * k, px);
    float ring = length(r.q.yz);
    float hole = smoothstep(0.5, 0.62, ring);
    float fur = 0.72 + 0.4 * vnoise(vec2(atan(r.q.z, r.q.y) * 9.0, ring * 7.0 + r.q.x * 3.0));
    lay(s, r.a * hole, r.z, normalize(r.n + uh * 0.3), GEAR * fur, vec3(0.0), 0.02, 6.0);
    return;
  }
#endif
#ifndef NO_HEAD_BOONIE
  if (HEADGEAR == HEAD_BOONIE) {
    // A wide soft brim in camo, stitched in rings and bound at its edge in the team's colour; the crown the team's
    // colour above its band.
    Hit b = ellipsoid(head + uh * 0.008, fh, rh, uh, vec3(0.182, 0.178, 0.02) * k, px);
    float ring = length(b.q.xy);
    float stitch = 0.9 + 0.1 * step(0.5, fract(ring * 9.0));
    float binding = smoothstep(0.84, 0.9, ring);
    vec3 bc = mix(camo(GEAR, CAMO_WOODLAND, b.q.xy * 0.2 + seed) * stitch, TEAM * 0.75, binding);
    layHit(s, b, bc, TEAM_EMI * binding, 0.04, 8.0);
    Hit cr = ellipsoid(head + uh * 0.04, fh, rh, uh, vec3(0.108, 0.106, 0.086) * k, px);
    float band = smoothstep(-0.2, -0.4, cr.q.z);
    vec3 c = mix(TEAM * (0.84 + 0.1 * vnoise(cr.q.xy * 20.0)), STRAP, band);
    layHit(s, cr, c, TEAM_EMI * (1.0 - band), 0.05, 10.0);
    return;
  }
#endif
#ifndef NO_HEAD_BALACLAVA
  if (HEADGEAR == HEAD_BALACLAVA) {
    // A tight black knit over the whole head, open on the eyes; a head torch's strap round it in the crew's colour,
    // and its lamp at the brow, lit while the light is on.
    Hit h = ellipsoid(head + uh * 0.008, fh, rh, uh, vec3(0.106, 0.098, 0.1) * k, px);
    float slit = smoothstep(0.55, 0.68, h.q.x) * (1.0 - smoothstep(0.08, 0.14, abs(h.q.z + 0.1))) * (1.0 - smoothstep(0.5, 0.62, abs(h.q.y)));
    float harness = 1.0 - smoothstep(0.06, 0.1, abs(h.q.z - 0.46));
    vec3 c = mix(FACE * (0.85 + 0.3 * sin(h.q.y * 46.0)), SKIN * 0.7, slit);
    layHit(s, h, mix(c, TEAM * 0.8, harness), TEAM_EMI * harness, 0.05, 10.0);
    Hit lamp = ellipsoid(head + fh * 0.1 * k + uh * 0.036, fh, rh, uh, vec3(0.024, 0.032, 0.026) * k, px);
    float lens = step(0.35, lamp.q.x);
    layHit(s, lamp, mix(STRAP, GEAR, lens), vec3(3.0, 2.8, 2.2) * lens * uP[2].y, mix(0.3, 2.0, lens), 90.0);
    return;
  }
#endif
#ifndef NO_HEAD_PEAK
  if (HEADGEAR == HEAD_PEAK) {
    // A peaked cap: its visor's gloss out over the brow, a hand's width past the crown, its edge bound in the firm's
    // braid (from above the peak is a crescent in front of the crown: the braid is what shows of it against a dark
    // coat, and in the dark — which way the head is turned); the flat round crown in the collar's dark cloth, wider
    // than the head, piped at its edge in the firm's colour, the cap badge at its front.
    Hit peak = ellipsoid(head + fh * 0.122 + uh * 0.02, fh, rh, uh, vec3(0.076, 0.1, 0.012) * k, px);
    float braid = smoothstep(0.72, 0.88, length(peak.q.xy));
    layHit(s, peak, mix(vec3(0.012), TEAM, braid), TEAM_EMI * braid, 1.2, 80.0);
    Hit cr = ellipsoid(head + uh * 0.052 - fh * 0.004, fh, rh, uh, vec3(0.13, 0.126, 0.05) * k, px);
    float ring = length(cr.q.xy);
    float piping = smoothstep(0.78, 0.84, ring) * (1.0 - smoothstep(0.92, 0.98, ring));
    float badge = 1.0 - smoothstep(0.1, 0.15, length(cr.q.xy - vec2(0.6, 0.0)));
    vec3 c = mix(VEST * (0.86 + 0.14 * vnoise(cr.q.xy * 14.0)), TEAM, piping);
    lay(s, cr.a, cr.z, cr.n, mix(c, vec3(0.62, 0.6, 0.5), badge), TEAM_EMI * piping, mix(0.08, 1.4, badge), mix(12.0, 90.0, badge));
    return;
  }
#endif
#ifndef NO_HEAD_HELMET
  // The task force's helmet: the team's colour, a dark rim and side rails, a night-vision mount on the brow.
  Hit h = ellipsoid(head + uh * 0.03, fh, rh, uh, vec3(0.136, 0.125, 0.112) * k, px);
  float rim = smoothstep(-0.05, -0.25, h.q.z);
  float rail = (1.0 - smoothstep(0.05, 0.09, abs(h.q.z + 0.05))) * step(0.75, abs(h.q.y));
  vec3 c = TEAM * (0.85 + 0.25 * vnoise(h.q.xy * 12.0));
  c = mix(c, TEAM * 0.45, rim);
  c = mix(c, vec3(0.03), rail);
  layHit(s, h, c, TEAM_EMI * (1.0 - rail) * (1.0 - 0.5 * rim), 0.35, 28.0);
  // Night-vision mount on the brow.
  Hit mount = ellipsoid(head + fh * 0.115 + uh * 0.065, fh, rh, uh, vec3(0.03, 0.036, 0.026) * k, px);
  layHit(s, mount, vec3(0.03), vec3(0.0), 0.7, 50.0);
#endif
}
`;
