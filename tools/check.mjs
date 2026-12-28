// 올리기 전 전체 검사: 비밀 값 → 빠른 시험 → 화면 시험(네 갈래로 나란히) → 모의실험. 하나라도 걸리면 "올리지 말 것"(종료 1). node tools/check.mjs [--quick: 화면 시험·모의실험 빼기]
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bad = [], T0 = Date.now();
const run = (name, args, ok = () => true) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, args, { cwd: root });
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => {
    const good = code === 0 && ok(out);
    console.log(`${good ? '통과' : '걸림'}  ${name}  (${Math.round((Date.now() - T0) / 1000)}초)`);
    if (!good) { bad.push(name); console.log(out.split('\n').filter((l) => /^\s*not ok|error:|^##|expected|actual|Error/.test(l)).slice(0, 20).join('\n') || out.slice(-1500)); }
    done();
  });
});

// 공개 저장소에 두면 안 되는 것: 구글·깃허브 열쇠, 시리 열쇠가 든 주소, 진짜 기록 서버 주소, 시트 주소
const SECRET = /GOCSPX-[\w-]{10}|ya29\.[\w-]{20}|AIza[\w-]{30}|gh[pousr]_\w{30}|-----BEGIN [A-Z ]*PRIVATE KEY|\/exec\?siri=[0-9a-f]{32}|\/macros\/s\/AKfycb(?!x?(.)\1{5})[\w-]{40}|spreadsheets\/d\/(?!(.)\2{5})[\w-]{40}/;
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !/\.(png|jpg|webp|woff2?|ico|wav|mp3)$/.test(f));
const leaks = files.filter((f) => { try { return SECRET.test(readFileSync(root + f, 'utf8')); } catch { return false; } });
console.log(leaks.length ? '걸림  비밀 값: ' + leaks.join(', ') : '통과  비밀 값 없음'); if (leaks.length) bad.push('비밀 값');

const U = ['unit', 'gas'].flatMap((d) => readdirSync(`${root}tests/${d}`).filter((f) => f.endsWith('.test.mjs')).map((f) => `tests/${d}/${f}`));
await run('빠른 시험', ['--test', ...U]);

if (!process.argv.includes('--quick') && !bad.length) {
  const E = 'tests/e2e/', all = readdirSync(root + E).filter((f) => f.endsWith('.test.mjs'));
  const LAST = ['stats', 'settings', 'guide', 'login'], MID = ['home', 'tablet', 'google', 'google-login'];
  const of = (l) => l.map((n) => `${E}${n}.test.mjs`), t = (...a) => ['--test', '--test-concurrency=1', ...a];
  const rest = all.map((f) => f.replace('.test.mjs', '')).filter((n) => n !== 'devices' && !LAST.includes(n) && !MID.includes(n)); // 새 시험 파일도 저절로 들어감
  const lanes = [
    [['화면: 아이폰', t('--test-name-pattern=실기기 흉내 아이폰', ...of(['devices']))]],
    [['화면: 다른 기기', t('--test-skip-pattern=실기기 흉내 아이폰', ...of(['devices']))]],
    [['화면: 오늘·홈 겹·가족', t(...of(rest))]],
    [['화면: 홈·태블릿·구글', t(...of(MID))], ['화면: 통계·설정·로그인', t(...of(LAST))]],
  ];
  await Promise.all(lanes.map(async (l) => { for (const [n, a] of l) await run(n, a); }));
  const seed = String(Date.now() % 1e6), clean = (o) => !/^##|문제['"]?: [1-9]|CRASH [1-9]/m.test(o);
  await Promise.all(['screens', 'back', 'network', 'records'].map((n) => run(`모의실험 ${n} (씨앗 ${seed})`, [`tests/sim/${n}.mjs`, '50000', seed], clean)));
}
console.log(bad.length ? `\n올리지 말 것: ${bad.join(', ')}` : '\n모두 통과: 올려도 됨');
process.exit(bad.length ? 1 : 0);
