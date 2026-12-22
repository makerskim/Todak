// 아기 저장 · 사진(드라이브) · 사진 읽기.

const BABY_COLORS = ['#3366E6', '#E86A32', '#1F9D6B', '#C2458A', '#8A6A3D'];
const PHOTO_FOLDER = '아기 기록 사진';
const PHOTO_MAX_BYTES = 300 * 1024;

function newBabyId_() {
  return 'b' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
}

function photoFolder_() {
  const it = DriveApp.getFoldersByName(PHOTO_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTO_FOLDER);
}

// base64(또는 data: 주소)를 바이트로. 너무 크거나 깨졌으면 {err}.
function decodePhoto_(photo) {
  const b64 = String(photo).replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  if (b64.length > Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4) return { err: 'photo_too_big' };
  let bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    return { err: 'bad_photo' };
  }
  if (!bytes || bytes.length === 0) return { err: 'bad_photo' };
  if (bytes.length > PHOTO_MAX_BYTES) return { err: 'photo_too_big' };
  return { bytes: bytes };
}

// 새 파일을 만든 뒤 같은 이름의 이전 파일을 휴지통으로: 아기당 살아 있는 파일은 하나.
function storePhoto_(babyId, bytes) {
  const folder = photoFolder_();
  const name = babyId + '.jpg';
  const file = folder.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
  const it = folder.getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (f.getId() !== file.getId()) f.setTrashed(true);
  }
  return file.getId();
}

function validBaby_(b, old) {
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 20) return { err: 'bad_name' };
  if (b.sex !== '남아' && b.sex !== '여아') return { err: 'bad_sex' };
  if (typeof b.birth !== 'number' || !isFinite(b.birth)) return { err: 'bad_birth' };
  if (BABY_COLORS.indexOf(b.color) < 0) return { err: 'bad_color' };
  const order = typeof b.order === 'number' && isFinite(b.order) ? b.order : (old ? old.order : readAll('아기').length);
  const hidden = typeof b.hidden === 'boolean' ? b.hidden : (old ? old.hidden : false);
  return { name: name, sex: b.sex, birth: b.birth, color: b.color, order: order, hidden: hidden };
}

// 아기 저장(새로 만들기·고치기). {ok, baby} 또는 {ok:false, err}.
function saveBaby(member, baby, photoB64) {
  if (!baby || typeof baby !== 'object') return { ok: false, err: 'bad_request' };
  const hasPhoto = photoB64 !== undefined && photoB64 !== null && photoB64 !== '';
  let decoded = null;
  if (hasPhoto) {
    decoded = decodePhoto_(photoB64);
    if (decoded.err) return { ok: false, err: decoded.err };
  }
  return withLock_(function () {
    let old = null;
    if (baby.id !== undefined && baby.id !== null && baby.id !== '') {
      const f = findRow('아기', 'id', baby.id);
      if (!f) return { ok: false, err: 'not_found' };
      old = babyFromRow(f.obj);
    }
    const v = validBaby_(baby, old);
    if (v.err) return { ok: false, err: v.err };
    const id = old ? old.id : newBabyId_();
    const row = { id: id, 이름: v.name, 성별: v.sex, 태어난날: v.birth, 색: v.color, 순서: v.order, 숨김: v.hidden };
    if (decoded) row['사진파일id'] = storePhoto_(id, decoded.bytes);
    upsert('아기', row, 'id');
    return { ok: true, baby: babyFromRow(findRow('아기', 'id', id).obj) };
  });
}

// 아기에게 연결된 사진 파일만 읽는다(다른 드라이브 파일은 not_found).
function photo(photoId) {
  if (typeof photoId !== 'string' || !photoId) return { ok: false, err: 'not_found' };
  const linked = readAll('아기').some(function (r) { return String(r['사진파일id']) === photoId; });
  if (!linked) return { ok: false, err: 'not_found' };
  try {
    const file = DriveApp.getFileById(photoId);
    if (file.isTrashed()) return { ok: false, err: 'not_found' };
    return { ok: true, data: Utilities.base64Encode(file.getBlob().getBytes()) };
  } catch (e) {
    return { ok: false, err: 'not_found' };
  }
}
