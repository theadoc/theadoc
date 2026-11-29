// Decodes mesh.bin: "BRM1" | u32 vertices | u32 indices | f32[3] offset | f32 scale
// | i16[3 × vertices] quantized positions | u16[indices] part-relative indices.

/**
 * @typedef {{ positions: Float32Array, indices: Uint16Array }} Part
 * @typedef {{ side: string, v0: number, vn: number, i0: number, in: number }} PartRange
 */

/** @param {Uint8Array} bytes */
export function decodeMesh(bytes) {
  const buffer = bytes.slice().buffer; // own, aligned copy
  const view = new DataView(buffer);
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));
  if (magic !== 'BRM1') throw new Error('Not a brain mesh');
  const vertices = view.getUint32(4, true);
  const indexCount = view.getUint32(8, true);
  const offset = [view.getFloat32(12, true), view.getFloat32(16, true), view.getFloat32(20, true)];
  const scale = view.getFloat32(24, true);
  const quantized = new Int16Array(buffer, 28, vertices * 3);
  const indices = new Uint16Array(buffer, 28 + vertices * 6, indexCount);
  return { vertices, indexCount, offset, scale, quantized, indices };
}

/**
 * Positions in millimetres and indices for one part.
 * @param {ReturnType<typeof decodeMesh>} mesh @param {PartRange} range @returns {Part}
 */
export function partOf(mesh, range) {
  if (range.v0 + range.vn > mesh.vertices || range.i0 + range.in > mesh.indexCount) throw new Error('Part outside the mesh');
  const positions = new Float32Array(range.vn * 3);
  for (let i = 0; i < range.vn * 3; i++) positions[i] = mesh.offset[i % 3] + mesh.quantized[range.v0 * 3 + i] * mesh.scale;
  return { positions, indices: mesh.indices.slice(range.i0, range.i0 + range.in) };
}
