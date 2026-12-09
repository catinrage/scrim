/**
 * The presentation packages' entity renderers (foundation F7, P7c; own list:
 * edit freely): training dummies, weapons on the floor and on racks, and what
 * flies (thrown grenades). A new kind's renderer is one file beside these and
 * one line here (or in its track's own list).
 */
import { customEntityRenderer } from "./custom-entity";
import { dummyRenderer } from "./dummy";
import { pickupRenderer } from "./pickup";
import { projectileRenderer } from "./projectile";
import { mineRenderer } from "./mine";
import type { RendererFactory } from "./types";

export const LOOKS_RENDERERS: readonly RendererFactory[] = [customEntityRenderer, dummyRenderer, pickupRenderer, projectileRenderer, mineRenderer];
