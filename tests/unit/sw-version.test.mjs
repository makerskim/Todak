import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeVersion, storedVersion } from '../../tools/sw-version.mjs';

test('sw.js VERSION이 앱 파일 내용과 맞음 (앱 파일을 고쳤으면 npm run sw:version)', () => {
  assert.equal(storedVersion(), computeVersion());
});

test('앱 파일(js·css)은 모두 오프라인 목록(CORE)에 있고, 목록의 파일은 모두 실제로 있다', () => {
  const app = fileURLToPath(new URL('../../app/', import.meta.url));
  const core = [...readFileSync(app + 'sw.js', 'utf8').match(/const CORE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const files = ['js', 'css'].flatMap((d) => readdirSync(app + d, { recursive: true }).map((f) => d + '/' + f)).filter((f) => /\.(js|css)$/.test(f));
  assert.deepEqual(files.filter((f) => !core.includes(f)), []);
  assert.deepEqual(core.filter((f) => !existsSync(app + f)), []);
  assert.equal(new Set(core).size, core.length);
});
