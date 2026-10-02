/**
 * No glow at night (render/glsl/entity-soldier-light.ts; client/rig/draw.ts MARK): four stills on Dust Yard's
 * courtyard at night, the player's torch off and everyone else a puppet standing still with its own off.
 *
 * - `low`: the scene the owner sent — two soldiers a few metres apart, the moon low (MOON_LOW): the enemy lit by the
 *   world's light alone, hard to make out because it is dark; the player's own body with its quiet mark;
 * - `full`: the same under a full moon;
 * - `lamp`: an enemy in the floodlight's pool, the moon low: lit by the lamp;
 * - `firing`: an enemy a few metres off in the frame of its muzzle's flash, a friend beside the player (its quiet
 *   mark, its name), the moon low.
 *
 * Who is drawn is the fog of war's, as it was; each still's facts are printed.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";
import { FIRE, hold, stepUntil, warmUp } from "./effects-kit";
import { frameAt, js, put, recruit, stage } from "./signature-kit";

/** "The moon low": a sliver. */
const MOON_LOW = 0.15;
/** Where a body nobody asks about waits: an enemy in the east spawn room, behind its walls; a friend out of the frame, in the south-west. */
const PARK = { x: 58.5, y: 12.5 } as const;
const PARK_FRIEND = { x: 5.5, y: 30.5 } as const;

function check(ok: boolean, label: string): void {
  console.log(`[night-bodies] ${ok ? "ok" : "FAILED"}: ${label}`);
  if (!ok) fail(label);
}

const moonlight = (page: Page, m: number): Promise<unknown> => run(page, `(() => { const g = __scrim.game; g.settings.moonlight = ${m}; g.applySettings(); })()`);

/** What the sim and the picture say of soldiers `ids` now: lit or not, how much of each the fog of war shows, how far off, whether a name stands over it. */
async function told(page: Page, label: string, ids: readonly number[]): Promise<void> {
  const facts = (await run(
    page,
    `(() => { const g = __scrim.game; const me = g.sim.soldier(g.localId);
      return ${js(ids)}.map((id) => { const s = g.sim.soldier(id); const tag = document.querySelector('.nametag[data-id="' + id + '"]');
        return { id, name: s.name, lit: s.lit, seen: +(__scrim.ext.soldier.seen(id) ?? 0).toFixed(2), d: +Math.hypot(s.x - me.x, s.y - me.y).toFixed(1), tag: !!tag }; }); })()`,
  )) as { id: number; name: string; lit: boolean; seen: number; d: number; tag: boolean }[];
  console.log(`[night-bodies] ${label}: ${js(facts)}`);
  for (const f of facts) check(f.seen > 0.4, `${label}: ${f.name}, ${f.d} m off, is in the picture`);
}

export const NIGHT_BODIES_SCENARIOS: Scenarios = {
  async "night-bodies"(page, snap) {
    const [me, foe] = (await stage(page, { time: "night", keepBots: 1, ai: false, god: true })) as [number, number];
    const friend = await recruit(page, 0, "Hawk");
    const others = [foe, friend];
    /**
     * Everyone a puppet with its torch off and no spawn protection left (its halo is a light of its own:
     * client/systems/spawn-guard-fx.ts); those of `at` placed (x, y, aim), the rest parked out of the frame.
     */
    const place = async (at: Readonly<Record<number, readonly [number, number, number]>>, player: readonly [number, number, number]): Promise<void> => {
      for (const id of others) {
        const p = at[id] ?? (id === friend ? [PARK_FRIEND.x, PARK_FRIEND.y, 0] : [PARK.x, PARK.y, 0]);
        await put(page, id, p[0]!, p[1]!, p[2]!);
      }
      await put(page, me, player[0], player[1], player[2]);
      await run(
        page,
        `(() => { const g = __scrim.game; for (const id of ${js([me, ...others])}) { const s = g.sim.soldier(id); s.flashlight = false; s.spawnGuard = 0; if (id !== ${me}) g.puppets.set(id, {}); } })()`,
      );
      await run(page, `__scrim.setAim(${player[0] + 12 * Math.cos(player[2])}, ${player[1] + 12 * Math.sin(player[2])})`);
      await hold(page, 0.6);
    };

    // The owner's scene: two soldiers 3.5 m apart on the open sand — the moon low, then full.
    await moonlight(page, MOON_LOW);
    await place({ [foe]: [24, 19.5, Math.PI] }, [20.5, 19.5, 0]);
    await warmUp(page);
    await told(page, "low", [foe]);
    await frameAt(page, snap, "low", null);
    await moonlight(page, 1);
    await hold(page, 0.6);
    await told(page, "full", [foe]);
    await frameAt(page, snap, "full", null);
    await moonlight(page, MOON_LOW);

    // An enemy under the floodlight, the player off in the dark.
    await place({ [foe]: [40.5, 15.5, 2.4] }, [32.5, 22.5, -0.72]);
    await told(page, "lamp", [foe]);
    await frameAt(page, snap, "lamp", [36.5, 19, 15]);

    // An enemy 4.5 m off firing past the player — the frame of its flash —, a friend beside the player.
    await place({ [foe]: [19, 19.5, -0.9], [friend]: [13.6, 20.9, 0] }, [14.5, 19.5, 0]);
    await run(page, `__scrim.game.puppets.set(${foe}, { buttons: ${FIRE}, aimAngle: -0.9 })`);
    const shots = (await run(page, "__scrim.ext.effects.stats().events.shot || 0")) as number;
    await stepUntil(page, `(fx().events.shot || 0) > ${shots}`, 2);
    await run(page, `__scrim.game.puppets.set(${foe}, {})`);
    await told(page, "firing", [foe, friend]);
    await frameAt(page, snap, "firing", [17, 19.5, 12]);
    await run(page, "__scrim.camera(null)");
  },
};
