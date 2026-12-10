/** 버튼 몇 개 수준의 UI라 프레임워크 없이 DOM을 직접 다룬다 */
import { type Key, setText } from './i18n';

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} 요소가 없습니다`);
  return el as T;
};

/** 하나만 눌린 상태가 되는 버튼 묶음. 글자 대신 문구 키를 주면 언어를 바꿀 때 따라 바뀐다 */
export function segmented<V extends string | number>(
  el: HTMLElement,
  items: ReadonlyArray<readonly [V, string | { t: Key }]>,
  current: V,
  onChange: (v: V) => void,
): void {
  el.replaceChildren(
    ...items.map(([v, label]) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (typeof label === 'string') b.textContent = label;
      else setText(b, label.t);
      b.setAttribute('aria-pressed', String(v === current));
      b.addEventListener('click', () => {
        for (const c of el.children) c.setAttribute('aria-pressed', String(c === b));
        onChange(v);
      });
      return b;
    }),
  );
}

/** 눌림 상태를 토글하는 버튼 */
export function toggle(el: HTMLButtonElement, onChange: (on: boolean) => void): void {
  el.addEventListener('click', () => {
    const on = el.getAttribute('aria-pressed') !== 'true';
    el.setAttribute('aria-pressed', String(on));
    onChange(on);
  });
}
