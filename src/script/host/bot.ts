/**
 * Host natives for the Custom Bot AI Scripting API (M11: `import { bot } from "scrim"`).
 * Bridges validated guest calls (`botDo`, `botGet`) directly onto deterministic sim state
 * in `src/sim/ai/script-orders.ts` (`BotBrain.scriptOrder` / `BotBrain.scriptRole`).
 */
import {
  clearBotOrder,
  getBotOrder,
  getBotRole,
  isBotRole,
  setBotAttack,
  setBotFollow,
  setBotHold,
  setBotMoveTo,
  setBotRole,
} from "../../sim/ai/script-orders";
import type { GuestValue } from "../engine/quickjs";
import type { HostedScript } from "./script";

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const finiteNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Host native implementations for `bot.*` guest API calls. */
export function botNatives(hs: HostedScript) {
  return {
    botDo(op: GuestValue, soldierId: GuestValue, rawJson: GuestValue): boolean {
      hs.must(`bot.${String(op)}`);
      hs.spendNativeWork(2);
      const id = typeof soldierId === "number" && Number.isInteger(soldierId) ? soldierId : -1;
      if (id < 0) return false;
      const sim = hs.api.sim;
      let payload: Record<string, unknown> = {};
      if (typeof rawJson === "string" && rawJson !== "") {
        try {
          const parsed = JSON.parse(rawJson) as unknown;
          if (isRecord(parsed)) payload = parsed;
        } catch {
          return false;
        }
      }
      switch (String(op)) {
        case "moveTo": {
          const x = finiteNum(payload.x);
          const y = finiteNum(payload.y);
          if (x === null || y === null) return false;
          return setBotMoveTo(sim, id, x, y, {
            ...(typeof payload.sprint === "boolean" ? { sprint: payload.sprint } : {}),
            ...(typeof payload.crouch === "boolean" ? { crouch: payload.crouch } : {}),
          });
        }
        case "attack": {
          const targetId = typeof payload.targetId === "number" && Number.isInteger(payload.targetId) ? payload.targetId : -1;
          if (targetId < 0) return false;
          return setBotAttack(sim, id, targetId);
        }
        case "hold": {
          const x = finiteNum(payload.x);
          const y = finiteNum(payload.y);
          if (x === null || y === null) return false;
          const lookAngle = payload.lookAngle !== undefined ? finiteNum(payload.lookAngle) : undefined;
          if (lookAngle === null) return false;
          return setBotHold(sim, id, x, y, lookAngle);
        }
        case "follow": {
          const leaderId = typeof payload.leaderId === "number" && Number.isInteger(payload.leaderId) ? payload.leaderId : -1;
          if (leaderId < 0) return false;
          const distance = payload.distance !== undefined ? finiteNum(payload.distance) : undefined;
          if (distance === null) return false;
          return setBotFollow(sim, id, leaderId, distance);
        }
        case "setRole": {
          if (!isBotRole(payload.role)) return false;
          return setBotRole(sim, id, payload.role);
        }
        case "clearOrder":
          return clearBotOrder(sim, id);
        default:
          return false;
      }
    },

    botGet(op: GuestValue, soldierId: GuestValue): string {
      hs.spendNativeWork(1);
      const id = typeof soldierId === "number" && Number.isInteger(soldierId) ? soldierId : -1;
      if (id < 0) return "";
      const sim = hs.api.sim;
      if (String(op) === "order") {
        const order = getBotOrder(sim, id);
        return order ? JSON.stringify(order) : "";
      }
      if (String(op) === "role") {
        const role = getBotRole(sim, id);
        return role ? JSON.stringify(role) : "";
      }
      return "";
    },
  };
}
