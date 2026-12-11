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
  // 펼친 공책 (관찰 일지)
  journal: svg('<path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z"/><path d="M12 6.5v13"/>'),
  // 손 (개입 도구)
  hand: svg('<path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-.5a6 6 0 0 1-5-2.7L3.8 14.6a1.5 1.5 0 0 1 2.4-1.8L8 15"/>'),
  // 돋보기 속 잎 (도감)
  codex: svg('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/><path d="M8 13c0-3 2-5 5-5 0 3-2 5-5 5z"/><path d="M8 13l2.5-2.5"/>'),
  // 큰 화면 모서리에 떠 있는 작은 창 (상자만 따로 띄우기)
  pip: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11.5" width="6" height="4.5" rx="1" fill="currentColor" stroke="none"/>'),
  // 눈 (눈높이로 보기)
  eye: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  // 필름 한 칸 속 재생 (타임랩스)
  timelapse: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h2M3 15h2M19 9h2M19 15h2"/><path d="M10 9.5v5l4-2.5z" fill="currentColor" stroke="none"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  sliders: svg('<path d="M5 7h9M18 7h1M5 17h1M10 17h9"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
} as const;
