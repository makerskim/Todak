// app/ 파일 내용으로 서비스 워커 VERSION을 계산해 app/sw.js에 적는다. 앱 파일을 고친 뒤 `npm run sw:version`.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '../app');
const SW = path.join(APP, 'sw.js');

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : [p];
  });
}

// sw.js 자신과 글꼴(내용이 안 바뀜)은 뺀 모든 앱 파일의 이름과 내용
export function computeVersion() {
  const hash = createHash('sha256');
  for (const f of files(APP).sort()) {
    const rel = path.relative(APP, f).split(path.sep).join('/');
    if (rel === 'sw.js' || rel.startsWith('fonts/')) continue;
    hash.update(rel + '\0').update(readFileSync(f)).update('\0');
  }
  return 'todak-' + hash.digest('hex').slice(0, 10);
}

export const storedVersion = () => readFileSync(SW, 'utf8').match(/const VERSION = '([^']+)'/)?.[1];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const v = computeVersion();
  writeFileSync(SW, readFileSync(SW, 'utf8').replace(/const VERSION = '[^']+'/, `const VERSION = '${v}'`));
  console.log('VERSION =', v);
}
