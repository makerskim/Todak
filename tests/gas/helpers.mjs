// 시험 도우미: 가짜 카카오 계정과 doPost 호출, 관리자 만들기.
export const KAKAO = {
  'code-mom': { id: 1001, nickname: '엄마' },
  'code-dad': { id: 1002, nickname: '아빠' },
  'code-gma': { id: 1003, nickname: '할머니' },
  'code-bob': { id: 1004, nickname: '이웃' },
};

export function post(gas, body) {
  const out = gas.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
  return { out, json: JSON.parse(out.getContent()) };
}

export function setKakaoKey(google, key = 'REST-KEY') {
  google.globals.PropertiesService.getScriptProperties().setProperty('KAKAO_REST_KEY', key);
}

// 가짜 카카오로 setup을 호출해 관리자 열쇠를 얻는다.
export function setupAdmin(google, gas, { code = 'code-mom', recordName = '우리 아기' } = {}) {
  setKakaoKey(google);
  const r = post(gas, { a: 'setup', code, redirect: 'https://x.test/cb', recordName }).json;
  if (!r.ok) throw new Error('setup 실패: ' + r.err);
  return { key: r.k, me: r.me };
}
