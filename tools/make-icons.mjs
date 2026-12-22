// appIcon() svg를 흰 둥근 사각 위에 그려 icons/icon-192.png, icon-512.png, apple-touch-icon.png(180)로 저장한다. Playwright 필요.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '../tests/e2e/pw.mjs';
import { appIcon } from '../app/js/ui/icons.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../app/icons');
mkdirSync(OUT, { recursive: true });

// 홈 화면 아이콘은 iOS가 모서리를 직접 깎으므로 꽉 찬 흰 사각, 나머지는 흰 둥근 사각(모서리 투명)
const JOBS = [['icon-192.png', 192, true], ['icon-512.png', 512, true], ['apple-touch-icon.png', 180, false]];

const browser = await chromium.launch();
try {
  for (const [file, size, rounded] of JOBS) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><style>html,body{margin:0;background:transparent}
      .b{width:${size}px;height:${size}px;background:#fff;border-radius:${rounded ? size * 0.225 : 0}px;display:grid;place-items:center}
      .b svg{width:${size * 0.66}px;height:${size * 0.66}px;display:block}</style><div class="b">${appIcon()}</div>`);
    writeFileSync(path.join(OUT, file), await page.screenshot({ omitBackground: true }));
    await page.close();
  }
} finally { await browser.close(); }
console.log('만듦:', JOBS.map((j) => j[0]).join(', '));
