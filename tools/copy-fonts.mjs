// npm 패키지 pretendard의 동적 서브셋(woff2 + css)을 app/fonts/pretendard/에 복사한다. 글꼴 이름은 시안과 같이 "Pretendard".
import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'node_modules/pretendard/dist/web/variable');
const DST = path.join(ROOT, 'app/fonts/pretendard');

rmSync(DST, { recursive: true, force: true });
mkdirSync(DST, { recursive: true });
cpSync(path.join(SRC, 'woff2-dynamic-subset'), path.join(DST, 'woff2-dynamic-subset'), { recursive: true });
const css = readFileSync(path.join(SRC, 'pretendardvariable-dynamic-subset.css'), 'utf8').replace(/font-family:\s*'Pretendard Variable'/g, "font-family: 'Pretendard'");
writeFileSync(path.join(DST, 'pretendard.css'), css);
cpSync(path.join(ROOT, 'design/fonts/OFL.txt'), path.join(DST, 'OFL.txt'));
console.log('복사:', readdirSync(path.join(DST, 'woff2-dynamic-subset')).length, '개 글꼴 조각 →', DST);
