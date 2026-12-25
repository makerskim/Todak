// 새 업데이트: app/js/version.js 의 번호를 0.1 단위로 올리고(1.9 다음은 1.10) 오늘(한국) 날짜를 적은 뒤 서비스 워커 VERSION을 다시 계산.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const F = fileURLToPath(new URL('../app/js/version.js', import.meta.url));
const s = readFileSync(F, 'utf8');
const [a, b] = s.match(/APP_VERSION = '([\d.]+)'/)[1].split('.').map(Number);
const date = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replaceAll('-', '.');
writeFileSync(F, s.replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${a}.${b + 1}'`).replace(/APP_DATE = '[^']+'/, `APP_DATE = '${date}'`));
console.log(`버전 ${a}.${b + 1} · ${date}`);
execFileSync(process.execPath, [fileURLToPath(new URL('./sw-version.mjs', import.meta.url))], { stdio: 'inherit' });
