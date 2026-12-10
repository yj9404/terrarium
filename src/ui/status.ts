/**
 * 현황 패널 (SPEC 11절): 종별 개체 수와 하루 전 대비 변화, 최근 12일 추이(종마다 자기 최댓값 기준),
 * 물 총량, 관찰 일지.
 * 그래프 색은 dataviz 기준 팔레트의 순서를 그대로 쓰고(라이트·다크 각각 검증),
 * 숫자는 옆 목록에 늘 글자로 보이게 해 색만으로 읽지 않아도 되게 한다.
 */
import { JOURNAL, TIME } from '../sim/params';
import type { Sample } from '../sim/world';
import type { Status } from '../worker/protocol';
import { onLang, setText, t } from './i18n';
import { eventText, isMajor } from './text';

type Key = Exclude<keyof Sample, 'tick' | 'water'>;

/**
 * 그래프에 선으로 그리는 종. 고정 순서이고, 색은 이 순서대로 팔레트 칸을 받는다 (팔레트가 7색이라 7종까지).
 * 종 이름은 언어 설정과 상관없이 영어(도감 이름)로 고정한다
 */
const SERIES: ReadonlyArray<readonly [Key, string]> = [
  ['bugs', 'Woodlouse'],
  ['snails', 'Snail'],
  ['plants', 'Grass'],
  ['fungi', 'Mushroom'],
  ['worms', 'Earthworm'],
  ['moss', 'Moss'],
  ['spiders', 'Spider'],
];
/** 목록에 숫자로만 보이는 종 (선이 7개를 넘으면 서로 구분되지 않아 그래프에는 넣지 않는다) */
const LISTED: ReadonlyArray<readonly [Key, string]> = [
  ['ferns', 'Fern'],
  ['succulents', 'Succulent'],
  ['clover', 'Clover'],
  ['flowers', 'Flower'],
];
const ROWS = [...SERIES, ...LISTED];
const COLORS = {
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
};
/** 하루치 기록 수 */
const PER_DAY = TIME.dayTicks / JOURNAL.sampleTicks;
/** 그래프에 그리는 기간 */
const CHART_SAMPLES = 12 * PER_DAY;
const JOURNAL_SHOWN = 14;

const tone = (): 'light' | 'dark' => (document.documentElement.dataset.tone === 'dark' ? 'dark' : 'light');
const dayOf = (tick: number) => Math.floor(tick / TIME.dayTicks) + 1;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export interface StatusPanel {
  update(s: Status): void;
  /** 톤이 바뀌거나 패널이 다시 보일 때 */
  redraw(): void;
}

export function createStatus(root: HTMLElement): StatusPanel {
  const pop = el('div', 'pop');
  pop.lang = 'en';
  const fig = el('div', 'fig');
  const canvas = el('canvas');
  canvas.setAttribute('role', 'img');
  canvas.dataset.tAria = 'chartAria';
  canvas.setAttribute('aria-label', t('chartAria'));
  const tip = el('div', 'tip');
  tip.hidden = true;
  fig.append(canvas, tip);
  const cap = el('p', 'cap');
  setText(cap, 'chartCap');
  const meta = el('p', 'meta');
  const logTitle = el('h2');
  setText(logTitle, 'journal');
  // 일지 사건 문장은 영어로 고정 (날짜 라벨만 언어를 따른다)
  const log = el('ul', 'log');
  log.lang = 'en';
  const local = el('p', 'cap');
  setText(local, 'localOnly');
  root.append(pop, fig, cap, meta, logTitle, log, local);

  // 목록 줄은 한 번 만들고 숫자만 바꾼다
  const rows = ROWS.map(([, name], k) => {
    const key = el('span', k < SERIES.length ? 'key' : 'key none');
    const label = el('span', 'name', name);
    const n = el('span', 'n');
    const value = el('b');
    const delta = el('small');
    n.append(value, delta);
    pop.append(key, label, n);
    return { key, value, delta };
  });

  let last: Status | null = null;
  let hover: number | null = null;

  function paintKeys(): void {
    const colors = COLORS[tone()];
    rows.forEach((r, k) => {
      if (k < SERIES.length) r.key.style.background = colors[k];
    });
  }

  function chartSamples(): Sample[] {
    return last ? last.samples.slice(-CHART_SAMPLES) : [];
  }

  function draw(): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = fig.clientWidth;
    const h = fig.clientHeight;
    if (w === 0 || h === 0) return;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const data = chartSamples();
    const ink = getComputedStyle(root).color;
    // 바닥선만 옅게
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = ink;
    ctx.fillRect(0, h - 1, w, 1);
    ctx.globalAlpha = 1;
    if (data.length < 2) return;
    const sx = w / (CHART_SAMPLES - 1);
    const x0 = w - (data.length - 1) * sx;
    const colors = COLORS[tone()];
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    SERIES.forEach(([k], s) => {
      let mx = 1;
      for (const d of data) mx = Math.max(mx, d[k]);
      ctx.strokeStyle = colors[s];
      ctx.beginPath();
      data.forEach((d, j) => {
        const x = x0 + j * sx;
        const y = h - 3 - (d[k] / mx) * (h - 8);
        if (j) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    });
    if (hover !== null && hover < data.length) {
      const x = Math.round(x0 + hover * sx) + 0.5;
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  /** 십자선 위치의 모든 종 값을 보여 준다 (값이 먼저, 이름은 뒤에) */
  function showTip(clientX: number): void {
    const data = chartSamples();
    if (data.length < 2) return;
    const r = fig.getBoundingClientRect();
    const sx = r.width / (CHART_SAMPLES - 1);
    const x0 = r.width - (data.length - 1) * sx;
    const j = Math.max(0, Math.min(data.length - 1, Math.round((clientX - r.left - x0) / sx)));
    hover = j;
    const d = data[j];
    const colors = COLORS[tone()];
    const head = el('p', 'tip-head', t('day', { n: dayOf(d.tick) }));
    const list = el('ul');
    SERIES.forEach(([k, name], s) => {
      const li = el('li');
      const key = el('span', 'tip-key');
      key.style.background = colors[s];
      li.append(key, el('b', undefined, String(d[k])), el('span', undefined, name));
      list.append(li);
    });
    tip.replaceChildren(head, list);
    tip.hidden = false;
    const left = x0 + j * sx;
    tip.style.left = `${Math.min(r.width - tip.offsetWidth, Math.max(0, left - tip.offsetWidth / 2))}px`;
    draw();
  }
  const hideTip = () => {
    hover = null;
    tip.hidden = true;
    draw();
  };
  fig.addEventListener('pointermove', (e) => showTip(e.clientX));
  fig.addEventListener('pointerdown', (e) => showTip(e.clientX));
  fig.addEventListener('pointerleave', hideTip);
  new ResizeObserver(draw).observe(fig);

  const panel: StatusPanel = {
    update(s) {
      last = s;
      // 하루 전 기록과 비교
      const ago = s.samples.length > PER_DAY ? s.samples[s.samples.length - 1 - PER_DAY] : null;
      ROWS.forEach(([k], i) => {
        const v = s.now[k];
        rows[i].value.textContent = String(v);
        if (ago) {
          const d = v - ago[k];
          rows[i].delta.textContent = d === 0 ? '±0' : d > 0 ? `+${d}` : `−${-d}`;
        } else rows[i].delta.textContent = '';
      });
      meta.textContent = t('meta', { water: s.now.water.toFixed(0), lid: t(s.lidOpen ? 'lidIsOpen' : 'lidIsClosed') });
      log.replaceChildren(
        ...s.events
          .slice(-JOURNAL_SHOWN)
          .reverse()
          .map((e) => {
            const li = el('li', isMajor(e) ? 'major' : undefined);
            const day = el('b', undefined, t('day', { n: e.day }));
            day.lang = document.documentElement.lang;
            li.append(day, document.createTextNode(eventText(e)));
            return li;
          }),
      );
      paintKeys();
      draw();
    },
    redraw() {
      paintKeys();
      draw();
    },
  };
  // 값이 들어간 문장(물 총량, 일지 날짜)은 언어를 바꾸면 다시 쓴다
  onLang(() => last && panel.update(last));
  return panel;
}
