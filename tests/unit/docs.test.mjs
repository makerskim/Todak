// 사용 안내: 시리 화면의 안내 링크가 실제 파일을 가리키고, 안내 문서에 진짜 열쇠·이메일이 없고, 문서끼리 링크가 이어진다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const APP = path.join(ROOT, 'app');
const DOCS = path.join(ROOT, 'docs/안내');
const read = (f) => readFileSync(f, 'utf8');
const texts = () => [
  ...readdirSync(DOCS).filter((f) => f.endsWith('.md')).map((f) => [`docs/안내/${f}`, read(path.join(DOCS, f))]),
  ...['siri', 'start', 'google-setup'].map((f) => [`app/guide/${f}.html`, read(path.join(APP, `guide/${f}.html`))]),
];

test('시리 화면의 안내 링크가 app/ 안의 실제 파일을 가리키고 오프라인 목록(CORE)에 있다', () => {
  const m = read(path.join(APP, 'js/screens/siri.js')).match(/href:\s*'([^']+)'/);
  assert.ok(m, '시리 화면에 안내 링크가 없음');
  const href = m[1];
  assert.ok(!/^[a-z]+:|^\//.test(href), '앱 안의 상대 주소여야 함: ' + href);
  const file = path.resolve(APP, href);
  assert.ok(file.startsWith(APP + path.sep) && existsSync(file), '파일 없음: ' + href);
  assert.match(read(path.join(APP, 'sw.js')), new RegExp(`'${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`), 'sw.js CORE에 없음');
});

test('안내 문서 5개와 README가 있다', () => {
  for (const f of ['1-시트', '2-카카오', '3-올리기', '4-홈화면', '5-시리', 'README']) assert.ok(existsSync(path.join(DOCS, f + '.md')), f);
});

test('안내에 진짜처럼 보이는 열쇠(32자리 16진수·긴 영숫자·카카오/구글 열쇠 모양)나 example.com이 아닌 이메일이 없다', () => {
  for (const [name, t] of texts()) {
    assert.doesNotMatch(t, /\b[0-9a-fA-F]{32}\b/, name + ': 32자리 16진수');
    assert.doesNotMatch(t, /AKfycb[\w-]{20,}/, name + ': 앱스 스크립트 주소 모양');
    assert.doesNotMatch(t, /\b[0-9a-zA-Z_-]{40,}\b/, name + ': 긴 영숫자(열쇠 의심)');
    assert.doesNotMatch(t, /\bghp_\w+|\bgithub_pat_\w+|sk-[A-Za-z0-9]{20,}/, name + ': 토큰 모양');
    for (const mail of t.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []) {
      assert.match(mail, /@example\.(com|org)$/, name + ': 이메일 ' + mail);
    }
    // 시트 주소·앱 주소 예시는 가짜 이름만
    for (const u of t.match(/https:\/\/script\.google\.com\/macros\/s\/[^\s`)/]+/g) || []) assert.match(u, /예시|가짜|여기에/, name + ': ' + u);
  }
});

test('문서끼리 거는 링크(.md)가 실제 파일을 가리킨다', () => {
  for (const f of readdirSync(DOCS).filter((x) => x.endsWith('.md'))) {
    for (const [, link] of read(path.join(DOCS, f)).matchAll(/\]\(([^)#]+\.md)(?:#[^)]*)?\)/g)) {
      assert.ok(existsSync(path.resolve(DOCS, link)), `${f} → ${link}`);
    }
  }
});

test('안내에 앱 문구 규칙에 어긋나는 따옴표 안 낱말이 없다(버튼 이름에 ~요)', () => {
  for (const [name, t] of texts()) {
    for (const [, q] of t.matchAll(/"([^"\n]{1,20})"/g)) {
      if (/(해요|했어요|세요|이에요|예요)$/.test(q)) assert.fail(`${name}: "${q}"`);
    }
  }
});

test('안내에 앱에 없는 버튼 이름을 쓰지 않는다: 시리 화면·설정에 실제로 있는 글자', () => {
  const src = [path.join(APP, 'js/screens/siri.js'), path.join(APP, 'js/screens/settings.js')].map(read).join('\n');
  for (const label of ['주소 만들기', '새 주소 만들기', '새 단축어 열기', '그림 보기', '홈 화면 앱 연결 코드', '다른 기기에서 열기', '로그아웃', '다른 기록으로 바꾸기']) {
    assert.ok(src.includes(label), '앱에 없는 글자: ' + label);
  }
  const login = read(path.join(APP, 'js/screens/login.js')) + read(path.join(APP, 'js/screens/setup.js'));
  for (const label of ['카카오로 시작', '연결 코드 입력', '새 기록']) assert.ok(login.includes(label), '앱에 없는 글자: ' + label);
});

test('그림 안내(start·google-setup): 그림 파일이 모두 있고 오프라인 목록(CORE)에 있다, 공용 글꼴·모양 파일도', () => {
  const sw = read(path.join(APP, 'sw.js'));
  for (const f of ['start', 'google-setup']) {
    const html = read(path.join(APP, `guide/${f}.html`));
    assert.match(sw, new RegExp(`'guide/${f}\\.html'`), f + ' CORE');
    for (const [, src] of html.matchAll(/<img[^>]+src="([^"]+)"/g)) {
      assert.ok(existsSync(path.join(APP, 'guide', src)), f + ': 그림 없음 ' + src);
      assert.ok(sw.includes(`'guide/${src}'`), f + ': CORE에 없음 ' + src);
    }
    assert.match(html, /실제 화면은 조금 다를 수 있음/);
  }
  assert.ok(sw.includes("'guide/guide.css'"));
  // 서버 코드는 오프라인 목록에 넣지 않음(업데이트 때 늘 새로 받음)
  assert.equal(sw.includes('code.gs.txt'), false);
});

test('새 기록 화면의 방법 보기 링크가 시작 안내를 가리킨다', () => {
  assert.match(read(path.join(APP, 'js/screens/setup-google.js')), /href: 'guide\/start\.html'/);
});

test('공개 설정(app/js/config.js)에는 클라이언트 ID와 카카오 REST 키 두 줄뿐, 비밀 값 없음', () => {
  const t = read(path.join(APP, 'js/config.js'));
  const names = [...t.matchAll(/^export const (\w+) = '[^']*';$/gm)].map((m) => m[1]);
  assert.deepEqual(names, ['GOOGLE_CLIENT_ID', 'KAKAO_REST_KEY']);
  assert.doesNotMatch(t, /SECRET\s*=|GOCSPX-/i);
  const id = t.match(/GOOGLE_CLIENT_ID = '([^']*)'/)[1];
  assert.ok(id === '' || /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id), id);
});
