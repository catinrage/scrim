/**
 * Every shot-harness scenario. Each track owns tools/scenarios/<track>.ts;
 * this file only merges them (scenario names must be unique).
 */
import type { Scenarios } from "./common";
import { AUDIO_SCENARIOS } from "./audio";
import { CORE_SCENARIOS } from "./core";
import { EFFECTS_SCENARIOS } from "./effects";
import { PERF_SCENARIOS } from "./perf";
import { SIM_SCENARIOS } from "./sim";
import { SOLDIER_SCENARIOS } from "./soldier";
import { UI_SCENARIOS } from "./ui";
import { WORLD_SCENARIOS } from "./world";

const ALL = [CORE_SCENARIOS, WORLD_SCENARIOS, SIM_SCENARIOS, SOLDIER_SCENARIOS, EFFECTS_SCENARIOS, AUDIO_SCENARIOS, UI_SCENARIOS, PERF_SCENARIOS];

function merge(): Scenarios {
  const out: Record<string, Scenarios[string]> = {};
  for (const group of ALL) {
    for (const [name, scenario] of Object.entries(group)) {
      if (out[name]) throw new Error(`Scenario "${name}" is defined twice`);
      out[name] = scenario;
    }
  }
  return out;
}

export const SCENARIOS: Scenarios = merge();
