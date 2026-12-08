# 유리 생태계 (Terrarium)

웹에서 돌려 보는 복셀 테라리움입니다. 64×64×30 유리 상자 안에서 물·흙·이끼·풀·버섯과 쥐며느리·거미·달팽이·지렁이가 정해진 규칙대로 살아갑니다. 주로 구경하고, 가끔 물을 붓거나 생물을 넣습니다. 탭을 닫았다가 다시 열면 자리를 비운 만큼(1분 = 하루, 최대 7일) 빨리 감기로 따라잡습니다. 기다리기 싫으면 "건너뛰기"로 바로 끝낼 수 있습니다.

- 규칙과 수치: [`docs/SPEC.md`](docs/SPEC.md)
- 작업 순서: [`docs/MILESTONES.md`](docs/MILESTONES.md)
- 개발 규칙: [`CLAUDE.md`](CLAUDE.md)

## 로컬 실행

Node 24가 필요합니다(`.node-version`).

```sh
npm install
npm run dev          # http://localhost:5173
```

같은 Wi-Fi의 휴대폰에서 보려면 `npm run dev -- --host`로 띄우고 터미널에 나온 `Network:` 주소로 접속합니다. 화면 왼쪽 아래에 fps와 실제 초당 틱 수가 나옵니다(1× 기준 목표 15틱/초, 50fps 이상).

저장은 그 브라우저의 localStorage(가득 차면 IndexedDB)에만 남습니다. 처음부터 다시 하려면 화면의 "보기 설정 → 처음부터"를 누릅니다.

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 |
| `npm test` | Vitest (물 총량 보존, 저장 왕복, 규칙별 테스트) |
| `npm run typecheck` | 브라우저 코드와 `src/sim`(Node 전용 설정)을 따로 타입 검사 |
| `npm run build` | 타입 검사 후 `dist/`로 빌드 |
| `npm run preview` | 빌드 결과를 로컬에서 서빙 |

## 밸런스 테스트

화면 없이 Node에서 시뮬레이션을 돌려 일별 개체 수를 출력하고, 끝에 SPEC 7절 목표별로 통과·미달을 판정합니다.

```sh
npm run balance -- --days 60 --seeds 5            # 기준 (마일스톤마다 확인)
npm run balance -- --days 60 --seeds 5 --quiet    # 시드별 일별 표 생략
npm run balance -- --days 60 --seeds 5 --seed 6   # 시드 6~10
```

같은 시드는 늘 같은 결과를 냅니다(`src/sim/rng.ts`). 수치는 모두 `src/sim/params.ts`에 있고, 바꿨다면 바꾸기 전후 결과를 커밋 메시지에 남깁니다.

## 배포 (Cloudflare Pages)

`npm run build`의 결과물 `dist/`가 그대로 정적 사이트입니다. 서버 코드나 환경 변수는 없습니다. `public/_headers`가 `dist/_headers`로 복사되어 캐시와 보안 헤더(CSP 등)를 정합니다.

### Git 연동 (권장)

1. Cloudflare 대시보드 → Workers & Pages → 만들기 → Pages → Git에 연결 → 이 저장소 선택
2. 빌드 설정
   - 프레임워크 프리셋: 없음 (또는 Vite)
   - 빌드 명령: `npm run build`
   - 빌드 출력 디렉터리: `dist`
   - Node 버전은 `.node-version`에서 읽습니다
3. 배포 후 프로젝트의 사용자 지정 도메인에서 `0jin.app` 서브도메인(예: `terrarium.0jin.app`)을 추가합니다. `0jin.app`이 같은 Cloudflare 계정에 있으면 DNS 레코드가 자동으로 만들어집니다.

`main`에 푸시하면 프로덕션으로, 다른 브랜치는 미리보기 주소로 배포됩니다.

### 직접 올리기

```sh
npm run build
npx wrangler pages deploy dist --project-name terrarium
```

처음 실행하면 Cloudflare 로그인 창이 뜹니다.

### 주의

- 저장 형식(`src/sim/save.ts`의 `SAVE_VERSION`)을 바꾸면 기존 방문자의 상자는 새로 시작합니다.
- CSP는 같은 출처의 스크립트·Worker·글꼴만 허용합니다. 외부 스크립트나 분석 도구를 넣으려면 `public/_headers`를 같이 고쳐야 합니다.
