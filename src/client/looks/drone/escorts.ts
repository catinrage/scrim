/** Role-marked airframes and folded kits retain the quad's detailed motors, camera, struts and rotor blur. */
import { ESCORT_ROLES } from "../../../sim/content/escort-drones";
import { ball, box, P, tube } from "../model-parts";
import type { ModelDef, PartDef } from "../model-types";

const PAINT = { assault: "paint-yellow", heavy: "paint-red", medic: "paint-white", scout: "paint-green", shield: "paint-blue" } as const;
export function escortModels(flying: ModelDef, still: ModelDef, kit: ModelDef): ModelDef[] {
  return ESCORT_ROLES.flatMap(role => {
    const mat = PAINT[role.role];
    const mark: PartDef[] = [box(-0.06, 0.05, { mat, w: 0.035, h: 0.006, z: 0.075, bevel: 0.002 })];
    const parts: PartDef[] = [...mark];
    if ("weapon" in role) parts.push(
      box(-0.09, 0.13, { mat: "gunmetal", w: 0.035, h: 0.032, z: -0.09, bevel: 0.005 }),
      tube(0.1, role.role === "heavy" ? 0.39 : 0.32, { mat: "steel", r: 0.012, z: -0.12, solid: true }),
      box(-0.04, 0.06, { mat: "black", w: 0.025, h: 0.04, z: -0.13 }),
    );
    if (role.role === "medic") parts.push(box(-0.045, 0.045, { mat: "paint-red", w: 0.009, z: 0.082 }), box(-0.009, 0.009, { mat: "paint-red", w: 0.028, z: 0.082 }));
    if (role.role === "scout") parts.push(ball(P(0.12, 0, -0.07), { mat: "glass", r: 0.035 }), ball(P(-0.09, 0, 0.15), { mat: "steel", r: 0.004, rz: 0.08 }));
    if (role.role === "shield") parts.push(ball(P(0, 0, 0.1), { mat: "glass", r: 0.12, rz: 0.035 }), box(-0.04, 0.04, { mat: "paint-blue", w: 0.04, h: 0.055, z: -0.07, bevel: 0.01 }));
    return [{ id: role.id, parts: [...flying.parts, ...parts] }, { id: `${role.id}-still`, parts: [...still.parts, ...parts] }, { ...kit, id: `${role.id}-kit`, parts: [...kit.parts, ...mark] }];
  });
}
