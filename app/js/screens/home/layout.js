// 태블릿 홈 배치 계산(9판 시안 design/9판.html 의 plan·tsize 그대로). 순수 함수: 창 크기와 아기 수만 받아 숫자를 돌려줌.
//   stack: 프로필 / 진행 칸(남는 높이) / 오늘 합계 / 타일      — 좁고 높은 칸
//   strip: [프로필 | 진행 칸] / 타일                            — 넓고 낮은 칸
//   side : 왼쪽 [프로필 · 진행 칸]  오른쪽 [오늘 합계 · 타일]    — 아주 넓고 낮은 칸
//   side1: 왼쪽 [큰 프로필 · 오늘 합계]  오른쪽 [진행 칸(한 줄) · 타일]  — 아기 1명 가로 화면(칸 높이 = 진행 칸 + 타일, 화면 가운데)
// 누구인지 한눈에: 진행·최근 기록 칸은 LIVE_CAP 높이까지만, 남는 높이는 프로필(사진·이름)을 키우는 데 씀.
// 타일은 늘 정사각형, 한 줄 4개(버튼 9개 이상이면 3줄 이상). 칸 안의 내용 폭 = 타일 폭이라 모든 줄의 양 끝이 맞음.
// 타일 줄이 셋 이상이라 한 화면에 넣으면 타일이 TILE_MIN보다 작아지면: 칸마다 늘어난 줄만큼 높이를 더하고 위아래 스크롤(5명 이상과 같은 방식).

export const TABLET_MIN = 768;
const LIVE_MIN = 56; // 진행 칸 한 줄의 가장 낮은 높이(누르는 곳 40 + 여백)
export const TILE_MIN = 64;
// 넓은 컴퓨터 화면: 타일은 이보다 크지 않게, 진행 칸(가운데 큰 글)은 이 높이 안에서. 남는 폭·높이는 비워 가운데 정렬
export const TILE_MAX = 180;
const SIDE_MIN = 230; // side 모양 왼쪽 칸 최소 폭(사진·이름·진행 칸 글자가 안 잘리게)
const HERO_MAX = 320;
const MAX_W = 1680;    // 칸 격자 전체 폭 상한
const LIVE_CAP = 120;  // 진행·최근 기록 칸 높이 상한(남는 높이는 프로필로)
const PROF_GROW = 200;  // 프로필이 더 커질 수 있는 높이
const LIVE_TWO = 120;  // 가로 화면 아기 2명: 진행 칸 높이(두 줄 글 + 버튼에 딱 맞게). 남는 높이는 타일로
const TILE_TALL = 1.36; // 그때 타일은 폭의 1.36배까지 세로로 길어짐
const LIVE_ROW = 88;   // side1의 한 줄 진행 칸 높이

/**
 * n: 아기 수, W·H: 창 크기, o.k: 한 아기가 한꺼번에 진행 중인 항목의 최대 수(≥1), o.tab: 아래 탭 막대 높이,
 * o.tr: 타일 줄 수(버튼 수 / 4 올림, 기본 2). 5명 이상은 칸 높이를 고정하고 문서가 위아래로만 늘어남.
 */
export function plan(n, W, H, o = {}) {
  const tr = Math.max(1, o.tr || 2);
  if (tr > 2 && o.extra === undefined) {
    // 두 줄일 때의 타일 크기를 기준으로, 늘어난 줄만큼 칸을 키울지 정함
    const L2 = plan(n, W, H, { ...o, tr: 2 });
    const L = plan(n, W, H, { ...o, extra: 0 });
    if (L.t >= TILE_MIN) return L;
    return plan(n, W, H, { ...o, extra: (tr - 2) * (L2.t + L2.g) });
  }
  const extra = o.extra || 0;
  const k = Math.max(1, o.k || 1), tab = o.tab || 64;
  const land = W > H;
  const op = 24, top = 56, ob = 16;
  let cols, rows, shape, cg = 16;
  if (land) {
    if (n === 1) [cols, rows, shape] = [1, 1, 'side1'];
    else if (n === 2) [cols, rows, shape] = [2, 1, 'stack'];
    else if (n === 3) [cols, rows, shape] = [1, 3, 'side'];
    else [cols, rows, shape] = [2, Math.ceil(n / 2), 'strip'];
  } else if (n === 1) [cols, rows, shape] = [1, 1, 'stack'];
  else if (n === 2) [cols, rows, shape] = [1, 2, 'strip'];
  else [cols, rows, shape] = [1, n, 'side'];
  if (rows >= 3) cg = 12;
  let scroll = n > 4 || extra > 0;
  const AW = Math.min(W - op * 2, shape === 'side' ? 1440 : MAX_W);
  let AH = n > 4 ? rows * ((land ? 360 : 260) + extra) + (rows - 1) * cg
    : extra > 0 ? rows * (Math.max(0, (H - top - tab - ob - (rows - 1) * cg) / rows) + extra) + (rows - 1) * cg : H - top - tab - ob;
  // 낮은 가로 화면에 아기 셋(1280×680 등): 칸이 너무 낮아 타일 글이 잘리면 칸 높이를 지켜 위아래 스크롤(타일 88px 두 줄)
  const NEED_CH = 2 * 88 + 12 + 28;
  if (!scroll && land && rows >= 3 && tr <= 2 && (AH - cg * (rows - 1)) / rows < NEED_CH) { AH = rows * NEED_CH + (rows - 1) * cg; scroll = true; }
  // 낮은 가로 화면에 아기 넷(1024×600 등): 타일이 TILE_MIN보다 작아지면 칸을 키워 위아래 스크롤
  if (!scroll && shape === 'strip' && land && tr <= 2) {
    const strip = k > 1 ? k * LIVE_MIN + (k - 1) * 8 : 72, c = (AH - cg * (rows - 1)) / rows, pad = 32 + strip + 12 + 12;
    if ((c - pad) / 2 < TILE_MIN) { AH = rows * (pad + 2 * 88) + (rows - 1) * cg; scroll = true; }
  }
  const cw = (AW - cg * (cols - 1)) / cols, ch = (AH - cg * (rows - 1)) / rows;
  const cp = ch < 240 ? 14 : (cw < 600 || ch < 400) ? 16 : 20;
  const iw = cw - cp * 2, ih = ch - cp * 2;
  const ig = cp < 20 ? 12 : 16;
  let fixedH = false;
  let th = 0; // 타일 높이(0이면 정사각)
  let g = 12, t, sw = 0, cwid, liveH, sumH = n <= 2 ? 80 : 64, prof = 56, showSum = false, sumPos = '', leftMode = '';
  const fit = (w, h) => Math.floor(Math.min((w - 3 * g) / 4, (h - (tr - 1) * g) / tr));
  const tilesH = () => tr * t + (tr - 1) * g;
  const liveMin = k * LIVE_MIN + (k - 1) * 8; // 타일이 세 줄 이상일 때 진행 칸에 남길 높이
  if (shape === 'stack') {
    prof = n === 1 ? 104 : 80;
    t = Math.min(TILE_MAX, fit(iw, tr > 2 ? ih - prof - ig * 2 - liveMin - 0 : ih - prof - ig * 2 - liveMin));
    const rest = ih - prof - tilesH() - ig * 2;
    // 오늘 합계는 홈에서 뺌(오늘 탭에 있음)
    liveH = rest - (showSum ? sumH + ig : 0);
    const cap = Math.max(LIVE_CAP, k * LIVE_MIN + (k - 1) * 8);
    if (liveH > cap) { const more = n >= 2 ? Math.min(PROF_GROW, Math.round((liveH - cap) / 2)) : W < 1200 ? liveH - cap : Math.min(PROF_GROW, liveH - cap); prof += more; liveH -= more; } // 2명: 남는 높이를 사진 칸·기록 칸에 반씩(사진 옆 빈 띠 줄임) // 태블릿: 남는 높이는 모두 프로필로
    cwid = 4 * t + 3 * g;
    if (!scroll && W >= 1200 && n > 2 && liveH > cap) { // 컴퓨터: 그래도 남으면 칸 높이를 줄임(태블릿은 진행 칸이 채움)
      const cut = liveH - cap; liveH = cap; fixedH = true;
      return finish({ ih: ih - cut, ch: ch - cut, AH: AH - cut });
    }
  } else if (shape === 'strip') {
    const stripH = Math.max(ch < 400 ? 72 : 96, k > 1 ? k * LIVE_MIN + (k - 1) * 8 : 0);
    prof = stripH;
    const sumCut = 0;
    t = fit(iw, ih - stripH - ig - sumCut); if (t < 110) { g = 8; t = fit(iw, ih - stripH - ig - sumCut); }
    t = Math.min(TILE_MAX, t);
    cwid = iw; // 머리 줄(사진·이름·최근 기록)은 칸 폭 전체, 타일은 가운데 // 진행 칸이 여럿이면 머리 줄이 칸 폭 전체를 씀(타일은 가운데)
    liveH = stripH; sw = cwid < 560 ? 160 : 260;
  } else if (shape === 'side') {
    if (ih < 200) g = 8;
    t = Math.min(TILE_MAX, fit(9999, ih - (showSum ? sumH + ig : 0)));
    t = Math.min(t, Math.floor((iw - ig - SIDE_MIN - 3 * g) / 4)); // 왼쪽(사진·진행 칸) 폭은 최소 SIDE_MIN
    const R = 4 * t + 3 * g; sw = iw - R - ig; cwid = iw;
    leftMode = sw >= 560 ? 'wide' : 'tall';
    if (leftMode === 'tall') prof = Math.max(56, Math.min(96, Math.floor((ih - ig) * 0.4), ih - ig - liveMin));
    sumPos = '';
    liveH = leftMode === 'wide' ? ih : ih - prof - ig;
  } else { // side1: 오른쪽 = 한 줄 진행 칸 + 타일, 왼쪽 = 큰 프로필. 칸 높이는 오른쪽 내용만큼(화면 가운데)
    sw = W >= 1200 ? 360 : 320;
    liveH = k * LIVE_ROW + (k - 1) * 8;
    t = Math.min(TILE_MAX, fit(iw - sw - ig, ih - ig - liveH));
    sumPos = '';
    cwid = sw + ig + 4 * t + 3 * g;
    const need = Math.max(liveH + ig + tilesH(), 320);
    prof = need - ig - 150;
    if (!scroll && need < ih) liveH = ih - ig - tilesH(); // 아기 1명: 카드가 화면을 채움(진행 칸이 커짐)
    prof = ih; // 왼쪽은 큰 프로필만(오늘 합계는 오늘 탭에)
  }
  // 넓은 화면: 진행 칸이 너무 높으면 칸 높이를 줄여 가운데에(빈 띠 대신 알맞은 카드)
  if (!scroll && W >= 1200 && shape === 'stack' && n === 2 && liveH > HERO_MAX) {
    const cut = liveH - HERO_MAX;
    liveH = HERO_MAX; fixedH = true;
    return finish({ ih: ih - cut, ch: ch - cut, AH: AH - cut });
  }
  // 가로 화면 아기 2명: 진행 칸을 글에 맞게 낮추고, 남는 높이는 자주 누르는 타일을 세로로 키우는 데 씀
  if (!scroll && shape === 'stack' && n === 2 && tr === 2) {
    const want = Math.max(LIVE_TWO, k * LIVE_TWO * .75 + (k - 1) * 8);
    if (liveH > want) { const add = Math.min(Math.floor((liveH - want) / tr), Math.floor(t * (TILE_TALL - 1))); th = t + add; liveH -= add * tr; }
  }
  return finish({});
  function finish(o) {
    // 칸 안 내용 폭에 맞춰 격자 전체 폭을 줄임(남는 폭은 양옆 여백)
    // (태블릿·거의 꽉 찬 폭은 반올림 차이로 몇 px 모자라지 않게 그대로 꽉)
    const fit = cols * (cwid + cp * 2) + (cols - 1) * cg;
    const usedW = W < 1200 || fit > AW - 16 ? AW : Math.min(AW, fit);
    return { n, k, tr, land, op, top, tab, cg, ob, cols, rows, shape, cw, ch, cp, iw, ih, ig, g, t, th: th || t, sw, cwid, liveH, sumH, prof, showSum, sumPos, leftMode, scroll, AH, usedW, fixedH, ...o };
  }
}

/** 타일 크기별 글자: XL ≥170 · L ≥140 · M ≥110 · S ≥86 (두 줄) · XS (한 줄) */
export const tsize = (t) => t >= 170 ? 'XL' : t >= 140 ? 'L' : t >= 110 ? 'M' : t >= 86 ? 'S' : 'XS';
// [아이콘, 이름, 값, 때, 이름 위 간격, 값 위 간격, 안쪽 여백]
const TS = { XL: [40, 22, 19, 16, 10, 6, 12], L: [36, 19, 17, 15, 8, 5, 10], M: [30, 17, 15, 14, 5, 4, 8], S: [22, 15, 14, 13, 3, 2, 4], XS: [22, 14, 13, 13, 3, 2, 4] };

/** 한 칸 안의 크기들(CSS 변수로 내보냄). 진행 칸이 여럿이면 항목 하나가 쓰는 높이로 줄여 잡음. */
export function sizes(L) {
  const sz = tsize(L.t), [iz0, lz, vz, wz, ig0, vg, tp] = TS[sz];
  const tall = (L.th || L.t) / L.t; // 세로로 길어진 타일은 아이콘과 간격도 같이 키움
  const iz = Math.min(44, Math.round(iz0 * tall)), ig2 = Math.round(ig0 * tall * tall);
  const tr = L.t >= 110 ? 20 : 16;
  const gap = 8;
  const perH = (L.liveH - (L.k - 1) * gap) / L.k;
  const heroW = L.shape === 'side1' ? L.iw - L.sw - L.ig : L.shape === 'side' ? (L.leftMode === 'wide' ? L.sw - 240 - L.ig : L.sw) : L.cwid;
  const forced = L.shape === 'side' && L.leftMode === 'wide';
  const hero = L.shape !== 'strip' && (perH >= (L.th > L.t && L.k === 1 ? 110 : 150) || (forced && L.k === 1));
  const inline = !hero;
  const compact = perH < 72;
  const tz = inline ? (compact ? 24 : perH >= 90 ? 34 : L.sw < 200 ? 28 : 32) : Math.max(36, Math.min(56, Math.floor(heroW / 6.5), Math.floor(perH * .3)));
  // 사진·이름: 누구인지 한눈에(칸이 허락하는 만큼 크게)
  const pz = L.shape === 'side1' ? Math.max(112, Math.min(180, L.prof - 110, L.sw - 140))
    : L.shape === 'strip' ? (L.liveH >= 90 ? 80 : 64)
      : L.shape === 'side' ? (L.leftMode === 'wide' ? 72 : 64)
        : L.shape === 'stack' && L.n === 2 && L.prof >= 180 ? Math.min(200, L.prof - 44) : L.prof >= 180 ? Math.max(96, Math.min(160, L.prof - 100)) : Math.max(56, Math.min(128, L.prof - 8));
  const nz = pz >= 200 ? 44 : pz >= 120 ? 36 : pz >= 96 ? 32 : pz >= 72 ? 28 : 24;
  const hg = perH < 230 ? 8 : 16;
  const bigProf = L.shape === 'side1' || (L.shape === 'stack' && L.n === 1 && L.prof >= 180); // 2명 이상: 사진 왼쪽, 이름·D+ 오른쪽 // 사진 위·이름 아래(세로)
  return { sz, iz, lz, vz, wz, ig2, vg, tp, tr, tz, pz, nz, hg, bigProf, perH, heroW, hero, inline, compact, gap, lvs: L.liveH < 230, cmpct: L.sw < 200 && L.shape === 'strip' };
}
