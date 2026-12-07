/** 조작 버튼 아이콘 (24×24, 선 굵기 1.8). 외부 아이콘 의존 없이 직접 그린다 */
const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  play: svg('<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>'),
  pause: svg('<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3"/>'),
  rotateLeft: svg('<path d="M4.5 9.5A8 8 0 1 1 5 15"/><path d="M4 4.5v5h5"/>'),
  rotateRight: svg('<path d="M19.5 9.5A8 8 0 1 0 19 15"/><path d="M20 4.5v5h-5"/>'),
  // 정육면체를 반으로 가른 모양
  cut: svg('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M12 3v18" stroke-dasharray="2.2 2.2"/><path d="M4 7.5 12 12l8-4.5"/>'),
  sliders: svg('<path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
} as const;
