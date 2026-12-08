/**
 * Built-in item action behaviours wiring (`sim/items/behaviour-registry.ts` holds the pure leaf registry).
 * Importing this module registers all built-in item action behaviours lazily and re-exports the registry API.
 */
import { buildBehaviour } from "../build/kit";
import { beamBehaviour } from "./beam";
import { callBehaviour } from "./call";
import { consumeBehaviour } from "./consume";
import { deployBehaviour } from "./deploy";
import { detonateBehaviour } from "./detonate";
import { gustBehaviour } from "./gust";
import { hitscanBehaviour } from "./hitscan";
import { meleeBehaviour } from "./melee";
import { projectileBehaviour } from "./projectile";
import { pulseBehaviour } from "./pulse";
import { raiseBehaviour } from "./raise";
import { restrainBehaviour } from "./restrain";
import { screamBehaviour } from "./scream";
import { streamBehaviour } from "./stream";
import { sustainBehaviour } from "./sustain";
import { throwBehaviour } from "./throw";
import { toggleBehaviour } from "./toggle";
import { zoomBehaviour } from "./zoom";
import { registerBehaviour, setBehavioursLoader } from "./behaviour-registry";

export {
  behaviourOf,
  behaviourOfKind,
  hasBehaviour,
  registerBehaviour,
  setBehavioursLoader,
  type ActionBehaviour,
  type ButtonState,
} from "./behaviour-registry";

setBehavioursLoader(() => {
  registerBehaviour("hitscan", hitscanBehaviour);
  registerBehaviour("melee", meleeBehaviour);
  registerBehaviour("throw", throwBehaviour);
  registerBehaviour("zoom", zoomBehaviour);
  registerBehaviour("toggle", toggleBehaviour);
  registerBehaviour("consume", consumeBehaviour);
  registerBehaviour("deploy", deployBehaviour);
  registerBehaviour("detonate", detonateBehaviour);
  registerBehaviour("projectile", projectileBehaviour);
  registerBehaviour("beam", beamBehaviour);
  registerBehaviour("stream", streamBehaviour);
  registerBehaviour("restrain", restrainBehaviour);
  registerBehaviour("gust", gustBehaviour);
  registerBehaviour("build", buildBehaviour);
  registerBehaviour("call", callBehaviour);
  registerBehaviour("sustain", sustainBehaviour);
  registerBehaviour("pulse", pulseBehaviour);
  registerBehaviour("scream", screamBehaviour);
  registerBehaviour("raise", raiseBehaviour);
});
