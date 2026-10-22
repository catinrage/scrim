/** Match admission gate. Refusal closes the link before it receives state or occupies a seat. */
import type { LinkEnd } from "../net/link";
import type { ClientMessage, ServerMessage } from "../net/protocol";
import { control } from "../sim/hooks/control";
import type { Sim } from "../sim/sim";
import type { SeatInit } from "./seat";

export function refuseConnection(sim: Sim, end: LinkEnd<ServerMessage, ClientMessage>, init: SeatInit): boolean {
  if (!sim.hooks.connectAttempt.size || control(sim, "connectAttempt", { name: init.name ?? "", address: init.from ?? "", operator: init.operator === true })) return false;
  end.close({ code: 1008, reason: "Connection refused by game script" });
  return true;
}
