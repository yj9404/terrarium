/**
 * 따라가는 개체 옆의 작은 이름표 (SPEC-v2 3절): 이름, 배부름, 산 날.
 * 화면 좌표(CSS px)는 매 프레임 렌더 쪽이 계산해 넘긴다. 글자는 스냅샷이 올 때만 바꾼다.
 */
export interface NameTag {
  /** 글자를 바꾼다 (같으면 DOM을 건드리지 않는다) */
  setText(text: string): void;
  /** 개체 머리 위 화면 위치. null이면 숨긴다 (화면 밖이거나 단면에 가려짐) */
  place(x: number, y: number): void;
  hide(): void;
}

export function createNameTag(parent: HTMLElement): NameTag {
  const el = document.createElement('p');
  el.className = 'tag';
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  parent.append(el);
  let shown = '';
  return {
    setText(text) {
      if (text === shown) return;
      shown = text;
      el.textContent = text;
    },
    place(x, y) {
      el.hidden = false;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    },
    hide() {
      el.hidden = true;
    },
  };
}
