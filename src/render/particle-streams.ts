/**
 * The particle batches' GPU side: a dynamic instance buffer and a vertex array per batch (glow, lit). A frame's batch
 * is uploaded once (`uploadParticles`) and drawn in two stretches — under the overhead layer, then above it — each
 * reading its instances from where it starts (`drawParticles`).
 */
import type { ParticleBatch } from "./frame";
import type { GL, Program } from "./gl";

/** Floats per particle instance: position, colour, velocity (three vec4s). */
export const PARTICLE_FLOATS = 12;

/** A dynamic instance buffer + VAO for one particle batch. */
export interface ParticleStream {
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  capacity: number;
}

/** A stream whose vertex array has the quad's corners in attribute 0 (`bindQuadCorners`) and an instance in 1..3. */
export function createParticleStream(gl: GL, bindQuadCorners: () => void): ParticleStream {
  const buffer = gl.createBuffer()!;
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  bindQuadCorners();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (let i = 0; i < 3; i++) {
    gl.enableVertexAttribArray(1 + i);
    gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, PARTICLE_FLOATS * 4, i * 16);
    gl.vertexAttribDivisor(1 + i, 1);
  }
  gl.bindVertexArray(null);
  return { vao, buffer, capacity: 0 };
}

/** Copy a particle batch into its stream's buffer (once a frame: both of its draws read it). */
export function uploadParticles(gl: GL, batch: ParticleBatch, stream: ParticleStream): void {
  if (batch.count === 0) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer);
  const floats = batch.count * PARTICLE_FLOATS;
  if (floats > stream.capacity) {
    stream.capacity = Math.max(floats, stream.capacity * 2);
    gl.bufferData(gl.ARRAY_BUFFER, stream.capacity * 4, gl.DYNAMIC_DRAW);
  }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, batch.data, 0, floats);
}

/** Draw `count` particles of the uploaded batch from `first` on (its instances read from there); nothing without a program. */
export function drawParticles(gl: GL, stream: ParticleStream, program: Program | null, first: number, count: number): void {
  if (count <= 0 || !program) return;
  gl.bindVertexArray(stream.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, stream.buffer);
  for (let i = 0; i < 3; i++) gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, PARTICLE_FLOATS * 4, (first * PARTICLE_FLOATS + i * 4) * 4);
  program.use();
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}
