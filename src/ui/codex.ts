/**
 * 도감 화면 (SPEC-v2 2절): 등급별 카드 목록과 진행률.
 * 발견한 카드는 모델 미리보기·이름·등급·처음 발견한 날·최대 수와 "찾기", 못 찾은 카드는 실루엣과 힌트.
 * 기본 등급은 못 찾아도 이름까지 보이고, 전설은 이름도 힌트도 "???"다.
 */
import { preview } from '../render/preview';
import { CODEX, type CodexEntry, GRADES, type Grade } from '../sim/codex';
import type { CodexSave } from './codex-store';

export const GRADE_NAMES: Record<Grade, string> = { basic: '기본', rare: '희귀', conditional: '조건부', legendary: '전설' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export interface CodexPanel {
  /** 저장된 도감으로 다시 그린다. canFind(id)가 false면 "찾기"를 막는다 (지금 상자에 없음) */
  render(save: CodexSave, canFind: (id: string) => boolean): void;
}

function card(e: CodexEntry, save: CodexSave, canFind: (id: string) => boolean, onFind: (id: string) => void): HTMLElement {
  const rec = save.entries[e.id];
  const li = el('li', rec ? 'card found' : 'card');
  const pic = el('div', 'pic');
  // 못 찾은 전설은 실루엣도 보이지 않는다 (힌트도 ???)
  const url = rec || e.grade !== 'legendary' ? preview(e.id) : null;
  if (url) {
    const img = el('img');
    img.src = url;
    img.alt = '';
    pic.append(img);
  } else pic.append(el('span', 'unknown', '?'));
  li.append(pic);
  const body = el('div', 'body');
  const named = rec || e.grade === 'basic';
  body.append(el('b', 'name', named ? e.name.ko : e.grade === 'legendary' ? '???' : '미발견'));
  if (rec) {
    body.append(el('span', 'meta', `${rec.firstDay}일차 처음 발견 · 최대 ${rec.maxCount.toLocaleString('ko-KR')}`));
    const find = el('button', 'find', '찾기');
    find.type = 'button';
    find.disabled = !canFind(e.id);
    find.title = find.disabled ? '지금 상자 안에는 없어요' : '상자 안에서 찾아 따라가기';
    find.addEventListener('click', () => onFind(e.id));
    li.append(body, find);
    return li;
  }
  body.append(el('span', 'meta', e.hint));
  li.append(body);
  return li;
}

export function createCodexPanel(root: HTMLElement, onFind: (id: string) => void): CodexPanel {
  return {
    render(save, canFind) {
      const found = (g?: Grade) => CODEX.filter((e) => (!g || e.grade === g) && save.entries[e.id]).length;
      const total = (g?: Grade) => CODEX.filter((e) => !g || e.grade === g).length;
      const frag = document.createDocumentFragment();
      const head = el('div', 'codex-head');
      head.append(el('h2', undefined, '도감'), el('span', 'progress', `${found()} / ${total()}`));
      frag.append(head);
      for (const g of GRADES) {
        const sec = el('section', `grade ${g}`);
        const h = el('h3');
        h.append(el('span', undefined, GRADE_NAMES[g]), el('span', 'progress', `${found(g)} / ${total(g)}`));
        const list = el('ul', 'cards');
        for (const e of CODEX) if (e.grade === g) list.append(card(e, save, canFind, onFind));
        sec.append(h, list);
        frag.append(sec);
      }
      root.replaceChildren(frag);
    },
  };
}
