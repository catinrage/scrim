// The runtimes under test, by name.
import { quickjsFactory } from "./rt-quickjs.ts";
import { realmFactory, vmFactory } from "./rt-native.ts";
import { workerFactory } from "./rt-worker.ts";
import type { Factory } from "./runner.ts";

export const RUNTIMES: Record<string, Factory> = {
  "quickjs": quickjsFactory("quickjs"),
  "quickjs-ng": quickjsFactory("quickjs-ng"),
  "vm-direct": vmFactory(false),
  "vm-timeout": vmFactory(true),
  "shadowrealm": realmFactory,
  "worker": workerFactory,
};
