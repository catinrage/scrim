/**
 * Sun, sky and time of day from the sandbox settings (world+light track).
 * M1: smooth transitions, flicker, dust motes.
 */
import { skyAt } from "../sky";
import type { ClientSystem } from "../system";

export function skySystem(): ClientSystem {
  return {
    name: "sky",
    draw(ctx, _frame, out) {
      skyAt(ctx.settings.timeOfDay, out.sky);
    },
  };
}
