/**
 * 도감 카드의 모델 미리보기 (SPEC-v2 2절): 모델을 작은 화면 밖 렌더러로 한 번 그려 이미지로 쓴다.
 * 식물·버섯은 실사풍 모델(plant-models.ts), 생물과 장식은 미니 복셀 모델이다.
 * 카드마다 3D를 돌리면 카드 수만큼 WebGL 맥락이 필요해서, 렌더러 하나로 차례로 그려 data URL을 캐시한다.
 */
import * as THREE from 'three';
import {
  brownMushroom3d,
  cloverPatch3d,
  fernBundle3d,
  giantMushroom3d,
  glowMushroom3d,
  flowerSprig,
  grassTuft,
  mossCushions,
  redMushroom3d,
  succRosette3d,
} from './plant-models';
import {
  BLUE_FLOWER,
  BUTTERFLY_BODY,
  FIREFLY_BODY,
  FIREFLY_GLOW,
  butterflyWing,
  fossilPlate,
  frogBody,
  goldSnail,
  rainbowArc,
  rainbowSnail,
  silverSpider,
  whiteBug,
  BUG_LEGS_A,
  BUG_LEGS_B,
  SNAIL_EYES,
  type Vox,
  WORM_HEAD,
  bugBody,
  snailBody,
  spiderBody,
  spiderLeg,
  voxGeometry,
  wormSegmentColor,
} from './models';

const SIZE = 112;

const shift = (list: readonly Vox[], dx: number, dy: number, dz: number): Vox[] =>
  list.map(([x, y, z, c]) => [x + dx, y + dy, z + dz, c]);
/** y축으로 반 바퀴 (작은 칸의 최소 모서리 좌표라 −x−1) */
const half = (list: readonly Vox[]): Vox[] => list.map(([x, y, z, c]) => [-x - 1, y, -z - 1, c]);
const bug = (): Vox[] => [...bugBody(), ...BUG_LEGS_A, ...BUG_LEGS_B];
const snail = (): Vox[] => [...snailBody(), ...shift(SNAIL_EYES, 0, 2, 2.5)];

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

function firefly(glow: string): Vox[] {
  return [...FIREFLY_BODY, ...FIREFLY_GLOW.map(([x, y, z]): Vox => [x, y, z, glow])];
}

function butterfly(glass: boolean): Vox[] {
  const wing = butterflyWing(glass);
  return [...BUTTERFLY_BODY, ...shift(wing, 0.5, 0, 0), ...shift(half(wing), -0.5, 0, 0)];
}

/** 돌 칸 윗면에 화석이 드러난 모습 */
function fossil(): Vox[] {
  const L: Vox[] = [];
  for (let x = -3; x <= 2; x++) for (let z = -3; z <= 2; z++) for (let y = -3; y <= -1; y++) L.push([x, y, z, y === -1 ? '#9a9a96' : '#86868a']);
  return [...L, ...fossilPlate()];
}

/** 붉은 버섯 옆에 작은 갈색 버섯 (화면의 버섯 칸 한 가지와 같다) */
function mushrooms(): THREE.BufferGeometry {
  const red = redMushroom3d();
  const brown = brownMushroom3d().translate(0.42, 0, 0.12);
  const g = mergeColored([red, brown]);
  red.dispose();
  brown.dispose();
  return g;
}

/** 위치·법선·정점 색만 남겨 합친다 */
function mergeColored(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  for (const g of list) {
    const base = pos.length / 3;
    pos.push(...g.getAttribute('position').array);
    nor.push(...g.getAttribute('normal').array);
    col.push(...g.getAttribute('color').array);
    index.push(...Array.from(g.getIndex()!.array, (k) => k + base));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

const vox = (make: () => Vox[]) => () => voxGeometry(make());

/** 도감 id → 모델 */
const MODELS: Record<string, () => THREE.BufferGeometry> = {
  moss: mossCushions,
  grass: () => grassTuft(),
  fern: fernBundle3d,
  succulent: succRosette3d,
  clover: cloverPatch3d,
  flower: () => flowerSprig(2),
  mushroom: mushrooms,
  bug: vox(bug),
  snail: vox(snail),
  worm: vox(worm),
  spider: vox(spider),
  'white-bug': vox(() => whiteBug(bug())),
  'gold-snail': vox(() => goldSnail(snail())),
  'blue-flower': () => flowerSprig(BLUE_FLOWER),
  'glow-mushroom': glowMushroom3d,
  firefly: vox(() => firefly('#e9ff6a')),
  butterfly: vox(() => butterfly(false)),
  'giant-mushroom': giantMushroom3d,
  'aurora-firefly': vox(() => firefly('#7af0e0')),
  'rainbow-snail': vox(() => rainbowSnail(snail())),
  'silver-spider': vox(() => silverSpider(spider())),
  glasswing: vox(() => butterfly(true)),
  'pond-frog': vox(frogBody),
  fossil: vox(fossil),
  'garden-rainbow': vox(rainbowArc),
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
  const geo = make();
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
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
