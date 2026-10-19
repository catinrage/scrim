/**
 * The drone track's client systems (own file: edit freely): the pilot's view — the camera on the drone, its eye, the
 * feed's look (systems/drone-view.ts) — and what the drone stirs and sheds: rotor wash, sparks, smoke, its crash
 * (systems/effects-drone.ts). Its renderers are client/renderers/drone.ts and drone-station.ts, its HUD
 * ui/drone-feed.ts, its sounds audio/drone-loops.ts and synth-drone.ts.
 */
import type { SystemFactory } from "../system";
import { droneViewSystem } from "./drone-view";
import { droneEffectsSystem } from "./effects-drone";
import { droneShieldFeedback } from "./drone-shield-feedback";

export const DRONE_SYSTEMS: readonly SystemFactory[] = [droneViewSystem, droneEffectsSystem, droneShieldFeedback];
