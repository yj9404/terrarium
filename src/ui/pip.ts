/**
 * 상자만 떼어 내 항상 위에 띄우기 (Document Picture-in-Picture, Chrome·Edge 데스크톱).
 * 캔버스 요소를 PiP 창의 문서로 옮기고, 창이 닫히면 원래 자리로 되돌린다.
 * 조작부·패널은 원래 창에 그대로 두고, 상자를 돌리거나 누르는 것은 PiP 창에서도 된다.
 */

/** TypeScript DOM 타입에 아직 없는 부분만 적는다 */
interface DocumentPictureInPicture {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  readonly window: Window | null;
}
declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPicture;
  }
}

/** 처음 여는 PiP 창 크기(CSS px). 정사각형에 가까워야 상자가 꽉 찬다 */
const SIZE = { width: 420, height: 420 };

export const pipSupported = (): boolean => 'documentPictureInPicture' in window && window.isSecureContext;

export interface PipHooks {
  /** 캔버스가 PiP 창으로 옮겨 간 뒤 */
  enter(win: Window): void;
  /** 캔버스가 원래 창으로 돌아온 뒤 */
  leave(): void;
}

export interface Pip {
  /** 열려 있으면 그 창 */
  readonly window: Window | null;
  open(): Promise<void>;
  close(): void;
}

export function createPip(canvas: HTMLCanvasElement, hooks: PipHooks): Pip {
  let win: Window | null = null;

  async function open(): Promise<void> {
    const api = window.documentPictureInPicture;
    if (!api || win) return;
    const w = await api.requestWindow(SIZE);
    const doc = w.document;
    // 같은 스타일을 쓴다. 배포본은 <link>(CSP의 style-src 'self'를 지킨다), 개발 서버(Vite)는 <style>로 들어 있다
    for (const node of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) {
      if (node instanceof HTMLLinkElement) {
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = node.href;
        doc.head.append(link);
      } else doc.head.append(node.cloneNode(true));
    }
    doc.title = document.title;
    // 캔버스가 있던 자리를 표시해 두고 옮긴다
    const marker = document.createComment('view');
    canvas.before(marker);
    doc.body.append(canvas);
    win = w;
    w.addEventListener('pagehide', () => {
      marker.replaceWith(canvas);
      win = null;
      hooks.leave();
    });
    hooks.enter(w);
  }

  return {
    get window() {
      return win;
    },
    open,
    close() {
      win?.close();
    },
  };
}
