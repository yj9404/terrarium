/**
 * 도감 카드의 모델 미리보기 (SPEC-v2 2절): 모델을 작은 화면 밖 렌더러로 한 번 그려 이미지로 쓴다.
 * 식물·버섯은 실사풍 모델(plant-models.ts), 생물과 장식 개체도 실사풍 모델(critter-models.ts)이다. 화석·무지개만 미니 복셀 모델이다.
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
  BUG_LEN,
  CLITELLUM,
  SNAIL_HEAD,
  WORM_BAND,
  WORM_GAP,
  WORM_RINGS,
  WORM_SKIN,
  butterflyBody,
  butterflyWing,
  firefly,
  fireflyLamp,
  frog,
  pillBug,
  snail as snail3d,
  snailStalks,
  spider as spider3d,
  wormRing,
  type ShellLook,
} from './critter-models';
import { BLUE_FLOWER, type Vox, fossilPlate, rainbowArc, voxGeometry } from './models';

const SIZE = 112;

/** g를 m만큼 옮기고, tint가 있으면 정점 색에 곱한다 */
function moved(g: THREE.BufferGeometry, m: THREE.Matrix4, tint?: THREE.Color): THREE.BufferGeometry {
  g.applyMatrix4(m);
  if (tint) {
    const c = g.getAttribute('color');
    for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tint.r, c.getY(i) * tint.g, c.getZ(i) * tint.b);
  }
  return g;
}

const M = () => new THREE.Matrix4();

/** 쥐며느리: 다리·더듬이까지 (걷는 자세 그대로) */
const bug = (white: boolean) => () => pillBug(white, true);

function snail(look: ShellLook): THREE.BufferGeometry {
  return mergeColored([snail3d(look, true), moved(snailStalks(), M().makeTranslation(SNAIL_HEAD.x, SNAIL_HEAD.y, SNAIL_HEAD.z))]);
}

/** 지렁이: 고리 마디를 S자로 늘어놓는다 (환대는 굵고 옅다) */
function worm(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < WORM_RINGS; k++) {
    const a = k * 0.35;
    const band = (CLITELLUM as readonly number[]).includes(k) ? 1.14 : 1;
    const taper = k === 0 ? 0.72 : k === 1 ? 0.9 : k >= WORM_RINGS - 5 ? 1 - (k - (WORM_RINGS - 6)) * 0.1 : 1;
    const m = M().makeRotationY(-0.28 * Math.cos(a)).setPosition(0.08 * Math.sin(a), 0.045, BUG_LEN / 2 - k * WORM_GAP);
    m.scale(new THREE.Vector3(band * taper, band * taper, 1));
    parts.push(moved(wormRing(true), m, new THREE.Color(band > 1 ? WORM_BAND : WORM_SKIN)));
  }
  return mergeColored(parts);
}

/** 반딧불이: 몸과 빛나는 꽁무니 (빛 색으로 칠한다) */
function fly(glow: string): THREE.BufferGeometry {
  return mergeColored([firefly(), moved(fireflyLamp(), M(), new THREE.Color(glow))]);
}

/** 나비: 날개를 조금 들어 올린 모습 */
function butterfly(glass: boolean): THREE.BufferGeometry {
  return mergeColored([butterflyBody(), moved(butterflyWing(glass), M().makeRotationZ(0.35)), moved(butterflyWing(glass), M().makeRotationZ(Math.PI - 0.35))]);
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
  bug: bug(false),
  snail: () => snail(0),
  worm,
  spider: () => spider3d(false, true),
  'white-bug': bug(true),
  'gold-snail': () => snail(1),
  'blue-flower': () => flowerSprig(BLUE_FLOWER),
  'glow-mushroom': glowMushroom3d,
  firefly: () => fly('#e9ff6a'),
  butterfly: () => butterfly(false),
  'giant-mushroom': giantMushroom3d,
  'aurora-firefly': () => fly('#7af0e0'),
  'rainbow-snail': () => snail(2),
  'silver-spider': () => spider3d(true, true),
  glasswing: () => butterfly(true),
  'pond-frog': frog,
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
