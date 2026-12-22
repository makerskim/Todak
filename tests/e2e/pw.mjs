// Playwright는 전역에 미리 깔려 있어 ESM import가 안 되므로 require로 불러온다. 모든 화면 시험이 이 파일에서 chromium을 가져간다.
import { createRequire } from 'node:module';

const here = createRequire(import.meta.url);
const globalRoots = [process.env.PLAYWRIGHT_NODE_ROOT, '/opt/node-tools'].filter(Boolean);

function load() {
  try { return here('playwright'); } catch { /* 전역 위치에서 다시 찾는다 */ }
  for (const root of globalRoots) {
    try { return createRequire(root.replace(/\/?$/, '/') + 'x.js')('playwright'); } catch { /* 다음 후보 */ }
  }
  throw new Error('playwright를 찾을 수 없음 (전역 /opt/node-tools 에 있어야 함)');
}

export const { chromium } = load();
