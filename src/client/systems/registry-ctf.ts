/**
 * Capture the Flag's client systems (own list: edit freely): the flags' cards, the news of a flag and the carrier's
 * line (systems/ctf/ctf-system.ts).
 */
import type { SystemFactory } from "../system";
import { ctfSystem } from "./ctf/ctf-system";

export const CTF_SYSTEMS: readonly SystemFactory[] = [ctfSystem];
