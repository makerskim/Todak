// 통계 시험용 기록 넣기: 오늘을 포함한 days일 동안 아기마다 하루 분유 6번(날마다 2ml씩 늘어남) + 수면 + 기저귀.
import { addRecs } from './helpers.mjs';

const DAY = 86400e3, MIN = 60e3, OFF = 9 * 3600e3;
const dayStartMs = (ms) => Math.floor((ms + OFF) / DAY) * DAY - OFF;

/** 하루치 기록 모양. i = 0(가장 오래된 날) … days-1(오늘). base = 그 아기의 첫날 1회 분유량 */
export function dayRecs(babyId, day0, i, base) {
  const at = (h, m = 0) => day0 + h * 60 * MIN + m * MIN;
  const ml = base + 2 * i;
  const out = [];
  for (const h of [2, 6, 10, 14, 18, 21]) out.push({ babyId, item: '분유', start: at(h), end: at(h, 15), ml });
  out.push({ babyId, item: '수면', start: at(0, 30), end: at(5, 30 + (i % 4) * 10) }); // 밤잠(새벽)
  out.push({ babyId, item: '수면', start: at(13), end: at(14, 30) }); // 낮잠
  out.push({ babyId, item: '수면', start: at(19, 10), end: at(21, 30) }); // 밤잠(저녁)
  for (const h of [6, 10, 15, 20]) out.push({ babyId, item: '소변', start: at(h) });
  for (const h of [9, 17]) out.push({ babyId, item: '대변', start: at(h), poo: '노랑/보통' });
  return out;
}

/** now 가 속한 날부터 거꾸로 days일. babies: 저장된 아기들. 서버에 200개씩 묶어 보냄. 넣은 기록을 모두 돌려줌. */
export async function seedDays(srv, k, babies, { days = 60, now }) {
  const today = dayStartMs(now);
  const all = [];
  for (let i = 0; i < days; i++) {
    const day0 = today - (days - 1 - i) * DAY;
    babies.forEach((b, j) => all.push(...dayRecs(b.id, day0, i, 100 - j * 10)));
  }
  const out = [];
  for (let n = 0; n < all.length; n += 250) out.push(...await addRecs(srv, k, all.slice(n, n + 250)));
  return out;
}
