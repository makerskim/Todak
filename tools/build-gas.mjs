// gas/src/*.gs를 정해진 순서로 이어붙여 gas/dist/코드.gs 한 파일을 만든다.
// 같은 글을 app/server/code.gs.txt(앱이 "구글로 시트 만들기"·"서버 업데이트" 때 내려받음)에도 쓰고,
// 코드 버전(SERVER_VERSION)을 app/js/server-version.js에 적어 앱이 최신인지 알게 한다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORDER = ['table', 'records', 'auth', 'reminders', 'babies', 'siri', 'main'];
export const OUT = path.join(ROOT, 'gas/dist/코드.gs');
export const APP_CODE = path.join(ROOT, 'app/server/code.gs.txt');
export const APP_VERSION = path.join(ROOT, 'app/js/server-version.js');

const header = (version) => `// 토닥 서버 스크립트 (이 파일 하나가 전부입니다)
// 사용법: 이 파일 내용 전체를 Apps Script 편집기의 코드.gs에 붙여넣으세요.
// 아래 첫 줄의 따옴표 사이에 카카오 REST API 키를 넣으세요.
// 카카오에서 클라이언트 시크릿이 켜져 있으면 둘째 줄 따옴표 사이에 그 값을 넣으세요(꺼져 있으면 비워 둡니다).
// 코드를 바꾼 뒤에는 배포 관리 → 수정 → 새 버전을 눌러야 주소가 그대로 유지됩니다.
const KAKAO_REST_KEY = '';
const KAKAO_CLIENT_SECRET = '';
const SERVER_VERSION = '${version}';
`;

function body() {
  return ORDER.map((n) => {
    const code = readFileSync(path.join(ROOT, 'gas/src', n + '.gs'), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
    return `// ---- ${n}.gs ----\n${code}\n`;
  }).join('\n');
}

/** 코드 본문(머리글 제외)의 짧은 해시: 본문이 바뀔 때만 바뀐다 */
export const serverVersion = () => createHash('sha256').update(body()).digest('hex').slice(0, 10);

export function buildGas() {
  return header(serverVersion()) + '\n' + body();
}

export const versionModule = () => `// npm run build:gas가 만든다(손으로 고치지 않음). 앱이 아는 최신 서버 코드 버전.\nexport const SERVER_VERSION = '${serverVersion()}';\n`;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = buildGas();
  for (const f of [OUT, APP_CODE]) { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, code); }
  writeFileSync(APP_VERSION, versionModule());
  console.log('만듦:', [OUT, APP_CODE, APP_VERSION].map((f) => path.relative(ROOT, f)).join(', '));
}
