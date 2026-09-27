/**
 * audio track systems (own file: edit freely): the director (sim events →
 * synthesized sound, wall echoes, distance delay, flashbang muffle) and the
 * ambience it keeps.
 */
import type { SystemFactory } from "../system";
import { audioSystem } from "./audio";

export const AUDIO_SYSTEMS: readonly SystemFactory[] = [audioSystem];
