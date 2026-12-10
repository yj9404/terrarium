/// <reference lib="webworker" />
/**
 * 실사풍 지형 메시를 만드는 Worker. 처음 전체를 만드는 데 수백 ms가 걸려 메인 스레드에서 하면 첫 화면이 멈춘다.
 * 장(흐린 땅 값)은 여기서 갖고 있다가, 단면이 바뀌거나 땅이 바뀌면 요청받은 청크만 다시 만든다.
 */
import { type Field, type MeshData, buildChunk, chunkOrigin, rockSpec, soilSpec, terrainFields } from '../render/terrain-mesh';
import { type TexturePixels, texturePixels } from '../render/terrain-tex';
import type { BuiltChunk, TerrainBuild, TerrainBuilt } from './terrain-protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let soil: Field | null = null;
let rock: Field | null = null;
let texSent = false;

const buffers = (d: MeshData | null): ArrayBuffer[] =>
  d ? [d.positions.buffer, d.normals.buffer, d.uvs.buffer, d.cells.buffer, d.index.buffer].map((b) => b as ArrayBuffer) : [];

ctx.onmessage = (e: MessageEvent<TerrainBuild>) => {
  const m = e.data;
  const tt = performance.now();
  let tex: TexturePixels | null = null;
  if (!texSent) {
    tex = texturePixels();
    texSent = true;
  }
  const t0 = performance.now();
  let lift: TerrainBuilt['lift'] = null;
  if (m.cells) {
    const f = terrainFields(m.cells);
    soil = f.soil;
    rock = f.rock;
    lift = f.lift;
  }
  const t1 = performance.now();
  const chunks: BuiltChunk[] = [];
  if (soil && rock)
    for (const k of m.chunks) {
      const [x0, z0] = chunkOrigin(k);
      chunks.push({ chunk: k, soil: buildChunk(soilSpec(soil), x0, z0, m.cut), rock: buildChunk(rockSpec(rock), x0, z0, m.cut) });
    }
  const reply: TerrainBuilt = { type: 'built', id: m.id, lift, tex, chunks, texMs: t0 - tt, fieldMs: t1 - t0, chunkMs: performance.now() - t1 };
  const transfer = chunks.flatMap((c) => [...buffers(c.soil), ...buffers(c.rock)]);
  if (lift) transfer.push(lift.top.buffer as ArrayBuffer, lift.lift.buffer as ArrayBuffer);
  if (tex) for (const p of [tex.soil, tex.soilBump, tex.section, tex.rockBump]) transfer.push(p.data.buffer as ArrayBuffer);
  ctx.postMessage(reply, transfer);
};
