#!/usr/bin/env python3
"""
Megascans 표면 사진 → 16×16 지형 도트 텍스처 (실험).

원본 사진은 저장소에 넣지 않는다 (Fab Standard License: 에셋 원본 단독 재배포 금지).
원본 폴더를 인자로 받아, 바뀐 16×16 화소만 src/render/mega-tex.ts로 쓴다.

  python3 scripts/megascans-dot.py <원본 폴더> [--sheet out.png]

원본 폴더에 있어야 하는 파일 (Fab 상품 페이지의 평면 미리보기 이미지):
  forest_floor.jpg   Forest Floor
  desert_gravel.jpg  Desert Western Ground Gravel Coarse 01
  mossy_ground.jpg   Mossy Ground
  rock_rough.jpg     Rock Rough

단계
 1. 사진에서 정사각 조각(PATCH 화소)을 자른다. 조각 크기가 칸 한 면에 담길 실제 넓이를 정한다.
 2. 조명 얼룩을 뺀다: 크게 흐린 밝기로 나눠 비스듬한 빛의 밝고 어두운 띠를 없앤다.
 3. 이음매 없이: 반 칸 밀린 같은 조각과 가장자리 쪽으로 갈수록 섞는다 (칸끼리 붙어도 경계가 안 보이게).
 4. 16×16으로 줄인다 (넓이 평균).
 5. 색 두 가지 방식
    - photo: 사진 색을 그대로 K색으로 줄이고, textures.ts의 calm()처럼 대비·채도를 낮춘다.
    - palette: 사진의 밝기 순서만 쓰고 색은 지금 팔레트 다섯 단계로 바꾼다 (지금 색감 유지, 무늬만 사진).
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

TEX = 16
CALM_CONTRAST = 0.7
CALM_SATURATION = 0.75

# 지금 textures.ts 팔레트, 어두운 → 밝은 순 (어두운 알갱이, 가장자리 점, 바탕, 옅은 바탕, 밝은 알갱이)
SOIL = [(62, 45, 34), (71, 52, 39), (81, 59, 44), (84, 61, 46), (128, 122, 113)]
MOSS = [(62, 115, 38), (67, 122, 41), (78, 138, 46), (81, 141, 48), (112, 168, 64)]
ROCK = [(92, 92, 98), (114, 114, 121), (127, 127, 133), (140, 140, 145), (168, 168, 170)]
CENTER = {'soil': (81, 59, 44), 'moss': (78, 138, 46), 'rock': (127, 127, 133)}
# palette 방식에서 밝기 백분위 경계 (다섯 단계). 지금 텍스처처럼 바탕이 대부분이 되게
BANDS = {
    'soil': [8, 30, 68, 97],
    'moss': [8, 30, 68, 96],
    'rock': [8, 32, 66, 93],
}

# 화면 캡처에서 그림이 있는 영역 (x0, y0, x1, y1). 전체 화면 갤러리 보기 기준
AREA_FULL = (100, 24, 1426, 765)
AREA_DIRECT = (68, 4, 1460, 785)

# 재료: 원본 파일, 그림 영역, 자를 조각 (중심 x, y는 영역 안 비율, 크기는 화소)
SOURCES = {
    'forest_floor': ('forest_floor.jpg', AREA_FULL),
    'desert_gravel': ('desert_gravel.jpg', AREA_FULL),
    'mossy_ground': ('mossy_ground.jpg', AREA_DIRECT),
    'rock_rough': ('rock_rough.jpg', AREA_FULL),
}

# 출력 텍스처: 이름, 원본, 팔레트 종류, 조각 중심(비율), 조각 크기(화소), photo 색 수
TEXTURES = [
    ('soil', 'forest_floor', 'soil', (0.42, 0.55), 150, 5),
    ('soilAlt', 'desert_gravel', 'soil', (0.5, 0.5), 150, 5),
    ('moss', 'mossy_ground', 'moss', (0.55, 0.5), 150, 5),
    ('rock', 'rock_rough', 'rock', (0.45, 0.5), 230, 5),
]


def load_area(folder: str, key: str) -> np.ndarray:
    name, box = SOURCES[key]
    im = Image.open(os.path.join(folder, name)).convert('RGB').crop(box)
    return np.asarray(im, dtype=np.float32) / 255.0


def flatten_light(a: np.ndarray, radius: float) -> np.ndarray:
    """비스듬한 조명의 큰 밝기 변화를 뺀다: 흐린 밝기로 나누고 전체 평균 밝기를 곱한다"""
    lum = a @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    im = Image.fromarray((lum * 255).astype(np.uint8))
    blur = np.asarray(im.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255.0
    gain = lum.mean() / np.maximum(blur, 1e-3)
    return np.clip(a * gain[..., None], 0, 1)


def crop(a: np.ndarray, center, size: int) -> np.ndarray:
    h, w, _ = a.shape
    cx, cy = int(center[0] * w), int(center[1] * h)
    x0 = min(max(cx - size // 2, 0), w - size)
    y0 = min(max(cy - size // 2, 0), h - size)
    return a[y0:y0 + size, x0:x0 + size]


def seamless(p: np.ndarray) -> np.ndarray:
    """반 칸 밀린 조각과 섞어 위아래·좌우가 이어지게 한다. 가운데는 원래 조각, 가장자리는 밀린 조각"""
    n = p.shape[0]
    shifted = np.roll(np.roll(p, n // 2, 0), n // 2, 1)
    t = np.abs(np.linspace(-1, 1, n, dtype=np.float32))
    edge = np.maximum.outer(t, t)  # 0 가운데 ~ 1 가장자리
    w = np.clip((edge - 0.55) / 0.4, 0, 1)[..., None]
    return p * (1 - w) + shifted * w


def shrink(p: np.ndarray) -> np.ndarray:
    im = Image.fromarray((p * 255).astype(np.uint8))
    return np.asarray(im.resize((TEX, TEX), Image.BOX), dtype=np.float32)


def calm(c, center):
    k = [center[j] + (c[j] - center[j]) * CALM_CONTRAST for j in range(3)]
    l = 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2]
    return tuple(int(round(min(255, max(0, l + (v - l) * CALM_SATURATION)))) for v in k)


def kmeans(px: np.ndarray, k: int, iters: int = 30) -> tuple[np.ndarray, np.ndarray]:
    """밝기 순으로 시작점을 잡는 결정적 k-평균. 색과 화소별 번호를 돌려준다"""
    lum = px @ np.array([0.2126, 0.7152, 0.0722])
    order = np.argsort(lum)
    cent = np.array([px[order[int((i + 0.5) / k * len(px))]] for i in range(k)])
    for _ in range(iters):
        d = ((px[:, None, :] - cent[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for i in range(k):
            if (lab == i).any():
                cent[i] = px[lab == i].mean(0)
    d = ((px[:, None, :] - cent[None]) ** 2).sum(-1)
    lab = d.argmin(1)
    # 밝기 순으로 번호를 다시 매긴다
    o = np.argsort(cent @ np.array([0.2126, 0.7152, 0.0722]))
    remap = np.empty(k, int)
    remap[o] = np.arange(k)
    return cent[o], remap[lab]


# photo 방식: 사진 밝기를 지금 팔레트 바탕 밝기에 맞추고, 16×16으로 줄이며 뭉개진 대비를 이만큼(밝기 표준편차)으로 되살린다
PHOTO_STD = {'soil': 9.0, 'moss': 11.0, 'rock': 13.0}
LUM = np.array([0.2126, 0.7152, 0.0722])


def photo_mode(small: np.ndarray, kind: str, k: int):
    px = small.reshape(-1, 3).astype(np.float64)
    lum = px @ LUM
    target = float(np.dot(CENTER[kind], LUM))
    px = px * (target / lum.mean())  # 색조·채도는 사진 그대로, 밝기만 지금 바탕에 맞춘다
    lum = px @ LUM
    gain = PHOTO_STD[kind] / max(lum.std(), 1e-3)
    px = np.clip(px + (lum[:, None] - target) * (gain - 1), 0, 255)
    cent, lab = kmeans(px, k)
    colors = [tuple(int(round(v)) for v in c) for c in cent]
    return colors, lab.reshape(TEX, TEX)


def palette_mode(small: np.ndarray, kind: str):
    lum = small @ np.array([0.2126, 0.7152, 0.0722])
    cuts = np.percentile(lum, BANDS[kind])
    lab = np.searchsorted(cuts, lum, side='right')
    pal = {'soil': SOIL, 'moss': MOSS, 'rock': ROCK}[kind]
    colors = [calm(c, CENTER[kind]) for c in pal]
    return colors, lab


def build(folder: str):
    out = []
    cache = {}
    for name, src, kind, center, size, k in TEXTURES:
        if src not in cache:
            a = load_area(folder, src)
            cache[src] = flatten_light(a, radius=a.shape[1] / 12)
        patch = seamless(crop(cache[src], center, size))
        small = shrink(patch)
        for mode in ('photo', 'palette'):
            colors, lab = photo_mode(small, kind, k) if mode == 'photo' else palette_mode(small, kind)
            out.append((name, mode, kind, colors, lab, patch))
    return out


def write_ts(entries, path: str):
    lines = [
        '/**',
        ' * Megascans 표면 사진에서 만든 16×16 지형 도트 텍스처 (실험, scripts/megascans-dot.py가 만든다. 손으로 고치지 않는다).',
        ' * 원본: Fab의 Quixel Megascans 무료 에셋 (Forest Floor, Desert Western Ground Gravel Coarse 01, Mossy Ground, Rock Rough).',
        ' * 저장소에는 줄인 화소만 있다. 원본 사진은 넣지 않는다 (Fab Standard License).',
        ' * 각 항목: 팔레트(sRGB)와 화소별 팔레트 번호 256개(위 줄부터).',
        ' */',
        'export interface MegaTex {',
        '  colors: readonly (readonly [number, number, number])[];',
        '  px: string;',
        '}',
        '',
        'export const MEGA: Record<string, MegaTex> = {',
    ]
    for name, mode, _kind, colors, lab, _ in entries:
        cs = ', '.join(f'[{r}, {g}, {b}]' for r, g, b in colors)
        px = ''.join(str(int(v)) for v in lab.reshape(-1))
        lines.append(f"  '{name}-{mode}': {{ colors: [{cs}], px: '{px}' }},")
    lines.append('};')
    lines.append('')
    with open(path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))


def sheet(entries, path: str, scale: int = 12):
    """비교용 그림: 줄마다 원본 조각 | photo 1장 | photo 3×3 | palette 1장 | palette 3×3"""
    rows = {}
    for name, mode, _k, colors, lab, patch in entries:
        rows.setdefault(name, {})[mode] = (colors, lab)
        rows[name]['patch'] = patch
    cell = TEX * scale
    W = cell * 9
    img = Image.new('RGB', (W, cell * 3 * len(rows)), (30, 30, 30))
    for r, (name, d) in enumerate(rows.items()):
        y = r * cell * 3
        p = Image.fromarray((d['patch'] * 255).astype(np.uint8)).resize((cell * 2, cell * 2))
        img.paste(p, (0, y + cell // 2))
        for m, mode in enumerate(('photo', 'palette')):
            colors, lab = d[mode]
            arr = np.array(colors, dtype=np.uint8)[lab]
            t = Image.fromarray(arr).resize((cell, cell), Image.NEAREST)
            x0 = cell * 2 + cell // 4 + m * cell * 3.5
            img.paste(t, (int(x0), y + cell))
            tile = Image.fromarray(np.tile(arr, (3, 3, 1))).resize((cell * 2, cell * 2), Image.NEAREST)
            img.paste(tile, (int(x0 + cell * 1.2), y + cell // 2))
    img.save(path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('folder')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'src', 'render', 'mega-tex.ts'))
    ap.add_argument('--sheet')
    a = ap.parse_args()
    entries = build(a.folder)
    write_ts(entries, a.out)
    if a.sheet:
        sheet(entries, a.sheet)
    print(f'{len(entries)}개 텍스처 → {a.out}', file=sys.stderr)


if __name__ == '__main__':
    main()
