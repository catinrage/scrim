/**
 * Built-in building works wiring (`sim/build/work-registry.ts` holds the pure leaf registry).
 * Importing this module registers all built-in building work mechanics lazily and re-exports the registry API.
 */
import { CAMERA } from "./work-camera";
import { DECOY_WORK } from "./work-decoy";
import { GATE } from "./work-gate";
import { LIGHT } from "./work-light";
import { LISTENER } from "./work-listener";
import { MIRROR } from "./work-mirror";
import { OBELISK } from "./work-obelisk";
import { PAD } from "./work-pad";
import { PLATFORM } from "./work-platform";
import { POWER } from "./work-power";
import { RESPAWN_WORK } from "./work-respawn";
import { SENTRY_WORK } from "./work-sentry";
import { SHELTER } from "./work-shelter";
import { SHIELD } from "./work-shield";
import { SMOKESTACK } from "./work-smokestack";
import { SNARE } from "./work-snare";
import { SPAWNER } from "./work-spawner";
import { STORE } from "./work-supply";
import { WARD } from "./work-ward";
import { registerWork, setWorksLoader } from "./work-registry";

export {
  eachWork,
  hasWork,
  initWorks,
  mountIndexOf,
  mountsOf,
  registerWork,
  setWorksLoader,
  stateOf,
  workOf,
  type Fitting,
  type WorkBehaviour,
} from "./work-registry";

setWorksLoader(() => {
  registerWork("light", LIGHT);
  registerWork("supply", STORE);
  registerWork("shelter", SHELTER);
  registerWork("sentry", SENTRY_WORK);
  registerWork("gate", GATE);
  registerWork("snare", SNARE);
  registerWork("platform", PLATFORM);
  registerWork("pad", PAD);
  registerWork("spawner", SPAWNER);
  registerWork("shield", SHIELD);
  registerWork("power", POWER);
  registerWork("camera", CAMERA);
  registerWork("listener", LISTENER);
  registerWork("decoy", DECOY_WORK);
  registerWork("smokestack", SMOKESTACK);
  registerWork("respawn", RESPAWN_WORK);
  registerWork("ward", WARD);
  registerWork("mirror", MIRROR);
  registerWork("obelisk", OBELISK);
});
