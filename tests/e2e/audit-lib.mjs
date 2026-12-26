// 전체 점검 도구: 화면 하나를 사용자 눈으로 검사해 실패 목록을 돌려줌(시안 때 audit5.js의 검사를 옮김).
// 검사: 글자 12px 이상 · 글자 대비 4.5(큰 글자 3) · 누르는 곳 40px · 좌우 넘침 · 잘림 · 외톨이 줄 · 금지 문구.
// 화면에 열린 창이 있으면 맨 위 창만(뒤는 어두워져 있음), 없으면 화면 + 탭 줄. 알림이 떠 있으면 알림도 검사.

/** 움직임·글꼴이 끝나길 기다림(잠 자기 없이 상태로) */
export async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let quiet = 0;
    for (let i = 0; i < 60; i++) {
      await frames(); // 막 누른 뒤 아직 시작 안 한 움직임까지 기다림
      const run = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().iterations !== Infinity);
      if (!run.length) { if (++quiet > 2) break; continue; }
      quiet = 0;
      await Promise.all(run.map((a) => a.finished.catch(() => {})));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

/** 화면 하나 검사 → [{kind, sel, detail}] */
export async function auditView(page, view) {
  await settle(page);
  const fails = await page.evaluate(auditInPage);
  return fails.map((f) => ({ view, ...f }));
}

// 아래는 브라우저 안에서 실행됨(바깥 값을 쓰면 안 됨)
function auditInPage() {
  const out = [];
  const add = (kind, el, detail) => out.push({ kind, sel: pathOf(el), detail: String(detail) });
  const IW = window.innerWidth;

  const pathOf = (el) => {
    const parts = [];
    let e = el;
    for (let i = 0; e && e.nodeType === 1 && i < 4 && e !== document.body; i++, e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) s += '#' + e.id;
      const cls = [...e.classList].filter((c) => !/^(sel|on|off|show|hide|play)$/.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      const da = [...e.attributes].find((a) => /^data-(view|row|baby-row|member|card|item|tab|key-row)$/.test(a.name));
      if (da) s += `[${da.name}${da.value ? '=' + da.value.slice(0, 8) : ''}]`;
      parts.unshift(s);
      if (e.id === 'screen') break;
    }
    const t = (el.textContent || el.getAttribute?.('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 14);
    return parts.join(' > ') + (t ? ` "${t}"` : '');
  };

  // ── 검사 범위
  const sheets = [...document.querySelectorAll('.sheet:not(.closing)')];
  const roots = [];
  if (sheets.length) roots.push(sheets[sheets.length - 1]);
  else { const s = document.getElementById('screen'); if (s) roots.push(s); const t = document.getElementById('tabbar'); if (t && !t.hidden) roots.push(t); }
  for (const t of document.querySelectorAll('.toast:not(.hide)')) roots.push(t);
  const inScope = (e) => roots.some((r) => r === e || r.contains(e));
  const all = [];
  for (const r of roots) { all.push(r); all.push(...r.querySelectorAll('*')); }

  const visible = (e) => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    for (let a = e; a && a !== document.documentElement; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (c.display === 'none' || parseFloat(c.opacity) === 0) return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const isSvgPart = (e) => !!e.closest('svg') && e.tagName.toLowerCase() !== 'svg';
  const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());

  // ── 색 계산
  const parse = (c) => {
    const m = c.match(/[\d.]+/g);
    if (!m) return [0, 0, 0, 0];
    const v = m.map(Number);
    if (/color\(/.test(c)) return [v[0] * 255, v[1] * 255, v[2] * 255, v[3] === undefined ? 1 : v[3]];
    return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]];
  };
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3]);
    if (a === 0) return [0, 0, 0, 0];
    return [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a);
  };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  // 뒤 색: 글자 요소에서 위로 올라가며 반투명 배경을 겹침. 그림·그라데이션을 만나면 null(알 수 없음)
  const backdrop = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage !== 'none') return null;
      const c = parse(cs.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] >= 0.999) break;
    }
    let acc = [255, 255, 255, 1];
    const root = parse(getComputedStyle(document.documentElement).backgroundColor);
    if (root[3] > 0) acc = over(root, acc);
    const body = parse(getComputedStyle(document.body).backgroundColor);
    if (body[3] > 0) acc = over(body, acc);
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  };
  const effOpacity = (el) => { let o = 1; for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; };
  const disabled = (e) => !!e.closest('.off, [disabled], [aria-disabled="true"]');

  // ── 1) 글자 크기 · 2) 대비
  const checkText = (e, fs, color, bold, label) => {
    if (fs < 11.95) add('글자작음', e, `${fs.toFixed(1)}px ${label}`);
    // 시간 바퀴에서 선택 안 된 숫자는 시안대로 점점 흐려지는 그림이라 대비 검사에서 뺌(고른 숫자는 검사)
    if (disabled(e) || e.closest('.scrim') || e.matches('.wheel .w8:not(.on)')) return;
    let bg = backdrop(e);
    // 고르기 칸의 고른 칸: 글자 뒤 판은 칸 틀의 ::before(움직이는 판)
    const segBox = e.closest('.seg');
    if (segBox && e.closest('.sel')) { const b = parse(getComputedStyle(segBox, '::before').backgroundColor); if (b[3] > 0) bg = over(b, backdrop(segBox) || [255, 255, 255, 1]); }
    if (!bg) return;
    const fg = parse(color);
    fg[3] *= effOpacity(e);
    const col = over(fg, bg);
    const L1 = lum(col), L2 = lum(bg);
    const cr = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const big = fs >= 24 || (fs >= 18.66 && bold);
    if (cr < (big ? 3 : 4.5) - 0.005) add('대비', e, `${cr.toFixed(2)}:1 (${big ? '큰 글자 3' : '4.5'}) ${label}`);
  };
  for (const e of all) {
    if (e.tagName.toLowerCase() === 'svg' || isSvgPart(e)) {
      if (e.tagName.toLowerCase() !== 'text' && e.tagName.toLowerCase() !== 'tspan') continue;
      if (!visible(e) || !(e.textContent || '').trim()) continue;
      const svg = e.ownerSVGElement;
      const sc = svg.getBoundingClientRect().width / (svg.viewBox.baseVal.width || svg.getBoundingClientRect().width);
      const cs = getComputedStyle(e);
      const fs = parseFloat(cs.fontSize) * sc;
      checkText(e, fs, cs.fill && cs.fill !== 'none' ? cs.fill : cs.color, +cs.fontWeight >= 700, `svg "${e.textContent.trim().slice(0, 8)}"`);
      continue;
    }
    if (!ownText(e) || !visible(e)) continue;
    if (['script', 'style', 'option'].includes(e.tagName.toLowerCase())) continue;
    const cs = getComputedStyle(e);
    checkText(e, parseFloat(cs.fontSize), cs.color, +cs.fontWeight >= 700, `"${e.textContent.trim().slice(0, 8)}"`);
  }
  for (const e of all) { // 입력 칸 안 글자·안내 글자
    if (!['input', 'textarea'].includes(e.tagName.toLowerCase()) || !visible(e)) continue;
    const cs = getComputedStyle(e);
    if (parseFloat(cs.fontSize) < 11.95) add('글자작음', e, `${cs.fontSize} 입력`);
  }

  // ── 3) 누르는 곳 40px
  const TAP = 'button, a[href], input:not([type=hidden]):not([type=file]), select, textarea, [role=button], [role=tab], [tabindex="0"], .tap, .it .fg';
  const seen = new Set();
  for (const e of all) {
    if (!e.matches(TAP) || seen.has(e) || !visible(e) || getComputedStyle(e).pointerEvents === 'none') continue;
    seen.add(e);
    const r = e.getBoundingClientRect();
    if (r.width < 39.5 || r.height < 39.5) add('누름작음', e, `${r.width.toFixed(1)}x${r.height.toFixed(1)}`);
  }

  // ── 4) 좌우 넘침
  const de = document.documentElement;
  if (de.scrollWidth > IW || document.body.scrollWidth > IW) add('좌우스크롤', document.body, `문서 ${de.scrollWidth}/${document.body.scrollWidth} > 창 ${IW}`);
  for (const r of roots) if (r.scrollWidth > r.clientWidth + 1 && getComputedStyle(r).overflowX === 'visible' && r.clientWidth) add('좌우스크롤', r, `${r.scrollWidth} > ${r.clientWidth}`);
  for (const e of all) {
    if (!visible(e) || e.closest('.closing') || (e.closest('.it.swiped') && e.closest('.fg'))) continue; // 밀려 열린 줄은 일부러 옆으로 밀림
    const r = e.getBoundingClientRect();
    if (r.right > IW + 1 || r.left < -1) add('창밖', e, `left ${r.left.toFixed(1)} right ${r.right.toFixed(1)} (창 ${IW})`);
  }

  // ── 5) 잘림: 안 보이게 가리는 상자(overflow hidden)가 안의 글자·내용을 자름. 말줄임(text-overflow)과 굴러가는 상자는 제외
  const clips = (cs) => /hidden|clip/.test(cs.overflowX) || /hidden|clip/.test(cs.overflowY);
  for (const e of all) {
    if (!visible(e) || isSvgPart(e) || e.tagName.toLowerCase() === 'svg') continue;
    const cs = getComputedStyle(e);
    if (!clips(cs) || cs.textOverflow === 'ellipsis' || /^(input|textarea)$/.test(e.tagName.toLowerCase())) continue; // 입력 칸은 긴 글이 안에서 밀려 보임
    const xh = /hidden|clip/.test(cs.overflowX), yh = /hidden|clip/.test(cs.overflowY);
    if (xh && e.scrollWidth > e.clientWidth + 1 && e.clientWidth) add('잘림', e, `가로 ${e.scrollWidth} > ${e.clientWidth}`);
    if (yh && e.scrollHeight > e.clientHeight + 1 && e.clientHeight) add('잘림', e, `세로 ${e.scrollHeight} > ${e.clientHeight}`);
  }
  // 글자 하나하나가 가리는 조상 상자 밖으로 나갔는지(굴러가는 상자 안은 제외)
  const ellip = (e) => { for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).textOverflow === 'ellipsis') return true; return false; };
  for (const e of all) {
    if (!ownText(e) || !visible(e) || isSvgPart(e) || ellip(e)) continue;
    const rg = document.createRange(); rg.selectNodeContents(e);
    const tr = rg.getBoundingClientRect();
    for (let a = e.parentElement; a && inScope(a); a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (!clips(cs) || /auto|scroll/.test(cs.overflowY + cs.overflowX)) continue;
      const ar = a.getBoundingClientRect();
      if (tr.right > ar.right + 1 || tr.left < ar.left - 1 || tr.bottom > ar.bottom + 1 || tr.top < ar.top - 1) {
        // 밀어서 열리는 줄(.fg 가 옆으로 밀림)과 아직 올라오는 중인 것은 제외
        if (e.closest('.it.swiped') && e.closest('.fg')) continue;
        add('잘림', e, `글자가 ${a.className || a.tagName} 밖으로 (${tr.left.toFixed(0)}~${tr.right.toFixed(0)} / ${ar.left.toFixed(0)}~${ar.right.toFixed(0)})`);
        break;
      }
    }
  }

  // ── 6) 외톨이 줄(마지막 줄이 한 글자). 사용자가 쓴 글(메모)과 글 상자는 제외
  const lines = (el) => {
    const tops = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (n.parentElement.closest('svg')) continue;
      for (let i = 0; i < n.length; i++) {
        if (!n.data[i].trim()) continue;
        const rg = document.createRange(); rg.setStart(n, i); rg.setEnd(n, i + 1);
        const rc = rg.getClientRects()[0];
        if (!rc) continue;
        let L = tops.find((t) => rc.top < t.b - 2 && rc.bottom > t.y + 2);
        if (!L) { L = { y: rc.top, b: rc.bottom, c: 0 }; tops.push(L); }
        L.y = Math.min(L.y, rc.top); L.b = Math.max(L.b, rc.bottom); L.c++;
      }
    }
    return tops.sort((a, b) => a.y - b.y);
  };
  for (const e of all) {
    if (!ownText(e) || !visible(e) || isSvgPart(e) || e.closest('.ni, textarea, [data-user], .wheel')) continue;
    const L = lines(e);
    if (L.length < 2) continue;
    const br = e.querySelectorAll('br').length;
    if (L.length <= br + 1) continue;
    const last = L[L.length - 1];
    if (last.c <= 1) add('외톨이줄', e, `${L.length}줄, 마지막 줄 ${last.c}자`);
  }

  // ── 7) 금지 문구: ~요 · ~했어요 · ~하기, 그리고 null/undefined/NaN
  const OKYO = new Set(['필요', '중요', '주요', '수요', '개요', '요구', '요', '기록할까요']); // 기록할까요 = 시리가 소리로 묻는 말
  const OKHAGI = new Set(['말하기', '초대하기']); // 아이폰 단축어 동작의 실제 이름 "텍스트 말하기", 사용자가 정한 단추 이름 "초대하기"만
  const texts = [];
  for (const r of roots) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const p = n.parentElement;
      if (!p || p.closest('script,style,textarea,[data-user],.ni p,.ml2') || !n.textContent.trim() || !visible(p)) continue;
      texts.push([p, n.textContent]);
    }
    for (const e of r.querySelectorAll('input[placeholder],textarea[placeholder]')) if (visible(e)) texts.push([e, e.getAttribute('placeholder')]);
  }
  for (const [el, t] of texts) {
    for (const word of t.split(/[\s·,.!?()~:;/\-–]+/).filter(Boolean)) {
      if ((/요$/.test(word) && !OKYO.has(word)) || (/하기$/.test(word) && !OKHAGI.has(word))) add('문구', el, `"${word}"`);
      if (/^(null|undefined|NaN|\[object)/.test(word)) add('문구', el, `"${word}"`);
    }
  }
  return out;
}

/** 실패 목록을 한 줄씩 보기 좋게 */
export function fmt(fails) {
  const groups = new Map();
  for (const f of fails) {
    const key = `${f.view}|${f.kind}|${f.sel.replace(/ "[^"]*"$/, '')}`;
    const g = groups.get(key);
    if (g) g.n++; else groups.set(key, { f, n: 1 });
  }
  return [...groups.values()].map(({ f, n }) => `[${f.view}] ${f.kind} ${f.sel} → ${f.detail}${n > 1 ? ` (같은 자리 ${n}곳)` : ''}`);
}

/**
 * 배치 검사(실기기 다듬기): 글자가 자기 칸 밖으로 넘치거나 잘림(한 줄 글자·값·입력 칸), 글자끼리 겹침,
 * 맨 아래까지 내렸을 때 탭 줄 뒤에 가려진 내용, 나란한 두 버튼 어긋남, 좌우 스크롤. → [{view, kind, sel, detail}]
 */
export async function layoutView(page, view) {
  await settle(page);
  const fails = await page.evaluate(layoutInPage);
  return fails.map((f) => ({ view, ...f }));
}

// 브라우저 안에서 실행됨
async function layoutInPage() {
  const out = [];
  const pathOf = (el) => {
    const parts = [];
    let e = el;
    for (let i = 0; e && e.nodeType === 1 && i < 3 && e !== document.body; i++, e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      const cls = [...e.classList].filter((c) => !/^(sel|on|off|show|hide|play)$/.test(c)).slice(0, 2);
      if (cls.length) s += '.' + cls.join('.');
      parts.unshift(s);
    }
    const t = (el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 16);
    return parts.join(' > ') + (t ? ` "${t}"` : '');
  };
  const add = (kind, el, detail) => out.push({ kind, sel: pathOf(el), detail: String(detail) });
  const visible = (e) => {
    for (let a = e; a && a !== document.documentElement; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (c.display === 'none' || c.visibility === 'hidden' || parseFloat(c.opacity) === 0) return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const sheets = [...document.querySelectorAll('.sheet:not(.closing)')];
  const tab = document.getElementById('tabbar');
  const roots = [];
  if (sheets.length) roots.push(sheets[sheets.length - 1]);
  else { const s = document.getElementById('screen'); if (s) roots.push(s); if (tab && !tab.hidden) roots.push(tab); }
  for (const t of document.querySelectorAll('.toast:not(.hide)')) roots.push(t);
  const skip = (e) => !!e.closest('.wheel, .ruler, script, style, .it.swiped .fg, .it.dragging, [data-user]');

  // 1) 넘침·잘림: 한 줄 글자(줄바꿈 없음)가 칸보다 넓음. 말줄임은 숫자가 든 짧은 값(시각·양)이 잘릴 때만
  const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  for (const r of roots) {
    for (const e of [r, ...r.querySelectorAll('*')]) {
      if (skip(e) || !visible(e) || e.closest('svg')) continue;
      const cs = getComputedStyle(e);
      const tag = e.tagName.toLowerCase();
      if (tag === 'input' && !/^(file|hidden|checkbox|radio)$/.test(e.type)) {
        if (e.value && e.scrollWidth > e.clientWidth + 1) add('값잘림', e, `입력 칸 ${e.scrollWidth} > ${e.clientWidth}`);
        continue;
      }
      if (!ownText(e) || cs.display === 'inline' || !/nowrap|pre/.test(cs.whiteSpace)) continue;
      const txt = e.textContent.trim();
      if (cs.textOverflow === 'ellipsis') {
        // 숫자가 든 짧은 값(시각·양), 그리고 짧은 이름(예: "김시영"이 "김..."으로)은 잘리면 안 됨
        if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && ((/\d/.test(txt) && txt.length <= 14) || txt.length <= 6 || e.matches('.nm'))) add('값잘림', e, `말줄임 ${e.scrollWidth} > ${e.clientWidth}`);
        continue;
      }
      // 자기 글자(직접 든 글자)가 안쪽 칸(여백 제외) 밖으로 나감
      const er = e.getBoundingClientRect();
      const inL = er.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft), inR = er.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      let l = Infinity, r = -Infinity;
      for (const n of e.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const rc of rg.getClientRects()) { l = Math.min(l, rc.left); r = Math.max(r, rc.right); }
      }
      if (r > inR + 1 || l < inL - 1) add('넘침', e, `글자 ${l.toFixed(0)}~${r.toFixed(0)} / 칸 ${inL.toFixed(0)}~${inR.toFixed(0)}`);
    }
  }

  // 안에서 넘기는 칸(목록) 밖으로 나간 부분은 보이지 않으므로 그 칸까지만 잼
  const inView = (el, rc) => { let t = rc.top, b = rc.bottom; for (let a = el; a && a !== document.body; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowY)) { const x = a.getBoundingClientRect(); t = Math.max(t, x.top); b = Math.min(b, x.bottom); } return { left: rc.left, right: rc.right, width: rc.width, top: t, bottom: b, height: b - t }; };
  // 2) 겹침: 보이는 글자 줄 상자끼리(같은 범위 안에서만). 위아래 2px·좌우 1px은 여유
  const boxes = [];
  roots.forEach((r, ri) => {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const p = n.parentElement;
      if (!p || !n.textContent.trim() || skip(p) || p.closest('svg') || !visible(p)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const r0 of rg.getClientRects()) { const rc = inView(p, r0); if (rc.width > 1 && rc.height > 1) boxes.push({ ri, el: p, n, l: rc.left + 1, r: rc.right - 1, t: rc.top + 2, b: rc.bottom - 2 }); }
    }
    for (const t of r.querySelectorAll('svg text')) {
      if (!visible(t) || !t.textContent.trim()) continue;
      const rc = t.getBoundingClientRect();
      boxes.push({ ri, el: t, n: t, l: rc.left + 1, r: rc.right - 1, t: rc.top + 2, b: rc.bottom - 2 });
    }
  });
  const seen = new Set();
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.ri !== b.ri || a.n === b.n) continue;
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), hh = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (w > 1 && hh > 1) {
      const key = pathOf(a.el) + '|' + pathOf(b.el);
      if (seen.has(key)) continue;
      seen.add(key);
      add('겹침', a.el, `"${(b.n.textContent || '').trim().slice(0, 12)}" 와 ${w.toFixed(0)}x${hh.toFixed(0)}px`);
    }
  }

  // 2-1) 누르는 것(버튼)이 다른 글자 위에 겹침: 예) 넓은 화면 홈의 [수정]이 "36.8도" 위에 놓임
  roots.forEach((r, ri) => {
    for (const b of r.querySelectorAll('button, [role=button]')) {
      if (skip(b) || !visible(b) || b.closest('svg')) continue;
      const br = inView(b, b.getBoundingClientRect());
      for (const x of boxes) {
        if (x.ri !== ri || b.contains(x.el) || x.el.contains(b)) continue;
        if (!b.closest('.redit .foot') !== !x.el.closest('.redit .foot')) continue; // 창 아래 고정된 [저장] 밑으로 줄이 밀려 들어감(뒤가 안 비침)
        const w = Math.min(x.r, br.right - 1) - Math.max(x.l, br.left + 1), hh = Math.min(x.b, br.bottom - 2) - Math.max(x.t, br.top + 2);
        if (w > 1 && hh > 1) { add('겹침', b, `버튼이 "${(x.n.textContent || '').trim().slice(0, 12)}" 글자 위 ${w.toFixed(0)}x${hh.toFixed(0)}px`); break; }
      }
    }
  });

  // 2-2) 잘림: 글자 줄이 자기를 감싼 칸(overflow hidden·clip)의 밖으로 나가 안 보임. 예) 진행 칸 위쪽 "체온 18:23"이 잘림
  //      말줄임·줄 수 제한처럼 안쪽 칸이 이미 자른 부분은 빼고(보이는 부분만 바깥 칸과 비교)
  const clipSeen = new Set();
  for (const x of boxes) {
    if (x.el.closest('svg')) continue;
    let b = { l: x.l, r: x.r, t: x.t, b: x.b };
    for (let a = x.el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const c = getComputedStyle(a);
      const stop = roots.includes(a);
      const clips = /hidden|clip/.test(c.overflowX + c.overflowY) && !/auto|scroll/.test(c.overflowX + c.overflowY);
      if (clips) {
        const ar = a.getBoundingClientRect();
        const out = Math.max(ar.top - b.t, b.b - ar.bottom, ar.left - b.l, b.r - ar.right);
        if (a !== x.el && out > 2) {
          const key = pathOf(x.el);
          if (!clipSeen.has(key)) { clipSeen.add(key); add('잘림', x.el, `칸 밖 ${out.toFixed(0)}px (${pathOf(a).replace(/ "[^"]*"$/, '')})`); }
          break;
        }
        b = { l: Math.max(b.l, ar.left), r: Math.min(b.r, ar.right), t: Math.max(b.t, ar.top), b: Math.min(b.b, ar.bottom) };
        if (b.r <= b.l || b.b <= b.t) break; // 안쪽 칸이 다 가림
      }
      if (stop) break;
    }
  }

  // 2-3) 늘어남: 넓은 화면에서 타일·합계 칸이 지나치게 커짐(타일 한 변 200px, 합계 칸 높이 200px 넘음)
  for (const r of roots) {
    for (const e of r.querySelectorAll('.tl8')) if (visible(e) && e.getBoundingClientRect().width > 200.5) { add('늘어남', e, `타일 ${e.getBoundingClientRect().width.toFixed(0)}px`); break; }
    for (const e of r.querySelectorAll('.sm3 > div')) if (visible(e) && e.getBoundingClientRect().height > 200.5) { add('늘어남', e, `합계 칸 높이 ${e.getBoundingClientRect().height.toFixed(0)}px`); break; }
  }

  // 3) 탭 줄 뒤: 맨 아래까지 내렸을 때 화면 내용의 끝이 탭 줄 위에 있어야 함
  if (!sheets.length && tab && !tab.hidden) {
    const y0 = scrollY;
    scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const top = tab.getBoundingClientRect().top;
    let worst = null;
    // 보이는 내용만: 글자, 누르는 것·입력·그림, 배경·테두리·그림자가 있는 상자(카드). 바깥 틀(.view, .pg)의 여백은 제외
    const content = (e) => {
      if (ownText(e) || /^(button|input|textarea|select|img|svg|canvas|a)$/.test(e.tagName.toLowerCase())) return true;
      const c = getComputedStyle(e);
      return !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) || c.boxShadow !== 'none' || parseFloat(c.borderBottomWidth) > 0;
    };
    for (const e of document.getElementById('screen').querySelectorAll('*')) {
      if (!visible(e) || e.closest('svg') && e.tagName.toLowerCase() !== 'svg' || !content(e)) continue;
      let fixed = false, b = e.getBoundingClientRect().bottom;
      for (let a = e; a && a.id !== 'screen'; a = a.parentElement) {
        const c = getComputedStyle(a);
        if (c.position === 'fixed') { fixed = true; break; }
        if (a !== e && /auto|scroll/.test(c.overflowY)) b = Math.min(b, a.getBoundingClientRect().bottom); // 안에서 따로 밀리는 칸(태블릿 오늘 목록)은 칸의 끝까지만
      }
      if (fixed) continue;
      if (b > top + 0.5 && (!worst || b > worst.b)) worst = { e, b };
    }
    if (worst) add('탭뒤가림', worst.e, `내용 끝 ${worst.b.toFixed(0)} > 탭 줄 ${top.toFixed(0)}`);
    scrollTo(0, y0);
  }

  // 4) 나란한 두 버튼(.row2): 같은 줄이면 위·아래 끝이 같아야 함(예: [건너뛰기][저장]이 8px 어긋남)
  for (const r of roots) {
    for (const row of r.querySelectorAll('.row2')) {
      if (!visible(row)) continue;
      const kids = [...row.children].filter(visible).map((e) => ({ e, b: e.getBoundingClientRect() }));
      for (let i = 1; i < kids.length; i++) {
        const a = kids[0].b, b = kids[i].b;
        if (Math.abs(a.top - b.top) > 3 && a.left !== b.left && Math.abs(a.top - b.top) < a.height) add('어긋남', kids[i].e, `위 ${a.top.toFixed(0)} / ${b.top.toFixed(0)}, 높이 ${a.height.toFixed(0)} / ${b.height.toFixed(0)}`);
        else if (Math.abs(a.top - b.top) <= 3 && Math.abs(a.height - b.height) > 2) add('어긋남', kids[i].e, `높이 ${a.height.toFixed(0)} / ${b.height.toFixed(0)}`);
      }
    }
  }

  // 5) 좌우 스크롤
  const de = document.documentElement;
  if (de.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth) add('좌우스크롤', document.body, `${de.scrollWidth} > ${innerWidth}`);
  return out;
}
