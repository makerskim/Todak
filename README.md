# 토닥

내 아이의 하루를 한곳에. 쌍둥이 수유·수면·기저귀·체온·체중 기록 앱.

- 사용 안내: [docs/안내](docs/안내/README.md)
- 설계: [docs/설계.md](docs/설계.md)
- 결정과 남은 일: [docs/결정.md](docs/결정.md)

앱 화면은 `app/` 폴더이고, `gh-pages` 가지에 그대로 올라가 깃허브 페이지로 열린다.

## 점검

- `npm test`: 계산·서버 시험
- `npm run test:e2e`: 실제 브라우저 화면 시험
- `npm run sim`: 무작위 기록으로 화면과 기록 계산을 흔들어 보는 모의실험
- `npm run check`: 올리기 전 전체 검사(모든 시험 + 모의실험, 약 20분). 하나라도 걸리면 올리지 않음
- 앱 파일을 고친 뒤에는 `npm run sw:version`, 올릴 때는 `npm run release`(큰 변화는 `npm run release -- big`)
