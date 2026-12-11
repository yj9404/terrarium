/**
 * 실사풍 수면(render/water.ts): 웅덩이 한가운데 열을 씨앗이 차지해 물 칸이 없어도 수면에 구멍이 뚫리지 않는다.
 * 예전에는 그런 열을 "둘레보다 낮은 마른 열"로 보고 비워 두어 칸 크기 사각 구멍 사이로 바닥 지형이 비쳤다.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CENTER } from '../src/render/scene';
import { createWater } from '../src/render/water';
import { Cell, N, X, Z, idx } from '../src/sim/world';

/** 흙 y 1~3, 웅덩이 (10~14, 10~14) y 4~5. hole이면 가운데 열 (12, 12)의 물 자리를 씨앗이 차지한다 */
function pond(hole: boolean): Uint8Array {
  const T = new Uint8Array(N);
  for (let z = 1; z < Z - 1; z++)
    for (let x = 1; x < X - 1; x++) {
      for (let y = 1; y <= 3; y++) T[idx(x, y, z)] = Cell.SOIL;
      if (x >= 10 && x <= 14 && z >= 10 && z <= 14) for (let y = 4; y <= 5; y++) T[idx(x, y, z)] = Cell.WATER;
    }
  if (hole) for (let y = 4; y <= 5; y++) T[idx(12, y, 12)] = Cell.SEED;
  return T;
}

/** 열 (x, z)를 덮는 윗면(법선이 위) 사각형이 있는가 */
function coversTop(mesh: THREE.Mesh, x: number, z: number): boolean {
  const g = mesh.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const quads = g.drawRange.count / 6;
  const x0 = x - 0.5 - CENTER;
  const z0 = z - 0.5 - CENTER;
  for (let q = 0; q < quads; q++) {
    const v = q * 4;
    if (nor.getY(v) !== 1) continue;
    if (Math.abs(pos.getX(v) - x0) < 1e-6 && Math.abs(pos.getZ(v) - z0) < 1e-6) return true;
  }
  return false;
}

describe('실사풍 수면', () => {
  it('웅덩이 안에서 물 칸이 없는 열도 수면으로 덮는다', () => {
    const water = createWater(new THREE.Scene(), []);
    // 매끄러운 지표: 흙 윗면 (y 3.5)
    water.setRealistic(true, () => 3.5);
    const T = pond(true);
    water.setCells(T, new Uint8Array(N), () => {});
    for (let t = 0; t <= 20_000; t += 100) water.update(t);
    expect(coversTop(water.mesh, 11, 12)).toBe(true);
    expect(coversTop(water.mesh, 12, 12)).toBe(true);
  });

  it('웅덩이 밖 마른 땅으로는 수면을 늘이지 않는다', () => {
    const water = createWater(new THREE.Scene(), []);
    water.setRealistic(true, () => 3.5);
    water.setCells(pond(false), new Uint8Array(N), () => {});
    for (let t = 0; t <= 20_000; t += 100) water.update(t);
    // 물가 열(웅덩이 바로 바깥)은 맞닿은 수면보다 낮은 마른 땅이라 비워 둔다
    expect(coversTop(water.mesh, 9, 12)).toBe(false);
    expect(coversTop(water.mesh, 10, 12)).toBe(true);
  });
});
