/**
 * 거미줄 (화면 전용 장식). 시뮬레이션에는 없고 밸런스와 상관없다.
 * 스냅샷의 거미 위치를 지켜보다가 거미가 한 자리(반경 DWELL.radius칸) 둘레에 DWELL.ticks틱 넘게 머물렀고,
 * 그곳이 유리벽이나 줄기 가까이면(SITE) 그 자리에 둥근 거미줄을 친다.
 * 거미줄은 LIFE 사이(1~3일)만큼 남았다가 끝 FADE 몫 동안 서서히 사라진다.
 * 아침 결로가 짙으면(결로 정도 DEW) 거미줄 위에 이슬방울이 맺혀 반짝인다.
 * 상태는 화면에만 있어 페이지를 다시 열면 거미줄은 새로 친다.
 */
import * as THREE from 'three';
import { TIME } from '../sim/params';
import { Cell, Kind, TOP, X, Z, idx } from '../sim/world';
import { CRITTER_STRIDE, type Snapshot } from '../worker/protocol';
import { CENTER } from './scene';
import type { LiftFn } from './terrain';
import { hash } from './textures';

/** 머물렀다고 보는 반경(칸, 세 축 각각)과 시간(틱) */
const DWELL = { radius: 2, ticks: 30 };
/** 거미줄을 칠 자리: 유리벽에서 wall칸 안, 또는 줄기에서 stem칸 안(높이는 아래 1칸 ~ 위 2칸) */
const SITE = { wall: 2, stem: 2 };
/** 남는 시간 (일): min + 0~spread. 끝 fade 몫 동안 옅어지고, 처음 spin틱 동안 쳐진다 */
const LIFE = { min: 1, spread: 2, fade: 0.3, spin: 40 };
/** 한꺼번에 남는 거미줄 수, 서로 떨어진 거리 (칸) */
const MAX_WEBS = 18;
const SPACING = 4;
/** 거미줄 모양: 반지름(칸), 살 수, 나선 고리 수, 거미 칸 위로 가운데 높이(칸) */
const WEB = { radius: 0.85, spokes: 11, rings: 6, lift: 0.75 };
/** 줄 색 (sRGB)과 불투명도 */
const SILK = { color: '#eef2f4', alpha: 0.55 };
/** 이슬: 결로 정도 from~to에서 0→1로 맺힌다. 거미줄마다 방울 수, 방울 크기(칸), 밝기 배율(더해 그린다), 반짝임 빠르기 */
const DEW = { from: 0.35, to: 0.75, drops: 36, size: 0.2, bright: 1.6, twinkle: 2.2 };

interface Web {
  /** 장면 좌표 가운데 */
  c: THREE.Vector3;
  /** 거미줄 면 안의 두 축 (가로·세로) */
  u: THREE.Vector3;
  v: THREE.Vector3;
  /** 친 시각과 남는 시간 (틱) */
  born: number;
  life: number;
  seed: number;
  /** 줄 가지 끝(고정점): 장면 좌표 */
  anchors: THREE.Vector3[];
}

/** 거미줄 한 장의 가운데와 면 안의 두 축 (u 가로, v 세로 위) */
export interface WebSpot {
  readonly c: THREE.Vector3;
  readonly u: THREE.Vector3;
  readonly v: THREE.Vector3;
}

export interface Webs {
  setSnapshot(snap: Snapshot): void;
  /** 매 프레임: dew는 결로 정도 (0~1, glass.fog), cellPx는 화면에서 칸 한 변의 픽셀 수 (이슬방울 크기) */
  update(now: number, dew: number, cellPx: number): void;
  /** 지금 남은 거미줄 가운데 (장면 좌표). bench에서 화면으로 찾아볼 때 쓴다 */
  centers(): THREE.Vector3[];
  /** p에서 max칸 안의 가장 가까운, 다 쳐진(반쯤 넘게 보이는) 거미줄. 없으면 null (거미가 거미줄에 앉는 모습) */
  find(p: THREE.Vector3, max: number): WebSpot | null;
}

export function createWebs(scene: THREE.Scene, clipPlanes: THREE.Plane[], lift: LiftFn): Webs {
  const webs: Web[] = [];
  /** 거미 id → 머물기 시작한 자리와 틱 */
  const stay = new Map<number, { x: number; y: number; z: number; since: number }>();
  let lastTick = -1;
  let tickNow = 0;

  const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, clippingPlanes: clipPlanes });
  const lineGeo = new THREE.BufferGeometry();
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  scene.add(lines);

  // 이슬방울 크기는 칸 크기에 맞춰 픽셀로 준다 (직교 카메라에서는 거리로 줄어들지 않는다)
  const dropMat = new THREE.PointsMaterial({
    size: 2,
    sizeAttenuation: false,
    map: dropTexture(),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    clippingPlanes: clipPlanes,
  });
  const dropGeo = new THREE.BufferGeometry();
  const drops = new THREE.Points(dropGeo, dropMat);
  drops.frustumCulled = false;
  scene.add(drops);

  const silk = new THREE.Color(SILK.color);
  /** 거미줄마다 줄 꼭짓점 범위와 방울 범위 (색 알파를 고칠 때 쓴다) */
  let lineRanges: Array<[number, number]> = [];
  let dropPhase = new Float32Array(0);

  /** 거미줄 한 장의 선분 꼭짓점과 이슬방울 자리를 만든다 */
  function shape(w: Web, seg: number[], dots: number[]): void {
    const at = (r: number, a: number) => {
      const p = w.c.clone().addScaledVector(w.u, Math.cos(a) * r).addScaledVector(w.v, Math.sin(a) * r);
      return p;
    };
    const jitter = (k: number) => 0.85 + 0.3 * hash(w.seed, k, 3.1);
    const angles = Array.from({ length: WEB.spokes }, (_, k) => ((k + 0.3 * hash(w.seed, k, 1.7)) / WEB.spokes) * Math.PI * 2);
    const rim = angles.map((a, k) => at(WEB.radius * jitter(k), a));
    // 살: 가운데에서 테두리까지
    for (const p of rim) seg.push(w.c.x, w.c.y, w.c.z, p.x, p.y, p.z);
    // 나선 고리: 살 사이를 잇는다 (안쪽일수록 촘촘하지 않게 고르게)
    for (let ring = 1; ring <= WEB.rings; ring++) {
      const f = (ring / (WEB.rings + 0.5)) * (1 + 0.05 * Math.sin(ring + w.seed));
      for (let k = 0; k < WEB.spokes; k++) {
        const a = w.c.clone().lerp(rim[k], f);
        const b = w.c.clone().lerp(rim[(k + 1) % WEB.spokes], f);
        seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    // 테두리에서 고정점까지 당긴 줄
    w.anchors.forEach((q, k) => {
      const p = rim[Math.floor((k / w.anchors.length) * WEB.spokes)];
      seg.push(p.x, p.y, p.z, q.x, q.y, q.z);
    });
    // 이슬: 나선 고리 위 아무 데나
    for (let k = 0; k < DEW.drops; k++) {
      const s = Math.floor(hash(w.seed, k, 5.3) * WEB.spokes);
      const f = (1 + Math.floor(hash(w.seed, k, 7.9) * WEB.rings)) / (WEB.rings + 0.5);
      const t = hash(w.seed, k, 9.7);
      const a = w.c.clone().lerp(rim[s], f);
      const b = w.c.clone().lerp(rim[(s + 1) % WEB.spokes], f);
      a.lerp(b, t);
      dots.push(a.x, a.y, a.z);
    }
  }

  /** 거미줄 목록이 바뀌면 묶음 버퍼를 다시 만든다 */
  function rebuild(): void {
    const seg: number[] = [];
    const dots: number[] = [];
    lineRanges = [];
    for (const w of webs) {
      const from = seg.length / 3;
      shape(w, seg, dots);
      lineRanges.push([from, seg.length / 3]);
    }
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array((seg.length / 3) * 4), 4));
    dropGeo.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
    dropGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array((dots.length / 3) * 4), 4));
    dropPhase = Float32Array.from({ length: dots.length / 3 }, (_, k) => hash(k, 2.3, 8.1) * Math.PI * 2);
  }

  /** 지금 틱에 거미줄 하나가 보이는 정도 (0~1) */
  function strength(w: Web): number {
    const age = tickNow - w.born;
    const spun = Math.min(1, age / LIFE.spin);
    const left = 1 - age / w.life;
    return Math.max(0, spun * Math.min(1, left / LIFE.fade));
  }

  /** 격자 (x, y, z) 둘레에 거미줄을 칠 자리면 그 고정점들(장면 좌표)과 면 방향. 아니면 null */
  function site(cells: Uint8Array, x: number, y: number, z: number): { anchors: THREE.Vector3[]; normal: THREE.Vector3 } | null {
    const toScene = (gx: number, gy: number, gz: number) => new THREE.Vector3(gx - CENTER, gy, gz - CENTER);
    // 유리벽: 가까운 벽 쪽 고정점과 바닥 쪽 고정점. 면은 벽에 수직으로 서서 벽에서 뻗어 나온다
    const dx = x - 1 <= SITE.wall ? -(x - 0.5) : X - 2 - x <= SITE.wall ? X - 1.5 - x : 0;
    const dz = z - 1 <= SITE.wall ? -(z - 0.5) : Z - 2 - z <= SITE.wall ? Z - 1.5 - z : 0;
    if (dx || dz) {
      const useX = dx !== 0 && (dz === 0 || Math.abs(dx) <= Math.abs(dz));
      const wall = useX ? toScene(x + dx, y + 1, z) : toScene(x, y + 1, z + dz);
      const along = useX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      const up = toScene(x, y + 1.6, z).add(useX ? new THREE.Vector3(dx * 0.5, 0, 0) : new THREE.Vector3(0, 0, dz * 0.5));
      return { anchors: [wall, toScene(x, y - 0.4, z), up], normal: along };
    }
    // 줄기: 가장 가까운 줄기 칸과 바닥
    let best: THREE.Vector3 | null = null;
    let bestD = Infinity;
    for (let sy = -1; sy <= 2; sy++)
      for (let sz = -SITE.stem; sz <= SITE.stem; sz++)
        for (let sx = -SITE.stem; sx <= SITE.stem; sx++) {
          const gx = x + sx;
          const gy = y + sy;
          const gz = z + sz;
          if (gx < 1 || gz < 1 || gx > X - 2 || gz > Z - 2 || gy < 1 || gy > TOP) continue;
          if (cells[idx(gx, gy, gz)] !== Cell.STEM) continue;
          const d = sx * sx + sz * sz + sy * sy * 0.25;
          if (d < bestD && (sx || sz)) {
            bestD = d;
            best = toScene(gx, Math.max(gy, y + 1), gz);
          }
        }
    if (!best) return null;
    const toStem = best.clone().sub(toScene(x, y + 1, z)).setY(0).normalize();
    // 면은 줄기 쪽 방향을 품는다 (줄기와 거미 자리 사이에 걸린다): 법선은 그에 수직인 수평 방향
    return { anchors: [best, toScene(x, y - 0.4, z)], normal: new THREE.Vector3(-toStem.z, 0, toStem.x) };
  }

  function spin(cells: Uint8Array, x: number, y: number, z: number): boolean {
    const s = site(cells, x, y, z);
    if (!s) return false;
    const c = new THREE.Vector3(x - CENTER, y + WEB.lift + lift(x, y, z), z - CENTER);
    for (const a of s.anchors) a.y += lift(x, y, z);
    if (webs.some((w) => w.c.distanceTo(c) < SPACING)) return false;
    const u = new THREE.Vector3(0, 1, 0).cross(s.normal).normalize();
    const v = new THREE.Vector3(0, 1, 0);
    const seed = hash(x * 1.3, y * 0.7, z * 2.1 + tickNow * 0.001);
    const life = (LIFE.min + LIFE.spread * seed) * TIME.dayTicks;
    if (webs.length >= MAX_WEBS) webs.shift();
    webs.push({ c, u, v, born: tickNow, life, seed: seed * 997, anchors: s.anchors });
    return true;
  }

  return {
    setSnapshot(snap) {
      // 처음부터 다시 시작했거나 시간이 거꾸로 갔다: 다 걷는다
      if (snap.tick < lastTick) {
        webs.length = 0;
        stay.clear();
      }
      lastTick = tickNow = snap.tick;
      let changed = false;
      for (let k = webs.length - 1; k >= 0; k--)
        if (tickNow - webs[k].born >= webs[k].life) {
          webs.splice(k, 1);
          changed = true;
        }
      const C = snap.critters;
      const seen = new Set<number>();
      for (let o = 0; o < C.length; o += CRITTER_STRIDE) {
        if (C[o + 4] !== Kind.SPIDER) continue;
        const id = C[o];
        const x = C[o + 1];
        const y = C[o + 2];
        const z = C[o + 3];
        seen.add(id);
        const s = stay.get(id);
        const r = DWELL.radius;
        if (!s || Math.abs(s.x - x) > r || Math.abs(s.y - y) > r || Math.abs(s.z - z) > r) {
          stay.set(id, { x, y, z, since: snap.tick });
          continue;
        }
        if (snap.tick - s.since < DWELL.ticks) continue;
        // 한 번 치고 나면 다시 머물기를 센다
        s.since = snap.tick;
        if (spin(snap.cells, x, y, z)) changed = true;
      }
      for (const id of stay.keys()) if (!seen.has(id)) stay.delete(id);
      if (changed) rebuild();
    },
    update(now, dew, cellPx) {
      dropMat.size = Math.max(1.5, DEW.size * cellPx);
      const lineColor = lineGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
      const dropColor = dropGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
      lines.visible = drops.visible = webs.length > 0;
      if (!lineColor || !dropColor || !webs.length) return;
      const wet = THREE.MathUtils.smoothstep(dew, DEW.from, DEW.to);
      const time = now / 1000;
      webs.forEach((w, k) => {
        const a = strength(w);
        const [from, to] = lineRanges[k];
        // 이슬이 맺히면 줄도 조금 더 잘 보인다
        const alpha = a * SILK.alpha * (1 + 0.5 * wet);
        for (let i = from; i < to; i++) lineColor.setXYZW(i, silk.r, silk.g, silk.b, alpha);
        for (let d = 0; d < DEW.drops; d++) {
          const i = k * DEW.drops + d;
          const glint = 0.45 + 0.55 * Math.max(0, Math.sin(time * DEW.twinkle + dropPhase[i]));
          const b = Math.min(1, a * wet * glint * DEW.bright);
          dropColor.setXYZW(i, b, b, b, b);
        }
      });
      lineColor.needsUpdate = true;
      dropColor.needsUpdate = true;
      drops.visible = wet > 0.01;
    },
    centers: () => webs.map((w) => w.c.clone()),
    find(p, max) {
      let best: Web | null = null;
      let bestD = max * max;
      for (const w of webs) {
        const d = w.c.distanceToSquared(p);
        if (d < bestD && strength(w) > 0.5) {
          bestD = d;
          best = w;
        }
      }
      return best;
    },
  };
}

/** 둥근 방울 무늬 (가운데가 밝고 가장자리로 사라진다) */
function dropTexture(): THREE.Texture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const v = Math.round(255 * Math.max(0, 1 - d) ** 1.1);
      data.set([255, 255, 255, v], (y * n + x) * 4);
    }
  const tex = new THREE.DataTexture(data, n, n);
  tex.needsUpdate = true;
  return tex;
}
