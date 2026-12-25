// 새 업데이트: app/js/version.js 의 번호를 올리고(작은 업데이트 `npm run release`: 1.2 → 1.3, 큰 업데이트 `npm run release -- big`: 1.3 → 2.0) 오늘(한국) 날짜를 적은 뒤 서비스 워커 VERSION을 다시 계산.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const F = fileURLToPath(new URL('../app/js/version.js', import.meta.url));
const s = readFileSync(F, 'utf8');
const [a, b] = s.match(/APP_VERSION = '([\d.]+)'/)[1].split('.').map(Number);
const next = process.argv[2] === 'big' ? `${a + 1}.0` : `${a}.${b + 1}`;
const date = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replaceAll('-', '.');
writeFileSync(F, s.replace(/APP_VERSION = '[^']+'/, `APP_VERSION = '${next}'`).replace(/APP_DATE = '[^']+'/, `APP_DATE = '${date}'`));
console.log(`버전 ${next} · ${date}`);
execFileSync(process.execPath, [fileURLToPath(new URL('./sw-version.mjs', import.meta.url))], { stdio: 'inherit' });
