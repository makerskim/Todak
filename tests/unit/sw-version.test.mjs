import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVersion, storedVersion } from '../../tools/sw-version.mjs';

test('sw.js VERSION이 앱 파일 내용과 맞음 (앱 파일을 고쳤으면 npm run sw:version)', () => {
  assert.equal(storedVersion(), computeVersion());
});
