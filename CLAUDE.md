# Terrarium — 정육면체 유리 생태계

웹에서 돌려 보는 복셀 테라리움. 유리 상자 안에서 물·식물·생물이 정해진 규칙대로 살아가고, 사용자는 주로 구경하며 가끔 개입한다. 탭을 닫아도 다시 열면 지난 시간만큼 따라잡는다.

자세한 규칙과 수치는 `docs/SPEC.md`(식물 4종·도감·따라가기는 `docs/SPEC-v2.md`), 작업 순서는 `docs/MILESTONES.md`에 있다. 동작 기준이 애매하면 `docs/prototypes/`의 HTML을 기준으로 삼는다.

- `docs/prototypes/terrarium-2d.html`: 생태계 규칙의 원본. 8종 생물과 밸런스 수치를 검증한 2D 버전
- `docs/prototypes/terrarium-cube.html`: 렌더링·조작·Worker 구조의 원본. 64×64×30 정육면체 3D 버전
- `docs/prototypes/creature-models.html`: 생물·칸 종류별 미니 복셀 모델과 지형 도트 텍스처의 원본

## 스택

- Vite + TypeScript (strict), 프레임워크 없음 (UI가 버튼 몇 개 수준)
- Three.js (npm, 고정 버전), OrbitControls
- 시뮬레이션은 Web Worker에서만 실행. 메인 스레드는 렌더링과 입력만 담당
- 테스트: Vitest. 밸런스 테스트는 Node에서 화면 없이 실행
- 배포: Cloudflare Pages 정적 사이트 (0jin.app 서브도메인)

## 디렉터리 구조

```
src/
  sim/            # 순수 시뮬레이션. DOM·Three.js import 금지
    world.ts      # 격자, 셀 타입, 인덱스 계산, 초기 지형 생성
    rules/        # water.ts, soil.ts, plants.ts, fungus.ts ... 규칙별 파일
    critters/     # bug.ts, spider.ts, snail.ts, worm.ts
    step.ts       # 틱 순서 정의 (SPEC의 "틱 순서" 그대로)
    params.ts     # 모든 밸런스 상수. 매직 넘버는 여기에만
    rng.ts        # 시드 고정 가능한 난수
    save.ts       # 직렬화/역직렬화
  worker/
    sim.worker.ts # 루프, 메시지 처리, 스냅샷 전송
  render/
    scene.ts      # 카메라, 조명, 유리 상자
    voxels.ts     # InstancedMesh 갱신
    controls.ts   # 회전, 확대, 90° 스냅, 단면
  ui/             # 버튼, 현황, 관찰 일지
  main.ts
scripts/
  balance.ts      # 화면 없이 N일 돌려 일별 개체 수 출력, 목표 판정
  codex.ts        # 화면 없이 N일 돌려 도감 항목별 출현 시드 수
  results.ts      # 두 스크립트의 시드별 결과 JSON 저장·합치기
balance/
  baseline.json   # main 밸런스 기준선 (60일 × 시드 1~10, Actions로 만든 결과)
.github/workflows/
  sim.yml         # balance·codex를 시드별 병렬로 돌리고 합쳐 판정
docs/
```

## 규칙

- `src/sim/`은 Node에서도 그대로 돌아야 한다. 브라우저 API를 쓰지 않는다.
- 격자 상태는 TypedArray(`Uint8Array` 타입, `Float32Array` 수분·에너지)로 둔다. 셀마다 객체를 만들지 않는다.
- 밸런스 수치는 전부 `params.ts`에 이름을 붙여 둔다. 규칙 파일 안에 숫자를 직접 쓰지 않는다.
- 난수는 `rng.ts`만 쓴다. 시드를 고정하면 같은 결과가 나와야 한다 (밸런스 테스트 재현용).
- 뚜껑이 닫힌 상태에서 물 총량(물 칸 × 0.5 + 흙 수분 합 + 공기 습도)은 보존된다. 이걸 깨는 변경은 버그다. 테스트로 지킨다.
- Worker → 메인 스냅샷은 Transferable로 보낸다. 매 틱이 아니라 약 140ms마다 보낸다.
- 렌더링은 노출된 면이 있는 칸만 인스턴스로 그린다.

## 성능 기준

- 목표: 중간급 휴대폰에서 1× 속도(초당 5틱)를 지키면서 화면 50fps 이상. 가장 빠른 10×는 초당 50틱
- 못 맞추면 청크 단위 갱신(16³ 덩어리, 변화 없는 덩어리는 건너뜀)을 넣는다. 처음부터 넣지는 않는다.
- 화면 하단에 fps와 실제 초당 틱 수를 표시하는 개발용 표시를 둔다.

## 작업 방식

- 마일스톤 하나씩 진행하고, 끝날 때마다 60일 × 시드 1~10 밸런스를 확인한다. 목표마다 통과한 시드 수를 세고, `balance/baseline.json`(main 기준선)보다 통과 수가 적은 목표가 없어야 한다 (SPEC 7절).
- **긴 밸런스·도감 확인(수십 일 × 여러 시드)은 로컬이 아니라 GitHub Actions로 돌린다.** 로컬에서 몇 시간씩 돌리면 메모리 부족으로 중간에 끊긴다. 로컬에서는 며칠 × 시드 한두 개로 동작만 확인한다.
  - 실행: 커밋을 push한 뒤 `gh workflow run sim.yml -f script=balance -f days=60 -f seed_from=1 -f seed_to=10` (도감은 `-f script=codex -f days=90`). 기준선은 기본으로 `balance/baseline.json`과 견주고, `-f baseline=none`이면 견주지 않는다 (빈 값은 기본값으로 바뀐다).
  - 기간 목표는 기본으로 30~60일 구간(`-f from=30`)으로 계산하고, 20일차 정착(`-f settle=20`)도 함께 판정한다. 60일보다 짧게 돌릴 때는 `-f from=1 -f settle=0`을 준다.
  - 결과: `gh run watch`로 기다리고, 실행 요약(job summary)의 표를 보거나 `gh run download <run id> -n balance-result`로 `result.json`(시드별 결과), `report.txt`(전체 출력), `summary.md`(표)를 받는다. 기준선보다 나빠진 목표가 있으면 마지막 작업(merge)이 실패로 끝난다.
  - 기준선 갱신: 밸런스를 일부러 바꿔 main에 넣었으면 그 커밋으로 `-f baseline=none`을 줘 다시 돌리고, 받은 `result.json`을 `balance/baseline.json`으로 커밋한다.
  - 로컬에서 짧게 확인: `npm run balance -- --days 3 --seeds 2 --quiet`처럼 돌릴 수 있다. 다만 기준선(60일)과 일수가 다르면 오류로 끝나니 기준선 없이 돌린다. 시드별 결과는 `--save`로 남기고 `--merge a.json,b.json`으로 합친다.
- 밸런스를 바꿨으면 바꾸기 전후 결과를 커밋 메시지나 PR 설명에 남긴다.
- 커밋은 마일스톤 단위로 쪼갠다.
- 혼자 쓰는 저장소라 브랜치를 따로 만들지 않고 main에 바로 커밋한다.
- 임시 worktree에서 `node_modules`를 링크(junction, symlink)로 공유하지 않는다. `git worktree remove --force`가 링크를 따라가 원래 `node_modules`까지 지운 적이 있다. 필요하면 그 worktree에서 따로 `npm ci`를 하거나, worktree 없이 비교한다 (예: 커밋을 오가며 같은 폴더에서 재기).
