/**
 * 타임랩스 한 장 (하루 한 번 남기는 상자 모습). Worker가 만들고 메인이 압축해 IndexedDB에 둔다.
 * 화면 전용이라 세계를 읽기만 하고 시뮬레이션에는 아무것도 하지 않는다.
 *
 * 형식 (리틀 엔디언): [판 u8, 틱 u32, 습도 f32, 생물 수 u32, 장식 수 u32]
 *   + 셀 타입 N + 표시값 N(16단계로 줄임) + 생물 id Int32 × n + 생물 열 8개(x, y, z, 종류, 방향, 배부름, 산 날, 변이) Uint8 × n
 *   + 장식 Int32 × DECO_STRIDE × 장식 수.
 * 표시값을 16단계로 줄이고 생물을 열마다 모으면 압축 뒤 하루 약 10~16KB다(1년 4~6MB). 결로 비는 남기지 않는다.
 */
import { Cell, N, type World } from '../sim/world';
import { CRITTER_STRIDE, DECO_STRIDE, type Snapshot } from './protocol';
import { packCells, packCritters, packDeco } from './snapshot';

export const FRAME_VERSION = 1;
const HEAD = 17;
/** 생물 한 마리에서 Uint8 열로 남기는 칸 (스냅샷 critters 배열의 1~8번) */
const BYTE_COLUMNS = CRITTER_STRIDE - 1;

/** 0은 그대로 두고, 나머지는 16단계의 가운데 값으로 */
const quantize = (v: number) => (v ? (v & 0xf0) | 0x08 : 0);

export function packFrame(w: World): Uint8Array {
  const { cells, values } = packCells(w);
  const critters = packCritters(w);
  const deco = packDeco(w);
  const n = critters.length / CRITTER_STRIDE;
  const out = new Uint8Array(HEAD + 2 * N + n * 4 + n * BYTE_COLUMNS + deco.length * 4);
  const view = new DataView(out.buffer);
  view.setUint8(0, FRAME_VERSION);
  view.setUint32(1, w.tick, true);
  view.setFloat32(5, w.humidity, true);
  view.setUint32(9, n, true);
  view.setUint32(13, deco.length / DECO_STRIDE, true);
  let o = HEAD;
  out.set(cells, o);
  o += N;
  // 떨어지는 빗방울 표시는 남기지 않는다 (물은 모두 고인 물로)
  for (let i = 0; i < N; i++) out[o + i] = cells[i] === Cell.WATER ? 0 : quantize(values[i]);
  o += N;
  for (let k = 0; k < n; k++, o += 4) view.setInt32(o, critters[k * CRITTER_STRIDE], true);
  for (let c = 1; c <= BYTE_COLUMNS; c++)
    for (let k = 0; k < n; k++) out[o++] = Math.max(0, Math.min(255, critters[k * CRITTER_STRIDE + c]));
  for (let k = 0; k < deco.length; k++, o += 4) view.setInt32(o, deco[k], true);
  return out;
}

/** 한 장을 화면이 그리는 스냅샷으로. 판이 다르거나 길이가 맞지 않으면 null */
export function unpackFrame(bytes: Uint8Array): Snapshot | null {
  if (bytes.length < HEAD) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== FRAME_VERSION) return null;
  const tick = view.getUint32(1, true);
  const humidity = view.getFloat32(5, true);
  const n = view.getUint32(9, true);
  const nd = view.getUint32(13, true);
  if (bytes.length !== HEAD + 2 * N + n * 4 + n * BYTE_COLUMNS + nd * DECO_STRIDE * 4) return null;
  let o = HEAD;
  const cells = bytes.slice(o, o + N);
  o += N;
  const values = bytes.slice(o, o + N);
  o += N;
  const critters = new Int32Array(n * CRITTER_STRIDE);
  for (let k = 0; k < n; k++, o += 4) critters[k * CRITTER_STRIDE] = view.getInt32(o, true);
  for (let c = 1; c <= BYTE_COLUMNS; c++) for (let k = 0; k < n; k++) critters[k * CRITTER_STRIDE + c] = bytes[o++];
  const deco = new Int32Array(nd * DECO_STRIDE);
  for (let k = 0; k < deco.length; k++, o += 4) deco[k] = view.getInt32(o, true);
  return { type: 'snapshot', tick, cells, values, critters, deco, tps: 0, humidity, rain: new Uint16Array(0) };
}
