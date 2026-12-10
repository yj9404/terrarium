/**
 * balance·codex 스크립트의 시드별 결과 파일. 시드를 나눠 돌린 결과(GitHub Actions의 matrix)를 나중에 합쳐 같은 보고서를 내려고
 * 보고서가 아니라 시드별 원자료를 남긴다. 목표 판정은 읽는 쪽이 지금 코드로 다시 한다.
 */
import { readFileSync, writeFileSync } from 'node:fs';

export interface ResultFile<R> {
  script: 'balance' | 'codex';
  days: number;
  results: R[];
}

/** NaN(그날 그 종이 없음 등)은 JSON에서 null이 되므로 읽을 때 되돌린다. 결과에 원래 null인 값은 없다 */
const revive = (_: string, v: unknown) => (v === null ? NaN : v);

export function saveResults<R>(file: string, data: ResultFile<R>): void {
  writeFileSync(file, JSON.stringify(data));
}

/**
 * 여러 파일을 합친다. 스크립트와 일수가 같아야 하고, 같은 시드가 여러 파일에 있으면 오류다.
 * 시드 순서로 정렬해 돌려준다
 */
export function loadResults<R extends { seed: number }>(files: string[], script: ResultFile<R>['script']): ResultFile<R> {
  let days = 0;
  const bySeed = new Map<number, R>();
  for (const file of files) {
    const data = JSON.parse(readFileSync(file, 'utf8'), revive) as ResultFile<R>;
    if (data.script !== script) throw new Error(`${file}: ${script} 결과가 아니다 (${data.script})`);
    if (days && data.days !== days) throw new Error(`${file}: 일수가 다르다 (${data.days}일, 앞 파일은 ${days}일)`);
    days = data.days;
    for (const r of data.results) {
      if (bySeed.has(r.seed)) throw new Error(`${file}: 시드 ${r.seed}가 이미 다른 파일에 있다`);
      bySeed.set(r.seed, r);
    }
  }
  if (!bySeed.size) throw new Error('결과 파일에 시드가 없다');
  return { script, days, results: [...bySeed.values()].sort((a, b) => a.seed - b.seed) };
}

/** 시드 목록을 "1~10" 또는 "1~3, 7"처럼 줄여 쓴다 */
export function seedLabel(seeds: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < seeds.length; ) {
    let j = i;
    while (j + 1 < seeds.length && seeds[j + 1] === seeds[j] + 1) j++;
    parts.push(i === j ? `${seeds[i]}` : `${seeds[i]}~${seeds[j]}`);
    i = j + 1;
  }
  return parts.join(', ');
}

/** 마크다운 표 한 개 */
export function mdTable(header: (string | number)[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.map((c) => String(c).replaceAll('|', '\\|')).join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}
