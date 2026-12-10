/**
 * 실사풍 지형 텍스처의 화소 (Three.js 없음). 화소마다 계산이 많아(1초 가까이) 지형 Worker에서 만들고,
 * 메인 스레드는 받은 배열로 DataTexture만 만든다. 색 화소는 sRGB 값이다.
 */

/** 흙 텍스처 크기(화소). 한 장이 SOIL_TILE칸을 덮는다 */
export const SOIL_PX = 256;
/** 단면 층 텍스처: 가로 16칸 × 세로 4칸 (바닥 y = 0.5부터) */
export const SECTION = { w: 16, h: 4, px: 32 };
/** 단면 층 높이 (바닥에서, 칸): 자갈, 숯, 이끼층. 그 위는 흙 */
export const LAYERS = { gravel: 1.9, charcoal: 2.35, moss: 2.9 };

/** RGBA 화소 한 장 */
export interface Pixels {
  w: number;
  h: number;
  data: Uint8Array;
}

/** 흙 색·범프, 단면 층(색), 돌 범프. soilMean은 흙 색 평균 (sRGB 0~1) */
export interface TexturePixels {
  soil: Pixels;
  soilBump: Pixels;
  section: Pixels;
  rockBump: Pixels;
  soilMean: [number, number, number];
}

/** 0~1 시드 해시 (주기 p로 감싸 이음매 없는 텍스처를 만든다) */
const h2 = (x: number, y: number, s: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
/** 주기 p로 감싸는 2차원 값 노이즈 (0~1) */
function wrapNoise(x: number, y: number, p: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const m = (a: number) => ((a % p) + p) % p;
  const a = h2(m(xi), m(yi), s);
  const b = h2(m(xi + 1), m(yi), s);
  const c = h2(m(xi), m(yi + 1), s);
  const d = h2(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}


type Rgba = [number, number, number, number];
function pixels(w: number, h: number, px: (x: number, y: number) => Rgba): Pixels {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = px(x, y);
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) data[o + k] = c[k] < 0 ? 0 : c[k] > 255 ? 255 : c[k];
    }
  return { w, h, data };
}

/** 작은 돌 점 (텍스처 화소 좌표, 반지름, 밝기). 색과 범프가 같은 자리를 쓴다 */
interface Pebble {
  x: number;
  y: number;
  r: number;
  shade: number;
}
function pebbles(size: number, cell: number, rate: number, seed: number): Pebble[] {
  const out: Pebble[] = [];
  for (let cy = 0; cy < size / cell; cy++)
    for (let cx = 0; cx < size / cell; cx++) {
      if (h2(cx, cy, seed) > rate) continue;
      out.push({
        x: (cx + h2(cx, cy, seed + 1)) * cell,
        y: (cy + h2(cx, cy, seed + 2)) * cell,
        r: 1.2 + h2(cx, cy, seed + 3) ** 2 * 3.2,
        shade: h2(cx, cy, seed + 4),
      });
    }
  return out;
}
/** 화소 (x, y)에 걸친 돌 점과 그 중심에서의 거리 비 (0 중심 ~ 1 가장자리). 감싸서 잰다 */
function pebbleAt(list: Pebble[], x: number, y: number, size: number): [Pebble, number] | null {
  for (const p of list) {
    let dx = Math.abs(x - p.x);
    let dy = Math.abs(y - p.y);
    if (dx > size / 2) dx = size - dx;
    if (dy > size / 2) dy = size - dy;
    const d = Math.hypot(dx, dy) / p.r;
    if (d < 1) return [p, d];
  }
  return null;
}

/** 흙 색 (sRGB): 바탕 + 화소 알갱이 + 넓은 얼룩. 돌 점은 회색, 드물게 어두운 부스러기 */
function soilColor(x: number, y: number, size: number, peb: Pebble[]): Rgba {
  const grain = (h2(x, y, 3) - 0.5) * 24;
  const blot = (wrapNoise((x / size) * 8, (y / size) * 8, 8, 5) - 0.5) * 22;
  let r = 98 + grain + blot;
  let g = 72 + grain * 0.8 + blot * 0.8;
  let b = 50 + grain * 0.6 + blot * 0.6;
  const hit = pebbleAt(peb, x, y, size);
  if (hit) {
    const [p, d] = hit;
    const lit = 1 - d * 0.35;
    const v = (118 + p.shade * 50) * lit;
    r = v;
    g = v * 0.95;
    b = v * 0.88;
  } else if (h2(x, y, 9) > 0.985) {
    r *= 0.55;
    g *= 0.55;
    b *= 0.55;
  }
  return [r, g, b, 255];
}


export function texturePixels(): TexturePixels {
  const S = SOIL_PX;
  const peb = pebbles(S, 16, 0.42, 11);
  const soil = pixels(S, S, (x, y) => soilColor(x, y, S, peb));
  const soilBump = pixels(S, S, (x, y) => {
    let v = h2(x * 1.7, y * 0.91, 4) * 80 + wrapNoise((x / S) * 32, (y / S) * 32, 32, 6) * 110;
    const hit = pebbleAt(peb, x, y, S);
    if (hit) v = 190 + Math.sqrt(1 - hit[1] * hit[1]) * 65;
    return [v, v, v, 255];
  });
  // 흙 평균 색 (sRGB 평균을 선형으로)
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const d = soil.data;
  for (let o = 0; o < d.length; o += 4) {
    sr += d[o];
    sg += d[o + 1];
    sb += d[o + 2];
  }
  const n = d.length / 4;
  const soilMean: [number, number, number] = [sr / n / 255, sg / n / 255, sb / n / 255];

  // 단면 층: 아래부터 자갈·숯·이끼층, 그 위는 알파 0 (셰이더가 흙 텍스처를 쓴다). 층 경계는 가로로 이어지게 물결친다
  const W = SECTION.w * SECTION.px;
  const H = SECTION.h * SECTION.px;
  const P = SECTION.px;
  const wave = (x: number, s: number, amp: number) =>
    amp * (Math.sin((x / W) * Math.PI * 2 * 3 + s) * 0.6 + (wrapNoise((x / W) * 12, s, 12, s) - 0.5) * 1.2);
  const GRAVEL_CELL = 11;
  const section = pixels(W, H, (x, y) => {
    const cy = y / P;
    const grain = (h2(x, y, 21) - 0.5) * 22;
    if (cy < LAYERS.gravel + wave(x, 1, 0.12)) {
      // 자갈: 가장 가까운 두 점(보로노이)으로 돌 하나하나를 칠하고, 경계는 어두운 틈
      const gx = Math.floor(x / GRAVEL_CELL);
      const gy = Math.floor(y / GRAVEL_CELL);
      let f1 = Infinity;
      let f2 = Infinity;
      let id = 0;
      const cols = W / GRAVEL_CELL;
      for (let oy = -1; oy <= 1; oy++)
        for (let ox = -1; ox <= 1; ox++) {
          const cx = (((gx + ox) % cols) + cols) % cols;
          const px = (gx + ox + h2(cx, gy + oy, 31)) * GRAVEL_CELL;
          const py = (gy + oy + h2(cx, gy + oy, 32)) * GRAVEL_CELL;
          const dd = Math.hypot(x - px, y - py);
          if (dd < f1) {
            f2 = f1;
            f1 = dd;
            id = h2(cx, gy + oy, 33);
          } else if (dd < f2) f2 = dd;
        }
      if (f2 - f1 < 1.6) return [44 + grain * 0.3, 40 + grain * 0.3, 36 + grain * 0.3, 255];
      const v = 96 + id * 80 + grain * 0.5 - (f1 / GRAVEL_CELL) * 30;
      return [v, v * 0.96, v * 0.9, 255];
    }
    if (cy < LAYERS.charcoal + wave(x, 2, 0.08)) {
      const chunk = wrapNoise((x / W) * 64, y / 6, 64, 41);
      const v = 26 + chunk * 22 + grain * 0.4 + (h2(x, y, 42) > 0.97 ? 60 : 0);
      return [v, v * 0.95, v * 0.92, 255];
    }
    if (cy < LAYERS.moss + wave(x, 3, 0.1)) {
      // 이끼층: 가로로 늘어진 섬유 결
      const fiber = wrapNoise((x / W) * 96, y / 1.6, 96, 51);
      return [70 + fiber * 40 + grain, 78 + fiber * 36 + grain, 40 + fiber * 20 + grain * 0.6, 255];
    }
    return [98, 72, 50, 0];
  });

  const R = 128;
  const rockBump = pixels(R, R, (x, y) => {
    const v = wrapNoise((x / R) * 16, (y / R) * 16, 16, 61) * 150 + h2(x, y, 62) * 70 + wrapNoise((x / R) * 4, (y / R) * 4, 4, 63) * 35;
    return [v, v, v, 255];
  });
  return { soil, soilBump, section, rockBump, soilMean };
}
