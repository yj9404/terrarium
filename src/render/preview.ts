/**
 * 도감 카드의 모델 미리보기 (SPEC-v2 2절): 미니 복셀 모델을 작은 화면 밖 렌더러로 한 번 그려 이미지로 쓴다.
 * 카드마다 3D를 돌리면 카드 수만큼 WebGL 맥락이 필요해서, 렌더러 하나로 차례로 그려 data URL을 캐시한다.
 */
import * as THREE from 'three';
import {
  BUG_LEGS_A,
  BUG_LEGS_B,
  SNAIL_EYES,
  STEM,
  type Vox,
  WORM_HEAD,
  bugBody,
  cloverPatch,
  fernBundle,
  flowerHead,
  leafPlate,
  mossClumps,
  redMushroom,
  snailBody,
  spiderBody,
  spiderLeg,
  succRosette,
  voxGeometry,
  wormSegmentColor,
} from './models';

const SIZE = 112;

const shift = (list: readonly Vox[], dx: number, dy: number, dz: number): Vox[] =>
  list.map(([x, y, z, c]) => [x + dx, y + dy, z + dz, c]);
/** y축으로 반 바퀴 (작은 칸의 최소 모서리 좌표라 −x−1) */
const half = (list: readonly Vox[]): Vox[] => list.map(([x, y, z, c]) => [-x - 1, y, -z - 1, c]);
const recolor = (list: readonly Vox[], f: (c: string) => string): Vox[] => list.map(([x, y, z, c]) => [x, y, z, f(c)]);

/** 밝기(0~1)를 지키며 색을 바꾼다: 흰 쥐며느리, 금빛 달팽이 같은 변이 미리보기 */
function tint(hex: string, toward: string, keep = 0.35): string {
  const c = new THREE.Color(hex);
  const l = c.getHSL({ h: 0, s: 0, l: 0 }).l;
  return `#${new THREE.Color(toward).multiplyScalar(0.55 + l * 0.9).lerp(c, keep).getHexString()}`;
}

const bug = (): Vox[] => [...bugBody(), ...BUG_LEGS_A, ...BUG_LEGS_B];
const snail = (): Vox[] => [...snailBody(), ...shift(SNAIL_EYES, 0, 2, 2.5)];
const flower = (palette: Vox[]): Vox[] => [...STEM, ...shift(STEM, 0, 4, 0), ...shift(palette, 0, 8, 0)];

function spider(): Vox[] {
  const L = spiderBody();
  for (const [k, z] of [-2, -1, 0, 1].entries()) {
    const bend = k < 2 ? -1 : 1;
    L.push(...shift(spiderLeg(bend), 0.75, 1.5, z));
    L.push(...shift(half(spiderLeg(bend === 1 ? -1 : 1)), -0.75, 1.5, z));
  }
  return L;
}

function worm(): Vox[] {
  const L: Vox[] = shift(WORM_HEAD, 0, 0, 3);
  for (let k = 0; k < 8; k++) L.push([-0.5, 0, 2.5 - k, wormSegmentColor(k)]);
  return L;
}

function grass(): Vox[] {
  return [
    ...STEM,
    ...shift(STEM, 0, 4, 0),
    ...shift(STEM, 0, 8, 0),
    ...shift(leafPlate(), 0, 10, 0),
    ...shift(half(leafPlate()), 0, 7, 0),
  ];
}

/** 도감 id → 모델. 조건부·전설 장식 개체는 M11에서 모델을 만든다 (없으면 null) */
const MODELS: Record<string, () => Vox[]> = {
  moss: mossClumps,
  grass,
  fern: fernBundle,
  succulent: succRosette,
  clover: cloverPatch,
  flower: () => flower(flowerHead(2)),
  mushroom: redMushroom,
  bug,
  snail,
  worm,
  spider,
  'white-bug': () => recolor(bug(), (c) => tint(c, '#f4f2ec')),
  'gold-snail': () => recolor(snail(), (c) => tint(c, '#f0c040', 0.2)),
  'blue-flower': () => flower(recolor(flowerHead(2), (c) => (c.startsWith('#3f6b') ? c : tint(c, '#5b8def', 0.15)))),
  'glow-mushroom': () => recolor(redMushroom(), (c) => tint(c, '#8ff0c8', 0.2)),
};

let renderer: THREE.WebGLRenderer | null = null;
const cache = new Map<string, string | null>();

/** id의 미리보기 이미지 (data URL). 모델이 없으면 null */
export function preview(id: string): string | null {
  if (cache.has(id)) return cache.get(id)!;
  const make = MODELS[id];
  if (!make) {
    cache.set(id, null);
    return null;
  }
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, SIZE, false);
  }
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#55604f', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const geo = voxGeometry(make());
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.position.sub(center);
  scene.add(mesh);
  const r = radius * 1.05;
  const cam = new THREE.OrthographicCamera(-r, r, r, -r, -50, 50);
  cam.position.set(1, 0.8, 1.3).normalize().multiplyScalar(10);
  cam.lookAt(0, 0, 0);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL('image/png');
  geo.dispose();
  (mesh.material as THREE.Material).dispose();
  cache.set(id, url);
  return url;
}
