// 수유 끝나면 수면 자동 시작(설정 → 기록 → "수유 뒤 수면"). 이 기기에만 저장(bl.autosleep).
const KEY = 'bl.autosleep';
export const FEEDS = ['분유', '모유', '유축수유'];
export const autoSleepOn = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };
export const setAutoSleep = (on) => { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch (e) { /* 저장 못 함 */ } };

/**
 * 지난 기록 채우기: 아기마다 수유와 수유 사이 빈 시간을 수면으로. 이미 수면·다른 시간 기록과 겹치면 건너뜀.
 * records: 기록 배열. 돌려줌: 넣을 수면 기록 [{babyId, item:'수면', start, end}]
 * minGap: 이보다 짧은 틈은 건너뜀, maxGap: 이보다 긴 틈은 기록이 빠진 것으로 보고 건너뜀.
 */
export function sleepGaps(records, { now = Date.now(), minGap = 10 * 60000, maxGap = 8 * 3600000, timed = (it) => ['분유', '모유', '수면', '유축수유', '유축'].includes(it) } = {}) {
  const out = [];
  const live = records.filter((r) => !r.deleted);
  const byBaby = new Map();
  live.forEach((r) => { if (!byBaby.has(r.babyId)) byBaby.set(r.babyId, []); byBaby.get(r.babyId).push(r); });
  for (const [babyId, rs] of byBaby) {
    const feeds = rs.filter((r) => FEEDS.includes(r.item) && typeof r.start === 'number').sort((a, b) => a.start - b.start);
    const busy = rs.filter((r) => timed(r.item) && typeof r.start === 'number').map((r) => [r.start, r.end ?? now]);
    for (let i = 0; i + 1 < feeds.length; i++) {
      const a = feeds[i].end ?? feeds[i].start, b = feeds[i + 1].start;
      if (b > now || b - a < minGap || b - a > maxGap) continue;
      if (busy.some(([s, e]) => s < b && e > a)) continue; // 겹치는 수면·수유가 있으면 그대로 둠
      out.push({ babyId, item: '수면', start: a, end: b });
    }
  }
  return out;
}
