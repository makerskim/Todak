# 토닥 앱 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 홈 화면에 추가해 앱처럼 쓰는 육아 기록 웹앱. 기록은 만든 사람의 구글 시트에 저장되고, 카카오로 로그인하며, 시리 단축어로도 기록한다.

**Architecture:** 화면은 빌드 없는 정적 웹앱(`app/`, 일반 자바스크립트 모듈)으로 깃허브 페이지에 올린다. 구글 시트에 붙은 앱스 스크립트(`gas/`)가 유일한 서버 역할을 한다(웹 앱 배포, POST + `text/plain` JSON). 휴대폰은 기록 사본과 "보낼 목록"을 휴대폰 안에 두고 화면을 즉시 그린 뒤 보내며, 15초마다 바뀐 것만 받아온다.

**Tech Stack:** HTML/CSS/일반 JS(ES 모듈), 서비스 워커, Google Apps Script(V8), Node 20 `node:test`(단위·스크립트 시험), 미리 설치된 Playwright(화면 시험), 프리텐다드(npm `pretendard`, OFL).

**Spec:** `docs/설계.md` (확정), 화면: `design/시안.src.html` (8판, 확정). 시안의 CSS·SVG·움직임 코드를 그대로 옮겨 쓴다.

## Global Constraints

- 서버 운영 없음, 비용 0원. 저장은 만든 사람의 구글 시트 + 드라이브 폴더 "아기 기록 사진".
- 요청은 모두 `POST`, `Content-Type: text/plain;charset=utf-8`, 본문 JSON. 열쇠는 본문 `k`에 넣는다.
- 모든 시각은 한국 시간(Asia/Seoul). 하루 = 0시~24시. 휴대폰 시간대가 달라도 한국 시간으로 보인다.
- 시간이 걸리는 항목: `분유`, `모유`, `수면`. 한 번 항목: `소변`, `대변`, `특이사항`(메모 = 적은 글만, 고르는 버튼 없음). 더보기: `유축수유`, `유축`, `체온`, `약`, `키몸무게`, `메모`.
- 자동 종료: `모유` 시작 → 같은 아기 `수면` 종료, `수면` 시작 → 같은 아기 `모유` 종료. `분유`는 아무것도 끝내지 않는다.
- "아직 진행 중?" 기준: 분유·모유 60분, 수면 480분.
- 나이는 일수로만: D+일(태어난 날 = 1일, 한국 날짜 기준, 시각 무시) + "백일까지 n일" / "오늘 백일" / "돌까지 n일" / "오늘 돌". 개월 표시 없음. 11월 2일생, 12월 20일 → D+49, 백일까지 51일, 돌까지 317일.
- 아기 사진 자리 기본값은 아기 색 바탕의 빈 그림(사람 그림 없음).
- 밤잠 기본 19:00~07:00, 밤잠 = 시작 시각이 이 안.
- 초대 링크 7일 뒤 만료. 권한: `관리자` / `기록` / `보기`. `보기`는 기록·수정·삭제 버튼 없음.
- 앱 안 문구는 짧은 낱말: 시작, 종료, 수정, 삭제, 저장, 취소, 추가, 초대. "~요/~했어요/~하기" 금지. 아기는 이름으로만.
- 시간이 걸리는 기록은 어디서나 `HH:MM – HH:MM · 걸린 시간`(예: `18:30 – 20:06 · 1시간 36분`), 진행 중은 `02:32 시작` + 흐르는 시간.
- 디자인 값은 시안 그대로: 글꼴 프리텐다드(500/600/700), 색 `--b1 #3366E6`, `--b2 #E86A32`, `--b2-solid #B8521F`, 바탕 `#F4F5F7` 등(시안 `:root`, `.dark`). 누르는 곳 40px 이상, 글자 12px 이상, 좌우 스크롤 없음, 폭 320·375에서 확인.
- 알림: [수정][취소]가 있는 알림은 6초, 나머지 3초. `prefers-reduced-motion`이면 움직임 끔.
- 받아오기 15초 간격 + 화면 돌아올 때. 동시 요청은 `LockService`로 하나씩.
- 사용자 안내 문서는 줄임말 없이, 창 여는 법과 누를 버튼까지 단계별로.

## Review Focus

1. **두 휴대폰이 거의 동시에(또는 인터넷 없이) 같은 아기의 수면을 시작** → 진행 중 수면은 하나만 남아야 한다. 같은 아기·항목의 진행 중 기록이 2분 안에 이미 시작돼 있으면 새로 만들지 않고 그 기록을 돌려준다(Task 3 시험).
2. **자정을 넘는 수면(22:00–02:00)** → 오늘 시계와 통계 모두 두 날짜에 나눠 보인다(Task 7, Task 11 시험).
3. **앱을 다시 열어 보낼 목록이 다시 보내짐** → 같은 `opId`는 한 번만 반영, 시트에 줄이 늘지 않는다(Task 3, Task 6 시험).
4. **시리 말에 띄어쓰기·끝 공백이 다르거나 없는 이름** → "하준대변", " 하준 대변 "은 저장, "민준 대변"은 "이름이나 항목 확인 필요"(Task 5 시험).
5. **시간 바퀴로 종료를 시작보다 앞으로 돌림, 또는 23:50 → 00:10처럼 자정을 넘김** → 종료가 시작보다 앞이면 [저장]이 꺼지고, 자정을 넘기면 다음 날로 본다(Task 7, Task 12 시험).

---

## File Structure

```
baby-log/
  package.json                 # "type":"module", scripts: test, test:gas, test:e2e, build:gas, icons, fonts
  app/                         # 깃허브 페이지에 올리는 폴더
    index.html                 # 껍데기 + 탭 + <script type=module src=js/main.js>
    manifest.webmanifest  sw.js
    icons/                     # icon-192.png, icon-512.png, apple-touch-icon.png (Task 9에서 생성)
    fonts/pretendard/          # 동적 서브셋(npm pretendard에서 복사)
    css/tokens.css app.css motion.css   # 시안의 CSS를 나눠 옮김
    js/
      main.js                  # 시작, 탭 전환, 화면 붙이기
      time.js                  # 한국 시간 계산, 글자 만들기, D+일
      api.js store.js outbox.js sync.js   # 주고받기, 사본, 보낼 목록, 받아오기
      rules.js stats.js        # 시작/종료 임시 판단, 통계 계산 (순수 함수)
      auth.js                  # 카카오 로그인, 기기 열쇠, 연결 코드
      ui/ dom.js icons.js sheet.js toast.js wheel.js ruler.js seg.js swipe.js
      screens/ login.js setup.js home.js today.js dial.js stats.js rings.js chart.js
               settings.js baby-edit.js record-edit.js siri.js
  gas/
    src/ main.gs table.gs records.gs auth.gs babies.gs siri.gs   # 앱스 스크립트 원본
    dist/코드.gs               # 사용자가 붙여넣는 한 파일 (tools/build-gas.mjs가 만듦)
  tools/ build-gas.mjs make-icons.mjs copy-fonts.mjs
  tests/
    unit/*.test.mjs            # 화면 쪽 순수 함수
    gas/fake-google.mjs        # SpreadsheetApp·LockService·UrlFetchApp·PropertiesService·Utilities·DriveApp 가짜
    gas/load.mjs               # gas/src/*.gs를 vm에 올려 함수 꺼내기
    gas/*.test.mjs
    e2e/server.mjs             # app/ 정적 제공 + /exec 에서 가짜 구글 위 doPost 실행 + 가짜 카카오
    e2e/*.test.mjs             # Playwright로 사용자처럼 누르기
  docs/안내/ 1-시트.md 2-카카오.md 3-올리기.md 4-홈화면.md 5-시리.md
```

## API (앱스 스크립트 `doPost`)

본문 `{a, k?, ...}` → 응답 `{ok:true, ...}` 또는 `{ok:false, err:"코드"}`. 시각은 모두 1970년부터의 밀리초 숫자.

기록 모양 `Rec`: `{id, babyId, item, start, end|null, ml|null, poo|null, value|null, memo, by, created, updated, deleted:boolean}`
아기 `Baby`: `{id, name, sex:"남아"|"여아", birth, color, photoId|null, order, hidden}`
가족 `Member`: `{id, name, role:"관리자"|"기록"|"보기", joined, removed}`

| a | 입력 | 결과 | 권한 |
|---|---|---|---|
| `config` | – | `{kakaoKey, hasAdmin, recordName}` | 없음 |
| `setup` | `code, redirect, recordName` | `{k, me}` (가족 탭이 비었을 때만) | 없음 |
| `login` | `code, redirect, invite?` | `{k, me}` / `err:"not_member"` `"invite_expired"` | 없음 |
| `pull` | `since` | `{now, records, babies, family, settings, me}` | 모두 |
| `ops` | `ops:[Op]` | `{now, results:[{opId, ok, rec?, ended?:Rec[], err?}]}` | 기록 이상 |
| `baby.save` | `baby, photo?`(base64 jpeg) | `{baby}` | 기록 이상 |
| `photo` | `photoId` | `{data}` (base64) | 모두 |
| `settings.save` | `settings` | `{settings}` | 관리자 |
| `family.update` | `id, role?, removed?` | `{member}` | 관리자 |
| `invite.create` | `role` | `{code, expires}` | 관리자 |
| `siri.key` | – | `{siriKey}` (새로 만듦) | 기록 이상 |
| (시리) | `siri, say` | 글자 한 줄(`text/plain`) | 시리 열쇠 |

`Op`: `{opId, t, ...}` — `t:"toggle"` `{babyId, item, at, newId}` / `"add"` `{rec}` / `"update"` `{id, patch}` / `"delete"` `{id}` / `"restore"` `{id}`.

---

### Task 1: 뼈대 + 한국 시간 계산

**Files:**
- Create: `package.json`, `.gitignore`, `app/js/time.js`
- Test: `tests/unit/time.test.mjs`

**Interfaces:**
- Produces (`app/js/time.js`): `kstParts(ms) -> {y,m,d,hh,mm,dow}`, `dayStart(ms) -> ms`(한국 0시), `hm(ms) -> "HH:MM"`, `durText(min) -> string`, `rangeText(start, end) -> "HH:MM – HH:MM · 걸린 시간"`, `clock(ms) -> "m:ss"|"h:mm:ss"`, `dPlus(birthMs, nowMs) -> number`, `milestone(birthMs, nowMs) -> "백일까지 51일"|"오늘 백일"|"돌까지 n일"|"오늘 돌"|"n일째"`, `dateTitle(ms) -> "12월 20일 일요일"`, `splitByDay(start, end) -> [{day, start, end}]`.

- [ ] **Step 1: 시험 작성**

```js
import {test} from 'node:test'; import assert from 'node:assert/strict';
import * as T from '../../app/js/time.js';
const K=(s)=>Date.parse(s+'+09:00');
test('hm은 한국 시간', ()=>assert.equal(T.hm(Date.parse('2026-12-19T17:32:00Z')), '02:32'));
test('durText', ()=>{assert.equal(T.durText(40),'40분');assert.equal(T.durText(96),'1시간 36분');assert.equal(T.durText(60),'1시간');assert.equal(T.durText(0.2),'1분');});
test('rangeText', ()=>assert.equal(T.rangeText(K('2026-12-20T18:30'),K('2026-12-20T20:06')),'18:30 – 20:06 · 1시간 36분'));
test('D+일은 태어난 날이 1일', ()=>{assert.equal(T.dPlus(K('2026-11-02T10:14'),K('2026-12-19T09:00')),48);assert.equal(T.dPlus(K('2026-11-02T10:14'),K('2026-11-02T23:00')),1);});
test('백일과 돌은 일수로', ()=>{const b=K('2026-11-02T10:14');assert.equal(T.dPlus(b,K('2026-12-20T00:30')),49);assert.equal(T.milestone(b,K('2026-12-20T09:00')),'백일까지 51일');assert.equal(T.milestone(b,K('2027-02-09T09:00')),'오늘 백일');assert.equal(T.milestone(b,K('2027-02-10T09:00')),'돌까지 265일');assert.equal(T.milestone(b,K('2027-11-02T09:00')),'오늘 돌');});
test('2월 29일생 돌은 2월 28일', ()=>assert.equal(T.milestone(K('2028-02-29T08:00'),K('2029-02-28T09:00')),'오늘 돌'));
test('한국 자정 직전 출생도 날짜로 셈', ()=>assert.equal(T.dPlus(K('2026-11-02T23:59'),K('2026-11-03T00:01')),2));
test('자정 넘는 수면 나누기', ()=>{const p=T.splitByDay(K('2026-12-19T22:00'),K('2026-12-20T02:00'));assert.equal(p.length,2);assert.equal(p[0].end-p[0].start,2*3600e3);assert.equal(p[1].day,K('2026-12-20T00:00'));});
test('dateTitle', ()=>assert.equal(T.dateTitle(K('2026-12-20T03:12')),'12월 20일 일요일'));
```

- [ ] **Step 2: `node --test tests/unit/` 실행 → 모듈이 없어 FAIL**
- [ ] **Step 3: `app/js/time.js` 구현.** 한국은 서머타임이 없으므로 `ms + 9*3600e3`를 UTC로 읽어 계산(휴대폰 시간대와 무관). `package.json`: `{"type":"module","scripts":{"test":"node --test tests/unit tests/gas","test:e2e":"node --test --test-concurrency=1 tests/e2e","build:gas":"node tools/build-gas.mjs"}}`.
- [ ] **Step 4: `npm test` → PASS**
- [ ] **Step 5: `git init` 후 커밋** `git add -A && git commit -m "뼈대와 한국 시간 계산"`

### Task 2: 가짜 구글 + 시트 표 다루기

**Files:**
- Create: `tests/gas/fake-google.mjs`, `tests/gas/load.mjs`, `gas/src/table.gs`
- Test: `tests/gas/table.test.mjs`

**Interfaces:**
- Produces (`fake-google.mjs`): `makeGoogle({now?:()=>ms, kakao?:{[code]:{id,nickname}}}) -> {globals, ss, setNow(ms), fetchLog}` — `globals`에는 `SpreadsheetApp, LockService, UrlFetchApp, PropertiesService, Utilities, DriveApp, ContentService, Session`. `UrlFetchApp`는 `kauth.kakao.com/oauth/token`(code→access_token)과 `kapi.kakao.com/v2/user/me`(→`{id, properties:{nickname}}`)만 흉내.
- Produces (`load.mjs`): `loadGas(globals) -> object`(gas/src의 모든 최상위 함수).
- Produces (`table.gs`): `TABS` 상수(아래 칸 이름 그대로), `ensureTabs()`, `readAll(tab) -> object[]`, `findRow(tab, key, val) -> {row, obj}|null`, `upsert(tab, obj, key='id')`, `nowMs()`.
  - 기록: `id, 아기id, 항목, 시작, 종료, 양ml, 대변상태, 값, 메모, 기록한사람, 만든시각, 바뀐시각, 삭제됨`
  - 아기: `id, 이름, 성별, 태어난날, 색, 사진파일id, 순서, 숨김`
  - 가족: `id, 로그인종류, 이름, 권한, 시리열쇠, 참여시각, 내보냄`
  - 기기: `열쇠, 가족id, 만든시각`
  - 초대: `코드, 권한, 만료, 사용한사람`
  - 설정: `이름, 값` (기록이름, 밤잠시작 `19:00`, 밤잠끝 `07:00`, 시간대 `Asia/Seoul`, 버전)
  - 시각 칸은 시트에 날짜로 저장(사람이 읽기 좋게), 주고받을 때 밀리초로 바꿈.

- [ ] **Step 1: 시험** — `ensureTabs()` 두 번 불러도 탭이 6개, 첫 줄 = 위 칸 이름; `upsert` 같은 id 두 번 → 줄 1개, 값은 나중 것; 날짜 칸 왕복 시 밀리초 동일; 스프레드시트 시간대 `Asia/Seoul`로 설정됨.
- [ ] **Step 2: `npm test` → FAIL**
- [ ] **Step 3: 가짜 구글과 `table.gs` 구현.** `.gs`는 모듈 문법 없이 최상위 `function`만 쓴다(앱스 스크립트와 Node vm 양쪽에서 돌도록).
- [ ] **Step 4: PASS 확인 후 커밋** `"시트 표 다루기와 가짜 구글"`

### Task 3: 기록 처리 (추가·수정·삭제·시작/종료·받아오기)

**Files:**
- Create: `gas/src/records.gs`, `gas/src/main.gs`(이 작업에서는 `pull`·`ops` 경로만)
- Test: `tests/gas/records.test.mjs`

**Interfaces:**
- Consumes: Task 2 `upsert, readAll, findRow, nowMs`.
- Produces: `applyOps(member, ops) -> {now, results}`, `pull(member, since) -> {now, records, babies, family, settings, me}`, `doPost(e)`(JSON 파싱 → 기기 열쇠 확인은 Task 4에서 끼움; 지금은 `k:"test"`를 관리자로 취급하는 시험용 훅 `__testMember`), `TIMED = ['분유','모유','수면']`, `AUTO_END = {'모유':'수면','수면':'모유'}`.

- [ ] **Step 1: 시험** (각각 `test(...)`)
  - `toggle` 진행 중 없음 → 새 기록 `id=newId`, `start=at`, `end=null`.
  - 같은 아기·항목 진행 중 있음 → 그 기록 `end=at`, 새 줄 없음.
  - `모유` 시작 시 같은 아기 진행 중 `수면`은 `end=at`, 결과 `ended`에 들어감. `분유` 시작은 `수면`을 끝내지 않음. 다른 아기 수면은 그대로.
  - **(Review 1)** 다른 기기가 2분 안에 같은 아기 `수면`을 시작한 상태에서 또 `toggle`(인터넷 끊겨 늦게 도착, `at`이 그 시작보다 30초 뒤) → 종료하지 않고 기존 진행 중 기록을 돌려줌, 줄 1개. 2분 넘게 뒤면 정상 종료.
  - **(Review 3)** 같은 `opId` 두 번 → 두 번째는 첫 결과 그대로, 줄 수 변화 없음(처리한 opId는 스크립트 캐시 6시간 + 기록 id로 이중 확인).
  - `update`는 `patch`의 `start,end,ml,poo,value,memo,babyId`만 반영, `end<start`면 `err:"bad_time"`.
  - `delete`는 `삭제됨=TRUE`, `restore`는 되돌림. 둘 다 `바뀐시각` 갱신.
  - `pull(since)`는 `바뀐시각 > since`인 기록만, 삭제된 것도 포함(화면에서 지우도록).
  - 모든 `ops`는 `LockService.getScriptLock().waitLock(20000)` 안에서 처리(가짜 잠금이 호출 횟수를 셈).
- [ ] **Step 2: FAIL 확인**
- [ ] **Step 3: 구현.** `toggle` 판단 순서: (1) 같은 아기·항목 진행 중 기록 찾기 → (2) 있으면 `at - rec.start < 120000`이고 `rec.by !== member.name`이면 그대로 반환, 아니면 종료 → (3) 없으면 `AUTO_END` 상대 항목 진행 중이면 종료하고 새로 시작.
- [ ] **Step 4: PASS 후 커밋** `"기록 처리"`

### Task 4: 로그인 · 기기 열쇠 · 초대 · 권한

**Files:**
- Create: `gas/src/auth.gs`; Modify: `gas/src/main.gs`
- Test: `tests/gas/auth.test.mjs`

**Interfaces:**
- Produces: `KAKAO_REST_KEY`(파일 맨 위 상수, 사용자가 붙여넣음, 비어 있으면 `config`가 `kakaoKey:""`), `kakaoUser(code, redirect) -> {id, nickname}`, `memberByKey(k) -> Member|null`, `requireRole(member, min)`(`보기`<`기록`<`관리자`), `newKey() -> string`(32자 무작위, `Utilities.getUuid` 두 개), 동작 `config, setup, login, family.update, invite.create, siri.key`.

- [ ] **Step 1: 시험**
  - `setup`은 가족 탭이 비었을 때만 성공, 만든 사람은 `관리자`, 응답 `k`로 `pull` 가능. 두 번째 `setup` → `err:"already_setup"`.
  - 가족이 아닌 카카오 계정 `login` → `err:"not_member"`. 유효한 초대 코드와 함께면 그 권한으로 가족 추가, 초대 줄 `사용한사람` 기록. 7일 지난 코드 → `err:"invite_expired"`. 같은 코드 두 번째 사람도 사용 가능(가족 여러 명 초대용; 만료로만 막음).
  - 이미 가족인 사람이 다시 `login` → 새 기기 열쇠 발급, 가족 줄은 그대로.
  - `보기` 권한 열쇠로 `ops` → `err:"forbidden"`. 관리자가 아니면 `family.update`·`invite.create`·`settings.save` → `forbidden`.
  - `family.update {removed:true}` 후 그 사람의 모든 기기 열쇠와 시리 열쇠 → `err:"bad_key"`.
  - 카카오 확인은 반드시 `UrlFetchApp`로 카카오에 물어봄(가짜 로그로 두 주소 호출 확인). 화면이 보낸 이름은 믿지 않음.
- [ ] **Step 2: FAIL 확인**
- [ ] **Step 3: 구현.** 토큰 교환 `POST https://kauth.kakao.com/oauth/token` (`grant_type=authorization_code, client_id=KAKAO_REST_KEY, redirect_uri, code`), 사용자 `GET https://kapi.kakao.com/v2/user/me`. 가족 `id = "kakao:"+카카오id`. Task 3의 시험용 훅 제거.
- [ ] **Step 4: PASS 후 커밋** `"카카오 로그인과 권한"`

### Task 5: 아기 · 사진 · 설정 · 시리

**Files:**
- Create: `gas/src/babies.gs`, `gas/src/siri.gs`; Modify: `gas/src/main.gs`
- Test: `tests/gas/babies.test.mjs`, `tests/gas/siri.test.mjs`

**Interfaces:**
- Produces: `saveBaby(member, baby, photoB64?) -> Baby`(사진은 드라이브 "아기 기록 사진" 폴더에 `아기id.jpg`로 덮어씀), `photo(photoId) -> base64`, `saveSettings`, `parseSay(say, babies) -> {baby, item}|null`, `siriReply(member, say, now) -> string`.

- [ ] **Step 1: 시험**
  - 아기 저장 후 `pull`의 `babies`에 나옴, `sex`는 `남아`/`여아`만(그 밖은 `err:"bad_sex"`).
  - 사진 저장 → 폴더 1개, 같은 아기 두 번 저장해도 파일 1개.
  - **(Review 4)** `parseSay("하준대변")`, `parseSay(" 하준 대변 ")` → `{하준, 대변}`; `"민준 대변"`, `"하준 목욕"` → `null` → 대답 `"이름이나 항목 확인 필요"`.
  - 대답 문구(정확히): 소변/대변 `"하준 대변 저장"`; 수면 시작 `"하준 수면 시작"`; 종료 `"하준 수면 종료, 1시간 20분"`; 모유 `"서아 모유 시작"`/`"서아 모유 종료, 15분"`; 분유는 지금 시각에 지난번 양으로 시작=종료인 기록 1개 → `"하준 분유 120ml 저장"`, 지난 분유가 없으면 `"앱에서 양 입력 필요"`(기록 안 함).
  - 시리 기록의 `기록한사람` = `"엄마(시리)"`. 수면·모유는 Task 3의 `toggle`을 그대로 거침(자동 종료 포함).
  - 내보낸 사람의 시리 열쇠 → `"열쇠 확인 필요"`.
- [ ] **Step 2: FAIL 확인**
- [ ] **Step 3: 구현.** 시리 요청은 `ContentService.createTextOutput(글자)`로 글자만 돌려줌. 이름 비교는 공백 제거 후 `아기.이름` 앞부분 일치.
- [ ] **Step 4: PASS 후 커밋** `"아기, 사진, 시리"`

### Task 6: 스크립트 한 파일로 묶기 + 시험용 서버

**Files:**
- Create: `tools/build-gas.mjs`, `gas/dist/코드.gs`(생성물, 저장소에 포함), `tests/e2e/server.mjs`
- Test: `tests/gas/build.test.mjs`

**Interfaces:**
- Produces: `npm run build:gas` → `gas/dist/코드.gs`(맨 위에 사용 안내 주석과 `const KAKAO_REST_KEY = '';` 한 줄, 그 아래 `gas/src/*.gs`를 정해진 순서로 이어붙임). `startServer({port}) -> {url, google, close()}`: `/` → `app/` 정적 파일, `POST /exec` → 가짜 구글 위 `doPost`, `GET /kakao/authorize?redirect_uri&state` → 곧바로 `redirect_uri?code=test-<n>&state=..`로 돌려보냄(시험용 카카오).

- [ ] **Step 1: 시험** — 묶은 `코드.gs`를 vm에 올려 `doPost`로 `config`→`setup`→`ops`(같은 opId 두 번)→`pull` 왕복, 기록 1줄(**Review 3**). 파일에 `import`/`export` 문구 없음. `KAKAO_REST_KEY` 선언 정확히 1개.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS**
- [ ] **Step 5: 커밋** `"스크립트 묶기와 시험 서버"`

### Task 7: 화면 쪽 규칙 · 통계 계산 (순수 함수)

**Files:**
- Create: `app/js/rules.js`, `app/js/stats.js`
- Test: `tests/unit/rules.test.mjs`, `tests/unit/stats.test.mjs`

**Interfaces:**
- Consumes: Task 1 `splitByDay, dayStart`.
- Produces (`rules.js`): `localToggle(records, {babyId,item,at,newId,by}) -> {created?:Rec, ended:Rec[]}`(인터넷 없을 때 임시 판단, 서버와 같은 규칙), `overdue(rec, now) -> boolean`(분유·모유 60분, 수면 480분), `validRange(start, end) -> boolean`(종료 ≥ 시작, 걸린 시간 ≤ 16시간), `wheelToMs(baseMs, hh, mm, {after?:ms}) -> ms`(after보다 앞이면 다음 날로).
- Produces (`stats.js`): `periodRange(kind, now) -> {from, to, prevFrom, prevTo}`(`kind`: `day|1m|3m|6m|1y`; 1m=최근 30일, 3m=91, 6m=182, 1y=365, day=오늘 vs 최근 7일), `feedStats(records, babyId, from, to) -> {dailyMl, perFeedMl, perDay, gapMin, breastMinPerDay}`, `sleepStats(...) -> {dailyMin, longestNightMin, napCount, napMin}`, `diaperStats(...) -> {pee, poo}`(하루 평균), `daily(records, babyId, from, to, metric) -> [{day, value}]`, `movingAvg(series, 7)`, `change(cur, prev) -> {pct, up}`, `bucketWeekly(series)`(6m·1y), `daySummary(records, babyId, day) -> {feedMl, sleepMin, diapers}`, `dialArcs(records, babyId, day) -> {sleep:[[h0,h1]], feeds:[h]}`.

- [ ] **Step 1: 시험**
  - `localToggle`은 Task 3과 같은 결과(시작/종료/자동 종료/분유는 안 끝냄)를 같은 입력 표로 검사(표 4줄 공유).
  - **(Review 5)** `validRange(K('…20:06'),K('…18:30')) === false`; `wheelToMs(K('2026-12-19T23:50'), 0, 10, {after:K('2026-12-19T23:50')}) === K('2026-12-20T00:10')`.
  - **(Review 2)** 22:00–02:00 수면 하나 → `daySummary(19일).sleepMin===120`, `daySummary(20일).sleepMin===120`; `dialArcs(20일).sleep` = `[[0,2]]`.
  - `feedStats`: 30일 동안 하루 분유 6번×120ml → `dailyMl===720`, `perFeedMl===120`, `perDay===6`, `gapMin===240`. 분유+유축수유만 합산(모유는 시간만).
  - `change(780,690)` → `{pct:13, up:true}`(반올림 정수).
  - 밤잠: 19:00~07:00 시작만 밤잠, 가장 긴 밤잠 이어 잔 시간.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS**
- [ ] **Step 5: 커밋** `"규칙과 통계 계산"`

### Task 8: 주고받기 · 사본 · 보낼 목록 · 받아오기

**Files:**
- Create: `app/js/api.js`, `app/js/store.js`, `app/js/outbox.js`, `app/js/sync.js`
- Test: `tests/unit/sync.test.mjs`(가짜 `fetch`와 가짜 `localStorage`)

**Interfaces:**
- Consumes: Task 7 `localToggle`.
- Produces:
  - `api.js`: `setEndpoint(url)`, `call(a, body) -> Promise<object>`(`fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({a,k,...body}),redirect:'follow'})`, 15초 시간 제한, `ok:false`는 `ApiError(err)`로 던짐).
  - `store.js`: `state = {records:Map, babies:[], family:[], settings:{}, me, since}`, `load()`, `save()`(localStorage `bl.state`), `merge(pullResult)`, `upsertLocal(rec)`, `subscribe(fn) -> unsubscribe`.
  - `outbox.js`: `enqueue(op)`(opId = `crypto.randomUUID()`), `flush() -> Promise`(한 번에 최대 20개 `ops`, 실패 시 2·4·8…최대 60초 뒤 다시, `online` 이벤트와 화면 복귀 때 즉시), 결과의 `rec`/`ended`로 사본 맞춤. localStorage `bl.outbox`.
  - `sync.js`: `start()`(15초마다 + `visibilitychange`에서 `pull(since)`), `toggle(babyId, item) -> {created?, ended}`(사본에 즉시 반영 후 보낼 목록에 넣음), `addRecord(rec)`, `updateRecord(id, patch)`, `deleteRecord(id)`, `restoreRecord(id)`.
- [ ] **Step 1: 시험** — 인터넷 끊김(가짜 fetch가 실패) 중 `toggle` 3번 → 사본 즉시 바뀜, 보낼 목록 3개; 다시 연결 → 순서대로 보내지고 목록 비움; 서버가 다른 결과(Review 1처럼 기존 기록 반환)를 주면 사본의 임시 기록이 서버 기록으로 바뀜; 앱 재시작(store/outbox 새로 load) 후 남은 목록 다시 보냄(**Review 3** 화면 쪽); 받아온 삭제 기록은 사본에서 지워짐; 요청 머리말이 `text/plain`.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS**
- [ ] **Step 5: 커밋** `"주고받기와 보낼 목록"`

### Task 9: 앱 껍데기 · 글꼴 · 아이콘 · 공통 화면 부품

**Files:**
- Create: `app/index.html`, `app/manifest.webmanifest`, `app/sw.js`, `app/css/tokens.css`, `app/css/app.css`, `app/css/motion.css`, `app/js/main.js`, `app/js/ui/*.js`, `tools/copy-fonts.mjs`, `tools/make-icons.mjs`, `app/icons/*`, `app/fonts/pretendard/*`
- Test: `tests/e2e/shell.test.mjs`

**Interfaces:**
- Consumes: 시안 `design/시안.src.html`의 CSS(토큰, `.phone` 안쪽 규칙 → 실제 화면 기준으로), SVG 아이콘 `P`, 앱 아이콘 `X.app`, 움직임 `@keyframes`.
- Produces:
  - `ui/dom.js`: `h(tag, attrs, ...children) -> Element`, `$(sel, root)`.
  - `ui/icons.js`: `icon(name) -> svg 문자열`, `appIcon() -> svg 문자열`.
  - `ui/sheet.js`: `openSheet(contentEl, {onClose}) -> {el, close()}`(아래에서 올라옴, 배경 누르면 닫힘, 아래로 끌면 닫힘).
  - `ui/toast.js`: `toast(text, {sub?, actions?:[{label, fn}], ms?})`(actions 있으면 6000ms, 없으면 3000ms, 남은 시간 줄).
  - `ui/wheel.js`: `timeWheel(el, {hh, mm, onChange})`(시 0–23, 분 0–59, 1분 단위, 원통 기울기, 한 칸마다 `navigator.vibrate?.(3)`).
  - `ui/ruler.js`: `mlRuler(el, {value, max:300, step:10, onChange})`(세로 눈금, 한 칸마다 진동).
  - `ui/seg.js`: `seg(el, labels, index, onChange)`(미끄러지는 선택 표시). `ui/swipe.js`: `swipeRow(el, {actions})`.
  - `main.js`: 탭 4개(홈/오늘/통계/설정) 전환, 로그인 안 됐으면 로그인 화면.
  - `manifest`: `name "토닥"`, `short_name "토닥"`, `display "standalone"`, `start_url` 지정 안 함(설계 5.3: 주소 뒤 연결 정보 유지), `theme_color "#F4F5F7"`.
  - `sw.js`: 앱 파일과 글꼴만 미리 저장(앱스 스크립트 요청은 저장 안 함), 버전 바뀌면 새로 받음.
- [ ] **Step 1: 시험(Playwright, 폭 375·320, 밝은/어두운)** — 첫 화면이 뜨고 `document.documentElement.scrollWidth <= innerWidth`; `document.fonts.check('600 16px Pretendard')`; `manifest` 읽힘; 서비스 워커 등록; `prefers-reduced-motion: reduce`에서 `.sheet` 애니메이션 시간이 0.
- [ ] **Step 2: FAIL → Step 3: 구현.** 아이콘 PNG는 `make-icons.mjs`가 Playwright로 `appIcon()` SVG를 흰 둥근 사각 위에 그려 192/512/180px 저장. 글꼴은 `npm i -D pretendard` 후 `dist/web/variable/woff2-dynamic-subset`을 복사.
- [ ] **Step 4: PASS → Step 5: 커밋** `"앱 껍데기와 공통 부품"`

### Task 10: 로그인 · 처음 시작 · 초대 참여

**Files:**
- Create: `app/js/auth.js`, `app/js/screens/login.js`, `app/js/screens/setup.js`, `app/img/login.jpg`(시안 사진 줄여 넣기, Unsplash)
- Test: `tests/e2e/login.test.mjs`

**Interfaces:**
- Consumes: Task 8 `api.call, store`, Task 4 API.
- Produces (`auth.js`): `readHash() -> {s?:scriptUrl, i?:inviteCode}`(주소 `#s=…&i=…`), `startKakao({invite?})`(`https://kauth.kakao.com/oauth/authorize?client_id=…&redirect_uri=<현재 페이지 주소, #뺀 것>&response_type=code&state=<무작위+초대코드>`; 시험 서버에서는 `config`가 돌려준 authorize 주소 사용), `finishKakao() -> Promise<me|null>`(`?code=` 보고 `setup` 또는 `login`, 끝나면 주소에서 `code` 지움), `connectCode()`/`useConnectCode(code)`(아이폰 홈 화면 앱에서 돌아오지 못할 때: 사파리에서 6자리 코드 표시 → 홈 화면 앱에 입력; 서버는 5분 유효 `connect` 동작 추가, Task 4 파일에 함께).
- 화면 문구(정확히): 제목 `토닥`, 한 줄 `내 아이의 하루를 한곳에`, 버튼 `카카오로 시작`, 아래 `기록은 내 구글 드라이브에`. 처음 시작 화면: `새 기록` → 입력 `시트 주소`(붙여넣기) → 다음 `기록 이름`. 초대 참여 확인: `하준 · 서아 기록에 참여` [참여].
- [ ] **Step 1: 시험** — 시험 서버로: 처음 사람 → 시트 주소 붙여넣기 → 카카오(시험) → 기록 이름 → 아기 추가 화면으로 이동, 관리자. 초대 링크(`#s=..&i=..`)로 연 다른 브라우저 → 로그인 → 참여 확인 → 홈에 같은 아기. 가족 아닌 사람(초대 없음) → `초대 링크 필요` 안내. 로그인 화면 사진이 서서히 나타남(시작 opacity 0 → 1초 뒤 1).
- [ ] **Step 2–4: FAIL → 구현 → PASS. Step 5: 커밋** `"로그인과 초대"`

### Task 11: 홈

**Files:**
- Create: `app/js/screens/home.js`
- Test: `tests/e2e/home.test.mjs`

**Interfaces:**
- Consumes: Task 8 `sync.toggle/addRecord/updateRecord/restoreRecord`, Task 7 `overdue`, Task 12 `openRecordEdit`(더보기 버튼은 Task 12 뒤에 연결), Task 9 `toast, openSheet, mlRuler, timeWheel`, Task 1 글자 함수.
- 배치는 시안 ③ 그대로: 날짜 한 줄, 아기 카드(사진 또는 빈 그림, 이름, `D+49`, `백일까지 51일`, 백일·돌 당일 작은 축하 표시), 진행 중이 둘이면(수면 중 분유) 줄 두 개, 진행 중 칸(`수면` + `02:32 시작` + 흐르는 시간 + [수정][종료]) 또는 `최근 기록`, 버튼 5개.
- [ ] **Step 1: 시험 (사용자처럼 누르기, 시험 서버, 폭 375)**
  - 수면 누름 → 0.1초 안에 버튼 아기 색, 진행 중 칸, 알림 `하준 수면 시작`; 다시 누름 → 알림 `하준 수면 저장` + `HH:MM – HH:MM · n분` + [수정][취소]; [취소] → 기록 사라짐(서버 `delete`).
  - 분유 누름 → 바로 시작; [종료] → 양 창, 처음 값 = 지난 분유 양(없으면 120), 눈금 3칸 내리면 숫자 90, [저장] → 알림 `하준 분유 90ml 저장`; 그 뒤 알림 버튼 `서아도 90ml` → 서아에 같은 시각·양 기록.
  - 서아 모유 중 수면 누름 → 모유 종료 + 수면 시작, 알림 `서아 모유 종료` [취소].
  - 소변 → 즉시 `하준 소변 저장`; 대변 → 저장 후 작은 창(색·묽기, [건너뛰기]).
  - [더보기] → 창: 유축수유(ml 눈금), 유축(엄마, ml), 체온, 약, 키몸무게, 메모, `지난 기록 추가`(Task 12 `openRecordEdit(null)`). 유축수유는 수유량 통계에 합산.
  - 진행 중이 없을 때 아기 카드에 `마지막 수유 2시간 10분 전`(1분마다 갱신).
  - 버튼 아래 `특이사항` 줄(최근 것 `어제 21:40 · 열 37.8도…`) → 글 쓰는 창(버튼 없음), 글이 비면 [저장] 꺼짐 → 알림 `하준 특이사항 저장` [취소]. [모아보기] → 그 아기 것만 날짜별 최근 순, [공유] 글자 `하준 특이사항\n12월 19일 21:40 열 37.8도…`(`navigator.share`, 없으면 복사). 다른 아기 것 안 섞임.
  - [수정] → 시간 바퀴, 10분 앞으로 → 진행 중 칸 `02:22 시작`.
  - 시작을 지금보다 늦게 돌림 → 빨간 `지금보다 늦음`, [저장] 눌리지 않음.
  - 분유 양 창을 배경 눌러 닫음 → 분유는 다시 진행 중, 기록 없음.
  - 하준 수면 중 분유 시작 → 진행 중 줄 2개(수면, 분유), 각 줄 [종료]가 그 기록만 끝냄.
  - 알림 [취소] → 누르기 전 상태로 돌아감(진행 중·최근 기록 모두).
  - 수면이 8시간 넘음(시험 서버 시계 조작) → 진행 중 칸에 `아직 진행 중?` → [지금 종료][종료 시간 선택][계속].
  - `보기` 권한 → 버튼 5개 대신 진행 상태만, 누를 곳 없음.
  - 인터넷 끊고 수면 누름 → 화면 즉시 바뀜, 다시 연결 후 서버에 1줄.
  - 다른 브라우저(엄마)에서 시작한 수면 → 15초 안에 내 화면에 보이고 내가 [종료] 가능.
- [ ] **Step 2–4: FAIL → 구현 → PASS. Step 5: 커밋** `"홈"`

### Task 12: 오늘 (시계 그래프 · 목록 · 수정 · 삭제 · 지난 기록 추가)

**Files:**
- Create: `app/js/screens/today.js`, `app/js/screens/dial.js`, `app/js/screens/record-edit.js`
- Test: `tests/e2e/today.test.mjs`

**Interfaces:**
- Consumes: Task 7 `dialArcs, daySummary, validRange, wheelToMs`, Task 9 `seg, swipeRow, openSheet, timeWheel`.
- Produces: `openRecordEdit(rec|null, {babyId?})`(null이면 "지난 기록 추가": 아기, 항목, 시작, 종료, 양, 메모).
- 배치는 시안 ⑥⑦⑧: 날짜 넘기기, [그래프|목록], 시계(바깥 = 순서 1번 아기, 안쪽 = 2번, 3명 이상이면 고리를 안쪽으로 더 쌓음), 합계 표, 목록 필터 [전체|이름…], 줄(아기 색 줄, 이름표, 항목 아이콘, `시작 – 종료` 작은 글씨, 양·길이).
- [ ] **Step 1: 시험**
  - 목록 최근이 위, 필터 `서아` → 서아 줄만, 다시 떠오르는 움직임.
  - 줄 누름 → 수정 창(시작, 종료, `걸린 시간` 자동, 메모, `기록` 누가). 종료를 시작보다 앞으로 돌리면 [저장] 꺼짐(**Review 5**).
  - 왼쪽으로 밀기 → [수정][삭제]; [삭제] → `이 기록 삭제?` [삭제][취소] → 삭제 후 알림 [취소]로 되살림.
  - 22:00–02:00 수면이 있는 날짜 두 개 모두 시계에 그 부분이 그려짐(**Review 2**).
  - [+ 지난 기록] → 어제 15:00 분유 100ml 추가 → 어제 날짜 목록에 보임.
- [ ] **Step 2–4: FAIL → 구현 → PASS. Step 5: 커밋** `"오늘"`

### Task 13: 통계

**Files:**
- Create: `app/js/screens/stats.js`, `app/js/screens/rings.js`, `app/js/screens/chart.js`
- Test: `tests/e2e/stats.test.mjs`

**Interfaces:**
- Consumes: Task 7 `periodRange, feedStats, sleepStats, diaperStats, daily, movingAvg, change, bucketWeekly`.
- 배치는 시안 ⑨: [그래프|목록], 기간 5개, 아기 [비교|이름…], 카드 3개(수유, 수면, 기저귀). 카드: 고리(한 바퀴 = 지난 같은 기간 평균, 넘친 만큼 진한 색) + 아기별 숫자와 `+13%` + 추세선(7일 평균, 6개월·1년은 주별) + 보조 줄(수유 간격, 1회 양 등). 목록 모드 = 날짜별 표(날짜, 아기별 수유량·수면·기저귀).
- [ ] **Step 1: 시험** — 시험 서버에 60일치 기록을 넣고(`tests/e2e/seed.mjs`: 하루 분유 6번, 날마다 2ml씩 증가) 1개월 → 하준 하루 수유량 숫자가 계산값과 같고 `+`가 붙음; 숫자가 세어 올라감(처음 0, 1초 뒤 최종값); 1년 선택 시 추세선 점 개수 ≤ 53(주별); 목록 모드 줄 수 = 30; 폭 320에서 좌우 스크롤 없음.
- [ ] **Step 2–4: FAIL → 구현 → PASS. Step 5: 커밋** `"통계"`

### Task 14: 설정 · 아기 추가 · 가족 · 초대 · 시리 열쇠

**Files:**
- Create: `app/js/screens/settings.js`, `app/js/screens/baby-edit.js`, `app/js/screens/siri.js`
- Test: `tests/e2e/settings.test.mjs`

**Interfaces:**
- Consumes: Task 4·5 API, Task 9 부품.
- 배치는 시안 ②⑩: 아기(추가·수정·숨기기), 가족(카카오 표시, 권한 태그, 눌러서 권한 바꾸기·내보내기 — 관리자만), [초대](권한 고르고 링크 만들기 → 휴대폰 공유 창 `navigator.share`, 없으면 복사), 기록(구글 시트 열기, 밤잠, 시리), 내 이름, 로그아웃, 다른 기록으로 바꾸기.
- 아기 추가: 사진(빈 그림 + 카메라 버튼, 고르면 휴대폰에서 약 400px JPEG로 줄여 올림), 이름, 성별 [남아|여아], 생일(날짜 + 시각 선택), 색 5개, 시리 예시 `"하준 분유"`.
- 시리 화면: [열쇠 만들기] → 열쇠와 시트 주소를 단축어에 붙여넣을 수 있게 [복사] 두 개, `docs/안내/5-시리.md`로 가는 [안내 보기].
- [ ] **Step 1: 시험** — 아기 추가(사진 2000px 파일 → 올라간 크기 ≤ 80KB), 홈에 카드 추가; 성별 바꾸기 저장 유지; 관리자 → 할머니 `보기`로 바꿈 → 할머니 브라우저 홈 버튼 사라짐; 내보내기 → 할머니 다음 받아오기에서 로그인 화면; 초대 링크 모양 `…#s=<시트주소>&i=<코드>`; 관리자 아닌 사람에게 가족 바꾸기 메뉴 없음.
- [ ] **Step 2–4: FAIL → 구현 → PASS. Step 5: 커밋** `"설정과 아기 추가"`

### Task 15: 전체 점검 (사용자처럼)

**Files:**
- Create: `tests/e2e/audit.test.mjs`(시안 때 쓴 검사 옮김: 글자 크기, 대비, 누르는 크기, 넘침, 외톨이 줄)
- Modify: 걸린 화면 파일

- [ ] **Step 1: 시험** — 모든 탭과 창을 폭 320·375, 밝은/어두운에서 열어 검사 통과; 두 브라우저(엄마·아빠)가 같은 아기 수면을 1초 차이로 누름 → 진행 중 1개(**Review 1** 끝에서 끝까지); 비행기 모드(`context.setOffline(true)`)에서 기록 5개 → 다시 연결 → 시트 5줄.
- [ ] **Step 2: 실패 항목 고치기 → Step 3: 전부 PASS** (`npm test && npm run test:e2e`)
- [ ] **Step 4: 커밋** `"전체 점검"`

### Task 15c: 체온 줄 (설계 6)

**Files:**
- Modify: `app/js/screens/home/card.js`(체온 줄), `app/js/screens/home/sheets.js`(체온 눈금 창, 분유 눈금 재사용), `app/js/screens/home/more.js`(더보기에서 체온 빼기), `app/css/*.css`
- Test: `tests/e2e/home.test.mjs`

- 저장 모양은 그대로: 항목 '체온', value = 섭씨 숫자(소수 한 자리). 시리·통계 변경 없음.
- [ ] **Step 1: 시험** — 각 아기 카드에서 체온 줄이 특이사항 줄 바로 위; 기록 없으면 "기록 없음"; 줄 누르면 눈금 창, 처음 값 36.5(지난번 있으면 그 값), 눈금 0.1씩 34.0~42.0, 위아래 끝 넘지 않음; 37.8 저장 → 알림 "하준 체온 37.8도 저장" [취소] → 줄 "오늘 HH:MM · 37.8도" 그리고 시트 1줄(value 37.8); [취소] → 줄 이전으로; [저장] 빠르게 두 번 → 1줄; 38.0 이상은 경고 색; 보기 권한은 눌러도 창 안 열림; 더보기에 체온 없음; 폭 320에서 넘침 없음, 밝은/어두운.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(`npm test && npm run test:e2e`, `npm run sw:version`)**
- [ ] **Step 5: 커밋** `"체온 줄"`

### Task 15b: 태블릿 배치 (설계 8.1)

**Files:**
- Modify: `app/css/*.css`(넓은 화면 규칙), 필요한 화면 파일(`screens/home*.js`, `today.js`, `stats.js` 등)
- Test: `tests/e2e/tablet.test.mjs`

- 기준 폭 768px 이상. 시험 크기: 아이패드 세로 820×1180, 가로 1180×820, 작은 태블릿 세로 768×1024.
- [ ] **Step 1: 시험** — 홈: 아기 1·2·3·4명 각각 세 크기에서 모든 아기 카드가 한 화면 안(`scrollHeight <= innerHeight`, 탭 막대 제외), 카드가 같은 줄에 나란히(같은 `top`), 좌우 스크롤 없음, 누르는 곳 40px·글자 12px 이상; 5명 이상이면 두 줄 + 세로 스크롤만. 오늘 가로: 시계와 목록이 나란히. 통계: 카드 2칸 이상. 설정·로그인: 내용 폭 ≤ 640px 가운데. 창·알림 폭 ≤ 560px 가운데. 휴대폰(375) 화면은 전과 같음(기존 시험 그대로 통과). 밝은/어두운 모두.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(전체 시험 포함)**
- [ ] **Step 5: 커밋** `"태블릿 배치"`

### Task 17: 9판 홈 — 버튼 8개 · 체중 · 진행 칸 (설계 14.1~14.3)

**Files:**
- Create: `app/js/screens/home/buttons.js` (버튼 정의 목록: id, 이름, 아이콘, 종류 time/once/value/memo — Task 21이 설정으로 바꿀 수 있게 한 곳에), `app/js/screens/home/weight.js`
- Modify: `home/card.js`, `home/actions.js`, `home/sheets.js`, `home/more.js`(키몸무게 → 키), `home/temp.js`, `home/memo.js`, `ui/icons.js`(체중 아이콘 — 시안 design/9판.html), `css/app.css`, `screens/record-edit.js`, `screens/timeline.js`
- Test: `tests/e2e/home.test.mjs`, 필요한 unit

- 시안: `design/9판.html` `?s=phone-home`, `?s=phone-weight`(+`&g`) — 모양·글·간격 그대로.
- [ ] **Step 1: 시험** — 카드 버튼 8개 순서·4×2(두 줄 각 4개 같은 top), 버튼 안 아이콘+이름, 체온·특이사항 줄 없음(휴대폰); 체온·특이사항 버튼이 기존 창을 엶; 체중: 처음 3.50kg(지난번 있으면 그 값), [kg|g] 바꾸면 눈금·숫자 단위 바뀜(기기에 기억), 5.24 저장 → 알림 "하준 체중 5.24kg 저장"[취소], 시트 항목 체중 value 5.24, g 단위면 알림 "5240g"; 더보기에 "키"(cm) 있고 "키몸무게" 없음, 예전 키몸무게 기록은 오늘 목록에 그대로; 진행 칸: 시작 → 큰 타이머 + [종료]만(수정·계속·묻기 없음), 16시간 넘어도 묻지 않음, 종료 → "수면 21:05 – 22:40 · 1시간 35분" + [수정](분유는 양도), 진행 없으면 가장 최근 기록 + [수정], 기록 없으면 "기록 없음", 둘 진행 중이면 둘 다 [종료]; 보기 권한은 [종료]/[수정]/버튼 막힘; 폭 320 넘침 없음, 밝은/어두운.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS** (`npm test && npm run test:e2e`, `npm run sw:version`)
- [ ] **Step 5: 커밋** `"9판 홈: 버튼 8개 · 체중 · 진행 칸"`

### Task 18: 9판 태블릿 홈 (설계 14.1, 8.1)

**Files:**
- Modify: `app/css/tablet.css`, `app/js/screens/home.js`(배치 고르기), `home/card.js`(타일 안 마지막 기록 줄)
- Test: `tests/e2e/tablet.test.mjs`

- 시안: `design/9판.html` `?s=tablet&n=1..4` (창 크기가 가로/세로를 정함) — 배치 고르기 규칙·타일 크기·오늘 합계 줄·큰 타이머 그대로 옮김. 지금 tablet.css의 홈 부분(세로 쌓기·fitLives)은 이것으로 바꿈; 오늘·통계·설정·창 폭 규칙은 그대로 둠.
- [ ] **Step 1: 시험** — 1~4명 × 1180×820·820×1180·768×1024: 세로 스크롤 없음, 좌우 없음, 타일 정사각(가로세로 차 ≤ 2px), 타일 줄 높이 카드끼리 같음, 타일 안 마지막 기록 줄(분유 "120ml"·"1시간 전", 체온 38.0 이상 경고 색, 진행 중 "진행 중"), 누르는 곳 40·글자 12 이상, 5명 이상은 세로 스크롤만; 휴대폰 시험 그대로 통과; 밝은/어두운.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(전체)**
- [ ] **Step 5: 커밋** `"9판 태블릿 홈"`

### Task 19: 9판 오늘 (설계 14.4)

**Files:**
- Modify: `app/js/screens/today.js`, `dial.js`, `timeline.js`, `css/app.css`(+ tablet.css 오늘 부분 맞춤)
- Test: `tests/e2e/today.test.mjs`

- 시안: `design/9판.html` `?s=phone-today`, `?s=phone-list`, `?s=phone-delete`. [그래프|목록] 바꾸기, 두 화면은 따로.
- [ ] **Step 1: 시험** — 다이얼에 수유(분유·모유·유축수유)·수면만, 소변 등 점 없음; 목록 줄 = 이름·항목·시작·종료·내용 칸이 줄마다 같은 x에 맞음, 한 번 기록 종료 "–", 진행 중 "진행 중"; 줄을 오른→왼으로 밀면 [수정][삭제], [수정] → 수정 창, [삭제] → 확인 창 "하준 수면 21:05 삭제?" [취소][삭제] → 삭제 후 알림·[취소] 되살림; 아기 칩 거르기 유지; 태블릿 가로는 왼쪽 그래프·오른쪽 목록 유지; 밝은/어두운, 320.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(전체)**
- [ ] **Step 5: 커밋** `"9판 오늘"`

### Task 20: 9판 통계 (설계 14.5)

**Files:**
- Modify: `app/js/screens/stats.js`, `stats-data.js`, `app/js/stats.js`(계산), `chart.js`, `rings.js`, `css/app.css`
- Test: `tests/unit/stats.test.mjs`, `tests/e2e/stats.test.mjs`

- 시안: `design/9판.html` `?s=phone-stats-graph`, `?s=phone-stats-list`, `?s=phone-range`.
- [ ] **Step 1: 시험** — 기간 칸 1주·1개월·3개월·6개월·1년·기간(하루 없음), 누르면 배경이 미끄러짐(움직임 줄이기 설정이면 바로); 기간 → 시작·끝 날짜 창 → [적용] → 머리 날짜 "11.22 – 12.21", 끝 < 시작이면 [적용] 꺼짐, 1년 넘으면 막음; 카드 수유량·수면·소변·대변·체온·체중(설계 14.5 숫자, 단위 테스트로 평균·최대·밤잠 최장·38.0 이상 횟수·체중 늘어난 양·하루 평균 증가 g 확인, 기록 없으면 "기록 없음"); 그래프 화면엔 숫자 표 없음, 목록 화면엔 그래프 없음; 출생 전 날짜 자르기(R27) 유지; 밝은/어두운, 320.
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(전체)**
- [ ] **Step 5: 커밋** `"9판 통계"`

### Task 21: 버튼 설정 · 새 버튼 (설계 14.6)

**Files:**
- Create: `app/js/screens/settings/buttons.js`
- Modify: `home/buttons.js`(설정에서 읽음), 홈·오늘·통계(그 외 카드)·record-edit, `gas/src/records.gs` 또는 설정 저장 부분, `gas/src/siri.gs`(새 버튼 이름 인식), `npm run build:gas`
- Test: unit(gas), `tests/e2e/settings.test.mjs`, `home.test.mjs`

- 시안: `design/9판.html` `?s=phone-buttons`, `?s=phone-add-button`, `?s=phone-add-button-num`.
- 저장: 시트 설정 탭 키 "버튼" = JSON `[{id,name,icon,kind:'time'|'once'|'value'|'memo',unit?,step?,on:true,base?:true}]`, 관리자만 저장(settings.save), 모든 기기는 받아오기로 같음. 기본 8개는 base:true(숨기기만, 지우기 없음). 새 버튼 기록 항목 = 버튼 이름.
- [ ] **Step 1: 시험** — 순서 끌어 바꾸기 → 홈 버튼 순서 바뀜(다른 기기도 받아오기 후); 끄기 → 홈에서 숨김(태블릿 타일도); "터미타임" 시간 버튼 추가 → 홈에 생김 → 시작/종료 → 오늘 목록·시트에 "터미타임"; 숫자 버튼(단위 "ml", 간격 10) → 눈금 창; 한 번 버튼 → 바로 기록; 이름 6자 넘으면 [추가] 꺼짐, 같은 이름 막음; 보기·기록 권한은 설정 읽기만; 통계 "그 외" 카드(횟수·총 시간); 시리 "하준 터미타임 시작" → 기록; 버튼 9개 이상이면 홈 4개씩 다음 줄(휴대폰·태블릿).
- [ ] **Step 2: FAIL → Step 3: 구현 → Step 4: PASS(전체)**
- [ ] **Step 5: 커밋** `"버튼 설정"`

### Task 16: 사용 안내 · 올리기 · 시리 단축어

**Files:**
- Create: `docs/안내/1-시트.md`, `2-카카오.md`, `3-올리기.md`, `4-홈화면.md`, `5-시리.md`, `README.md`

- 내용(모두 비전공자용, 줄임말 없음, 누를 버튼 이름 그대로, 한 단계 한 줄):
  - `1-시트`: 구글 드라이브 → 새로 만들기 → 구글 스프레드시트 → 확장 프로그램 → Apps Script → `gas/dist/코드.gs` 전체 붙여넣기 → 저장 → 배포 → 새 배포 → 톱니 → 웹 앱 → 실행 계정 "나" → 액세스 "모든 사용자" → 배포 → 권한 허용(경고 "고급" → "(안전하지 않음)으로 이동") → 웹 앱 주소 복사. **코드를 고칠 때는 "배포 관리 → 연필 → 버전: 새 버전", "새 배포"를 누르면 주소가 바뀜**(굵게).
  - `2-카카오`: developers.kakao.com → 내 애플리케이션 → 추가 → 앱 키의 "REST API 키" 복사 → `코드.gs` 맨 위 `KAKAO_REST_KEY = ''` 따옴표 안에 붙여넣기 → 카카오 로그인 켜기 → 리다이렉트 URI에 깃허브 페이지 주소 등록 → 동의 항목 "닉네임"만.
  - `3-올리기`: 깃허브 계정 만들기 → 저장소에 `app/` 올리기 → Settings → Pages → 배포. (저장소 만들기는 Claude가 `offer_new_repository`로 제안하고, 사용자 확인 후 올림.)
  - `4-홈화면`: 아이폰 사파리 공유 버튼 → "홈 화면에 추가" → 홈 아이콘으로 열고 한 번 더 로그인; 안드로이드 크롬 ⋮ → "홈 화면에 추가". 돌아오지 못하면 연결 코드 쓰는 법.
  - `5-시리`: 단축어 앱 → + → "URL 내용 가져오기" → 방법 POST, 본문 "텍스트" `{"siri":"<열쇠>","say":"하준 대변"}` → "텍스트 말하기" → 이름을 "하준 대변"으로 → 복사해서 10개 만들기 → 인터넷 없을 때 "저장 실패" 말하도록 "만약" 동작 → 아내에게 공유.
- [ ] **Step 1: 안내 문서를 따라 시험 서버에서 처음부터 끝까지 한 번 해보기(시트 부분은 실제 구글 대신 시험 서버)** — 막히는 단계가 없도록 문구 고침.
- [ ] **Step 2: 실제 구글 시트·카카오·아이폰 확인은 사용자와 함께** (설계 11: 실제 시트 한 번 손으로, 아이폰 홈 화면 로그인 복귀, 시리 단축어). 결과를 `docs/설계.md` 5.3 "확인할 위험"에 적음.
- [ ] **Step 3: 커밋** `"사용 안내"`
