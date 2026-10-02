/**
 * No glow at night (render/glsl/entity-soldier-light.ts, entity-soldier-skins.ts, entity-soldier-shadow.ts;
 * client/rig/draw.ts MARK): a soldier in the dark is lit by the world's light like everything else — the night raises
 * neither its team colour's own emission nor its rim, and its ring does not glow —, while the local player's own body
 * and its friends' keep a quiet mark. Who is drawn is not this file's: the fog of war's rule is as it was.
 */
import { describe, expect, test } from "bun:test";
import { MARK, RING_GLOW } from "../src/client/rig/draw";
import type { FrameView } from "../src/render/frame";
import { SOLDIER_LIGHT } from "../src/render/glsl/entity-soldier-light";
import { SHADOW_FS } from "../src/render/glsl/entity-soldier-shadow";
import { SKIN_GLSL } from "../src/render/glsl/entity-soldier-skins";
import { headlessGame } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const DT = 1 / 60;
type Drawn = FrameView["entities"][number];

/** The player (10.5, 4.5), an enemy 3 m east of it and a friend 2 m south, on the range at `hour` under `moonlight`: what is drawn of each. */
function drawnAt(hour: number, moonlight: number): { marks: number[]; glows: number[] } {
  const { game, renderer } = headlessGame({ map: RANGE_DEF, bots: [1, 1], settings: { botsAi: false, timeOfDay: hour, moonlight } });
  const [me, foe, friend] = game.sim.state.soldiers;
  game.teleport(10.5, 4.5);
  game.teleport(13.5, 4.5, foe!.id);
  game.teleport(10.5, 6.5, friend!.id);
  // (Puppets keep their torches as they are set: off.)
  for (const s of game.authority.state.soldiers) {
    s.flashlight = false;
    if (s.id !== me!.id) game.puppets.set(s.id, {});
  }
  for (let i = 0; i < 40; i++) game.advance(DT);
  const frame = renderer.frames.at(-1)!;
  // Nearest the player first: its own body, the friend's, the enemy's.
  const by = (e: Drawn): number => Math.hypot(e.params[0]! - 10.5, e.params[1]! - 4.5);
  const sorted = (shader: string): Drawn[] => frame.entities.filter((e) => e.shader === shader).sort((a, b) => by(a) - by(b));
  // A body's uP[0].w says whose it is (MARK); its shadow's uP[1].z how much of the ring's old glow it keeps.
  return { marks: sorted("soldier").map((e) => e.params[3]!), glows: sorted("soldier-shadow").map((e) => +e.params[6]!.toFixed(3)) };
}

describe("whose body it is, for the shaders", () => {
  test("the player's own, a friend's and an enemy's: each is told apart, by day and by night alike", () => {
    const want = { marks: [MARK.Own, MARK.Friend, MARK.None], glows: [RING_GLOW[MARK.Own]!, RING_GLOW[MARK.Friend]!, 0] };
    for (const [hour, moon] of [[0, 0.15], [0, 1], [12, 1], [18, 0.15]] as const) expect(drawnAt(hour, moon)).toEqual(want);
  });

  test("an enemy's ring keeps none of the old glow; the player's own and a friend's keep less than half of it", () => {
    expect(RING_GLOW[MARK.None]).toBe(0);
    expect(RING_GLOW[MARK.Own]!).toBeLessThan(0.5);
    expect(RING_GLOW[MARK.Friend]!).toBeLessThanOrEqual(RING_GLOW[MARK.Own]!);
    expect(RING_GLOW[MARK.Friend]!).toBeGreaterThan(0);
  });
});

describe("the night raises nothing", () => {
  test("the team colour's own emission: the day's trace (more in a roof's shade by day), times what the body keeps of it", () => {
    expect(SKIN_GLSL).toContain("TEAM_EMI = TEAM * mix(0.025, 0.15, shade) * keep;");
    // The shade is the roof's, by day; at night a marked body keeps the trace and anyone else none.
    expect(SOLDIER_LIGHT).toContain("dim = coveredAt(base) * SHADE_DIM * (1.0 - dark);");
    expect(SOLDIER_LIGHT).toContain("palette(uP[0].z, dim, 1.0 - dark * (1.0 - gMark));");
    // (The old night glow — six times the day's — is nowhere.)
    expect(SKIN_GLSL).not.toContain("mix(0.025, 0.15, night)");
  });

  test("the rim: no stronger at night than by day, in the moon's colour and as faint as the moon — and only a marked body's is tinted", () => {
    // (`dim` is the roof's shade by day alone: the night is not in it.)
    expect(SOLDIER_LIGHT).toContain("l.rim = uP[2].x * (0.35 + 0.4 * dim);");
    expect(SOLDIER_LIGHT).not.toContain("max(night,");
    expect(SOLDIER_LIGHT).toContain("vec3(0.45, 0.58, 0.95) * moon + (TEAM * 2.0 + 0.1) * (gMark * MARK_EDGE), night)");
  });

  test("the ring: its glow at night is what its body's mark keeps of it; by day, in a roof's shade, as it was", () => {
    expect(SHADOW_FS).toContain("paint * 0.06 * max(night * uP[1].z, coveredAt(base) * SHADE_DIM * (1.0 - night))");
  });
});
