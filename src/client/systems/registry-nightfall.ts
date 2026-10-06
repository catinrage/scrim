/**
 * Nightfall's client systems (sim/teams/mode-nightfall.ts; own list: edit freely): its instruments on the HUD — the
 * sky, the calls, the rise (systems/nightfall/nightfall-system.ts) — and a body standing up Hollow, as it is seen
 * (systems/nightfall/rise-fx.ts). Its sounds are the audio's (audio/cues-nightfall.ts, audio/mode-sounds.ts).
 */
import type { SystemFactory } from "../system";
import { nightfallSystem } from "./nightfall/nightfall-system";
import { riseFxSystem } from "./nightfall/rise-fx";

export const NIGHTFALL_SYSTEMS: readonly SystemFactory[] = [nightfallSystem, riseFxSystem];
