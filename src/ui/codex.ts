/**
 * 도감 화면 (SPEC-v2 2절): 등급별 카드 목록과 진행률.
 * 발견한 카드는 모델 미리보기·이름·등급·처음 발견한 날·최대 수와 "찾기", 못 찾은 카드는 실루엣과 힌트.
 * 기본 등급은 못 찾아도 이름까지 보이고, 전설은 이름도 힌트도 "???"다.
 */
import { preview } from '../render/preview';
import { CODEX, type CodexEntry, GRADES, type Grade } from '../sim/codex';
import type { CodexSave } from './codex-store';
import { lang, t } from './i18n';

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
  // 종 이름은 영어로 고정, 나머지 라벨과 힌트는 언어를 따른다
  const name = el('b', 'name', named ? e.name.en : e.grade === 'legendary' ? '???' : t('undiscovered'));
  if (named) name.lang = 'en';
  body.append(name);
  if (rec) {
    body.append(el('span', 'meta', t('firstSeen', { day: rec.firstDay, max: rec.maxCount.toLocaleString(lang() === 'ko' ? 'ko-KR' : 'en-US') })));
    const find = el('button', 'find', t('find'));
    find.type = 'button';
    find.disabled = !canFind(e.id);
    find.title = t(find.disabled ? 'notHere' : 'findTip');
    find.addEventListener('click', () => onFind(e.id));
    li.append(body, find);
    return li;
  }
  body.append(el('span', 'meta', e.hint[lang()]));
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
      head.append(el('h2', undefined, t('codex')), el('span', 'progress', `${found()} / ${total()}`));
      frag.append(head);
      for (const g of GRADES) {
        const sec = el('section', `grade ${g}`);
        const h = el('h3');
        h.append(el('span', undefined, t(`grade.${g}`)), el('span', 'progress', `${found(g)} / ${total(g)}`));
        const list = el('ul', 'cards');
        for (const e of CODEX) if (e.grade === g) list.append(card(e, save, canFind, onFind));
        sec.append(h, list);
        frag.append(sec);
      }
      root.replaceChildren(frag);
    },
  };
}
