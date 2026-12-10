/** 메인 ↔ 지형 Worker 메시지 형식 (실사풍 지형 메시를 메인 스레드 밖에서 만든다) */
import type { CutSide, Lift, MeshData } from '../render/terrain-mesh';
import type { TexturePixels } from '../render/terrain-tex';

/**
 * 청크를 만들어 달라. cells가 있으면 땅이 바뀐 것이라 장·높이 차 표부터 다시 만든다 (처음 요청에는 늘 있다).
 * chunks는 만들 청크 번호 (terrain-mesh.ts의 chunkOrigin). id로 답을 짝짓는다
 */
export interface TerrainBuild {
  type: 'build';
  id: number;
  cells: Uint8Array | null;
  cut: CutSide | null;
  chunks: number[];
}

export interface BuiltChunk {
  chunk: number;
  soil: MeshData | null;
  rock: MeshData | null;
}

export interface TerrainBuilt {
  type: 'built';
  id: number;
  /** 장을 다시 만들었으면 새 높이 차 표 */
  lift: Lift | null;
  /** 첫 답에만: 흙·단면·돌 텍스처 화소 */
  tex: TexturePixels | null;
  chunks: BuiltChunk[];
  /** Worker 안에서 걸린 시간 (ms): 텍스처(첫 답), 장 계산, 청크 */
  texMs: number;
  fieldMs: number;
  chunkMs: number;
}
