/**
 * 생물: 종마다 색과 크기가 다른 작은 상자 (SPEC 8절).
 * 스냅샷은 140ms마다 오므로 그 사이를 보간해 칸에서 칸으로 미끄러지듯 움직이게 한다.
 * 단면은 재질의 clipping 대신 개체마다 처리한다: 잘린 쪽 생물은 숨기고,
 * 흙 속 지렁이는 단면 뒤 몇 칸까지 단면 앞으로 끌어내 개미 관찰통처럼 보이게 한다.
 */
import * as THREE from 'three';
import { BUG, SNAIL, SPIDER, WORM } from '../sim/params';
import { Kind } from '../sim/world';
import { CRITTER_STRIDE, SNAPSHOT_INTERVAL, type Snapshot } from '../worker/protocol';
import { CENTER } from './scene';

/** 개체 수 상한 합 + 여유 */
const CAPACITY = BUG.cap + SPIDER.cap + SNAIL.cap + WORM.cap + 32;
/** 이보다 멀리 옮겨 간 개체(갓 태어났거나 크게 떨어짐)는 보간하지 않고 바로 옮긴다 */
const TELEPORT = 2.5;
/** 단면 뒤 이 깊이(칸)까지의 지렁이를 단면에 보인다 */
const WORM_SECTION_DEPTH = 3;

/** 종별 모양: 색, 크기(길이 = 진행 방향, 높이, 폭) */
const STYLE: Record<number, { color: number; size: [number, number, number] }> = {
  // 쥐며느리: 납작한 청회색 / 거미: 넓적한 검정 / 달팽이: 높고 둥근 주황 껍데기 / 지렁이: 가늘고 긴 분홍
  [Kind.BUG]: { color: 0x5d6782, size: [0.9, 0.45, 0.65] },
  [Kind.SPIDER]: { color: 0x1c1717, size: [0.95, 0.4, 0.95] },
  [Kind.SNAIL]: { color: 0xe08a2e, size: [0.85, 0.85, 0.7] },
  [Kind.WORM]: { color: 0xe98fa0, size: [1, 0.4, 0.4] },
};

interface Track {
  fx: number;
  fy: number;
  fz: number;
  tx: number;
  ty: number;
  tz: number;
  kind: number;
  dir: number;
}

export interface CritterLayer {
  setSnapshot(snap: Snapshot, now: number): void;
  update(now: number): void;
}

/** clipPlanes는 controls가 단면을 켜고 끌 때 채우고 비우는 배열 (비었으면 단면 없음) */
export function createCritters(scene: THREE.Scene, clipPlanes: readonly THREE.Plane[]): CritterLayer {
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, CAPACITY);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const color = new THREE.Color();
  mesh.setColorAt(0, color);

  let tracks = new Map<number, Track>();
  let order: number[] = [];
  let since = 0;
  const mtx = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  /** 지금 보간 중인 위치 */
  const current = (t: Track, a: number) => [t.fx + (t.tx - t.fx) * a, t.fy + (t.ty - t.fy) * a, t.fz + (t.tz - t.fz) * a];

  return {
    setSnapshot(snap, now) {
      const a = Math.min(1, (now - since) / SNAPSHOT_INTERVAL);
      const next = new Map<number, Track>();
      order = [];
      const C = snap.critters;
      for (let o = 0; o < C.length && order.length < CAPACITY; o += CRITTER_STRIDE) {
        const id = C[o];
        const tx = C[o + 1];
        const ty = C[o + 2];
        const tz = C[o + 3];
        const prev = tracks.get(id);
        let [fx, fy, fz] = prev ? current(prev, a) : [tx, ty, tz];
        if (Math.abs(fx - tx) + Math.abs(fy - ty) + Math.abs(fz - tz) > TELEPORT) [fx, fy, fz] = [tx, ty, tz];
        next.set(id, { fx, fy, fz, tx, ty, tz, kind: C[o + 4], dir: C[o + 5] });
        order.push(id);
      }
      tracks = next;
      since = now;
      // 색은 종이 바뀌지 않으니 스냅샷마다 한 번만 칠한다
      order.forEach((id, k) => mesh.setColorAt(k, color.setHex(STYLE[tracks.get(id)!.kind].color)));
      mesh.count = order.length;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    update(now) {
      const a = Math.min(1, (now - since) / SNAPSHOT_INTERVAL);
      const cut = clipPlanes[0];
      for (let k = 0; k < order.length; k++) {
        const t = tracks.get(order[k])!;
        const [x, y, z] = current(t, a);
        const [len, h, wid] = STYLE[t.kind].size;
        // 진행 방향(x축 또는 z축)으로 길쭉하게
        if (t.dir < 2) scale.set(len, h, wid);
        else scale.set(wid, h, len);
        // 칸 바닥(y − 0.5)에 올려놓는다
        pos.set(x - CENTER, y - 0.5 + h / 2, z - CENTER);
        const isWorm = t.kind === Kind.WORM;
        if (cut) {
          const d = cut.distanceToPoint(pos);
          if (isWorm && d >= 0 && d < WORM_SECTION_DEPTH) {
            // 단면(d = 0) 바로 앞으로 끌어낸다
            pos.addScaledVector(cut.normal, -d - wid / 2 - 0.02);
          } else if (d < 0 || isWorm) scale.setScalar(0);
        } else if (isWorm) scale.setScalar(0); // 흙 속이라 어차피 안 보인다
        mesh.setMatrixAt(k, mtx.compose(pos, quat, scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
