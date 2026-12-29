# 침묵의 갱도 · SILENT SHAFT

브라우저에서 실행되는 3D 공포 게임. Three.js + Vite, 서버 없이 정적 호스팅으로 동작합니다.

## 실행

```bash
npm ci
npm run dev     # 개발 서버
npm run build   # dist/ 로 빌드
npm run preview # 빌드 결과 미리보기
```

## 구성

- `src/main.js` 게임 흐름(부팅, 메뉴, 대기실, 싱글/협동 세션)
- `src/core/` 렌더러·포스트프로세싱·절차적 PBR 머티리얼·오디오 엔진
- `src/chars/` 스키닝 리깅(탐사대원, 괴물 "청취자")
- `src/world/` 시설 미로, 대기실, 칠판, 스토리 텍스트
- `src/game/` 플레이어 컨트롤러, 괴물 AI
- `src/net/` PeerJS 기반 멀티플레이(텍스트/음성 채팅)

## 배포

Render 정적 사이트. `render.yaml` 참고(빌드 `npm ci && npm run build`, 퍼블리시 `./dist`).
멀티플레이는 PeerJS 공개 브로커를 사용하므로 외부 시그널링 서버가 필요 없습니다.
