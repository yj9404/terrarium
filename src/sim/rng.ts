/**
 * 시드 고정 난수 (mulberry32).
 * 시뮬레이션의 모든 무작위는 여기서만 뽑는다. 같은 시드면 같은 결과가 나와야
 * 밸런스 테스트를 재현할 수 있다. 상태가 32비트 정수 하나라 저장도 쉽다.
 */
export class Rng {
  private s: number;

  constructor(seed: number) {
    this.s = seed >>> 0;
  }

  /** [0, 1) 실수 */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [0, n) 정수 */
  int(n: number): number {
    return (this.next() * n) | 0;
  }

  /** [a, b) 실수 */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  get state(): number {
    return this.s;
  }

  set state(v: number) {
    this.s = v >>> 0;
  }
}
