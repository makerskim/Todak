// gas/src/*.gs를 정해진 순서로 이어붙여 gas/dist/코드.gs 한 파일을 만든다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ORDER = ['table', 'records', 'auth', 'babies', 'siri', 'main'];
export const OUT = path.join(ROOT, 'gas/dist/코드.gs');

const HEADER = `// 토닥 서버 스크립트 (이 파일 하나가 전부입니다)
// 사용법: 이 파일 내용 전체를 Apps Script 편집기의 코드.gs에 붙여넣으세요.
// 아래 첫 줄의 따옴표 사이에 카카오 REST API 키를 넣으세요.
// 카카오에서 클라이언트 시크릿이 켜져 있으면 둘째 줄 따옴표 사이에 그 값을 넣으세요(꺼져 있으면 비워 둡니다).
// 코드를 바꾼 뒤에는 배포 관리 → 수정 → 새 버전을 눌러야 주소가 그대로 유지됩니다.
const KAKAO_REST_KEY = '';
const KAKAO_CLIENT_SECRET = '';
`;

export function buildGas() {
  const parts = ORDER.map((n) => {
    const code = readFileSync(path.join(ROOT, 'gas/src', n + '.gs'), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');
    return `// ---- ${n}.gs ----\n${code}\n`;
  });
  return HEADER + '\n' + parts.join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, buildGas());
  console.log('만듦:', OUT);
}
