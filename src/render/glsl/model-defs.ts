/**
 * The model atlas's numbers as GLSL (P7b), generated from the TypeScript
 * tables so the two cannot drift: the layout (render/model-atlas.ts), the
 * shapes, animations, details, finishes and part flags
 * (client/looks/model-types.ts), and the atlas sampler with its fetch.
 */
import { ANIM, DETAIL, FINISH, PART_FLAG, SHAPE } from "../../client/looks/model-types";
import { BIN_TEXEL, MAT_TEXELS, MODEL_BINS, MODEL_HEADER, PART_TEXELS } from "../model-atlas";

const defines = (prefix: string, table: Readonly<Record<string, number>>): string =>
  Object.entries(table)
    .map(([k, v]) => `#define ${prefix}_${k.toUpperCase()} ${v}`)
    .join("\n");

export const MODEL_DEFS = /* glsl */ `
#define MODEL_HEADER ${MODEL_HEADER}
#define MODEL_BINS ${MODEL_BINS}
#define BIN_TEXEL ${BIN_TEXEL}
#define PART_TEXELS ${PART_TEXELS}
#define MAT_TEXELS ${MAT_TEXELS}
${defines("SHAPE", SHAPE)}
${defines("ANIM", ANIM)}
${defines("DETAIL", DETAIL)}
${defines("FINISH", FINISH)}
${defines("FLAG", PART_FLAG)}

/** The model atlas (render/model-atlas.ts): row 0 the materials, row r + 1 model r. */
uniform highp sampler2D uModels;

vec4 mdl(int row, int texel) { return texelFetch(uModels, ivec2(texel, row), 0); }
`;
