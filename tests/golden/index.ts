/**
 * Every golden script, in the order the logs are checked (foundation §5.1).
 * Record them with `bun tests/golden/record.ts [name …]`; golden.test.ts
 * fails when any log differs byte for byte.
 */
import type { Script } from "./recorder";
import { FIGHT, FLASH_BOTS } from "./scripts-bots";
import { GRENADE_SCRIPTS } from "./scripts-grenades";
import { GUN_SCRIPTS } from "./scripts-guns";
import { WORLD_SCRIPTS } from "./scripts-world";

export const SCRIPTS: readonly Script[] = [...GUN_SCRIPTS, ...WORLD_SCRIPTS, ...GRENADE_SCRIPTS, FLASH_BOTS, FIGHT];

/** Where a script's log is kept. */
export const logPath = (name: string): string => `${import.meta.dir}/recorded/${name}.log`;
