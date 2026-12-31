/**
 * 지형 도트 텍스처 (16×16, 최근접 필터, 밉맵 없음). 색감과 무늬는 docs/prototypes/creature-models.html의
 * soilPx·mossPx를 따른다. 캔버스 없이 DataTexture로 만들어 DOM에 기대지 않는다.
 */
import * as THREE from 'three';
import { MEGA } from './mega-tex';

export const TEX = 16;

/** 프로토타입과 같은 칸 위치 해시 (0~1) */
export const hash = (a: number, b: number, c: number): number => {
  const v = Math.sin(a * 12.99 + b * 78.23 + c * 37.71) * 43758.5;
  return v - Math.floor(v);
};

type Rgb = readonly [number, number, number];
/** 화소 색. y는 위에서부터 (프로토타입 캔버스와 같다). v: 화소 노이즈, pv: 2×2 화소 덩어리 노이즈 */
type Px = (x: number, y: number, v: number, pv: number) => Rgb;

function texture(px: Px, seed: number): THREE.DataTexture {
  const n = TEX;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = 8 / n;
      const pv = hash(Math.floor(x * k) + seed * 7, Math.floor(y * k), 5);
      const [r, g, b] = px(x, y, hash(x + seed, y, seed * 3), pv);
      // DataTexture 첫 줄은 면의 아래쪽(v = 0)이라 위아래를 뒤집어 넣는다
      const o = ((n - 1 - y) * n + x) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * 배경을 차분하게: 흙·이끼·돌은 프로토타입 색을 그대로 쓰지 않고, 무늬 색을 바탕색 쪽으로 당겨 대비를 줄이고
 * (CALM_CONTRAST) 밝기는 두고 채도만 줄인다(CALM_SATURATION). 생물이 바탕 무늬에 묻히지 않게 하려는 것.
 * 바탕색(center)은 팔레트마다 따로 둔다. 이끼 덮인 흙 옆면처럼 두 팔레트가 섞인 텍스처가 서로 물들지 않게.
 */
const CALM_CONTRAST = 0.7;
const CALM_SATURATION = 0.75;
function calm(c: Rgb, center: Rgb): Rgb {
  const k = [0, 1, 2].map((j) => center[j] + (c[j] - center[j]) * CALM_CONTRAST);
  const l = 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
  const [r, g, b] = k.map((v) => Math.round(Math.min(255, Math.max(0, l + (v - l) * CALM_SATURATION))));
  return [r, g, b];
}
const calmed = (px: Px, center: Rgb): Px => (x, y, v, pv) => calm(px(x, y, v, pv), center);

/**
 * 흙·이끼·클로버는 생물이 그 위를 다니는 바탕이라 더 조용하게 둔다: 큰 면은 거의 단색(아주 옅은 두 톤),
 * 무늬는 칸 가장자리 한 줄의 드문 점과 면 안의 드문 알갱이(2×2 덩어리 노이즈 상위 몇 %)로만.
 * 예전에는 화소의 약 80%가 밝거나 어두운 점이라 자글자글해 생물과 지형이 묻혔다.
 * - QUIET_SPECK: 면 안에서 드문 알갱이가 되는 덩어리 노이즈 문턱 (넘는 비율이 곧 알갱이 비율)
 * - EDGE_SPECK: 가장자리 한 줄에서 점이 되는 화소 노이즈 문턱
 */
const QUIET_SPECK = 0.955;
const EDGE_SPECK = 0.7;
const edge = (x: number, y: number) => x === 0 || y === 0 || x === TEX - 1 || y === TEX - 1;
/** 바탕(아주 옅은 두 톤) · 가장자리 점 · 드문 밝은 알갱이 · 드문 어두운 알갱이로 화소 색을 고른다 */
const quiet =
  (base: Rgb, alt: Rgb, rim: Rgb, light: Rgb, dark: Rgb): Px =>
  (x, y, v, pv) =>
    pv > QUIET_SPECK + (1 - QUIET_SPECK) / 2 ? light : pv > QUIET_SPECK ? dark : edge(x, y) && v > EDGE_SPECK ? rim : v > 0.5 ? alt : base;

// 흙: 채도를 낮춘 짙은 흙색. 드문 회색 돌 조각과 어두운 부스러기
const SOIL_CENTER: Rgb = [81, 59, 44];
const soilPx = calmed(quiet([81, 59, 44], [84, 61, 46], [71, 52, 39], [128, 122, 113], [62, 45, 34]), SOIL_CENTER);
const MOSS_CENTER: Rgb = [78, 138, 46];
const mossPx = calmed(quiet([78, 138, 46], [81, 141, 48], [67, 122, 41], [112, 168, 64], [62, 115, 38]), MOSS_CENTER);
// 돌: 흙과 같은 방식의 회색. 밝은 결정, 짙은 금, 세 단계 바탕
const ROCK_CENTER: Rgb = [127, 127, 133];
const rockRaw: Px = (_x, _y, v, pv) =>
  pv > 0.93
    ? [168, 168, 170]
    : pv > 0.83
      ? [92, 92, 98]
      : v > 0.6
        ? [140, 140, 145]
        : v > 0.25
          ? [127, 127, 133]
          : [114, 114, 121];
const rockPx = calmed(rockRaw, ROCK_CENTER);
// 점토: 지금 색(회청색)을 같은 방식으로
const clayPx: Px = (_x, _y, v, pv) =>
  pv > 0.9 ? [98, 106, 122] : v > 0.6 ? [126, 134, 150] : v > 0.25 ? [116, 124, 140] : [108, 116, 132];
// 낙엽 더미: 시든 잎 세 가지 색(models.ts의 LEAF_LITTER)을 섞는다
const litterPx: Px = (_x, _y, v, pv) =>
  pv > 0.86 ? [106, 72, 44] : v > 0.66 ? [143, 90, 46] : v > 0.33 ? [138, 109, 52] : [124, 63, 42];

/**
 * 클로버 덮개: 거의 단색인 초록 바탕에 칸마다 세 잎(동그란 잎 셋) 하나만 옅게. models.ts cloverPatch와 같은 계열 색.
 * 이끼보다 푸르고 밝아 멀리서도 이끼 판과 갈린다. 예전에는 8×8마다(한 면에 넷) 밝은 세 잎이 있어 촘촘한 무늬가 됐다
 */
const CLOVER_CENTER: Rgb = [54, 124, 62];
const cloverBase = quiet([54, 124, 62], [57, 127, 64], [46, 110, 54], [84, 160, 88], [47, 112, 55]);
const cloverPx = calmed((x, y, v, pv) => {
  const leaf = (cx: number, cy: number) => (x - cx) ** 2 + (y - cy) ** 2 <= 2.3;
  if (leaf(6.5, 6.5) || leaf(9.5, 6.5) || leaf(8, 9)) return v > 0.7 ? [80, 158, 84] : [72, 150, 78];
  return cloverBase(x, y, v, pv);
}, CLOVER_CENTER);

export interface TerrainTextures {
  soilSide: THREE.Texture;
  soilTop: THREE.Texture;
  rockSide: THREE.Texture;
  rockTop: THREE.Texture;
  mossTop: THREE.Texture;
  /** 이끼 덮인 흙의 옆면: 위쪽에 이끼가 늘어진 흙 */
  mossSide: THREE.Texture;
  clay: THREE.Texture;
  litter: THREE.Texture;
  cloverTop: THREE.Texture;
}

/**
 * 실험: ?tex=photo 또는 ?tex=palette(또는 #tex-photo, #tex-palette)면 흙·이끼·돌을 Megascans 사진에서 만든 도트 텍스처(mega-tex.ts)로 바꾼다.
 * ?soil=alt(해시는 끝에 -alt)면 흙을 숲 바닥 대신 사막 자갈 사진으로. 주소에 없으면 지금 텍스처 그대로.
 */
function megaChoice(): { mode: string; soil: string } | null {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search);
  // 주소 #tex-photo, #tex-palette-alt 형식도 받는다 (미리보기 페이지는 해시만 넘긴다)
  const h = /^#tex-(photo|palette)(-alt)?$/.exec(location.hash);
  const mode = h ? h[1] : q.get('tex');
  if (mode !== 'photo' && mode !== 'palette') return null;
  return { mode, soil: (h ? h[2] : q.get('soil') === 'alt') ? 'soilAlt' : 'soil' };
}
/** mega-tex.ts 항목의 화소 색 (y는 위에서부터) */
function megaPx(key: string): Px {
  const t = MEGA[key];
  return (x, y) => t.colors[t.px.charCodeAt(y * TEX + x) - 48];
}

export function createTerrainTextures(): TerrainTextures {
  const n = TEX;
  const mega = megaChoice();
  if (mega) {
    const soil = megaPx(`${mega.soil}-${mega.mode}`);
    const moss = megaPx(`moss-${mega.mode}`);
    const rock = megaPx(`rock-${mega.mode}`);
    return {
      soilSide: texture(soil, 1),
      soilTop: texture(soil, 2),
      mossTop: texture(moss, 3),
      mossSide: texture((x, y, v, pv) => {
        const e = Math.round(((2 + hash(Math.floor((x * 8) / n), 9, 4) * 3) * n) / 8);
        return y < e ? moss(x, y, v, pv) : soil(x, y, v, pv);
      }, 4),
      rockSide: texture(rock, 5),
      rockTop: texture(rock, 6),
      clay: texture(clayPx, 7),
      litter: texture(litterPx, 8),
      cloverTop: texture(cloverPx, 9),
    };
  }
  return {
    soilSide: texture(soilPx, 1),
    soilTop: texture(soilPx, 2),
    mossTop: texture(mossPx, 3),
    mossSide: texture((x, y, v, pv) => {
      const e = Math.round(((2 + hash(Math.floor((x * 8) / n), 9, 4) * 3) * n) / 8);
      return y < e ? mossPx(x, y, v, pv) : y < e + n / 16 && v > 0.6 ? calm([62, 115, 38], MOSS_CENTER) : soilPx(x, y, v, pv);
    }, 4),
    rockSide: texture(rockPx, 5),
    rockTop: texture((x, y, v, pv) => (pv > 0.9 ? calm([150, 150, 155], ROCK_CENTER) : rockPx(x, y, v, pv)), 6),
    clay: texture(clayPx, 7),
    litter: texture(litterPx, 8),
    cloverTop: texture(cloverPx, 9),
  };
}
