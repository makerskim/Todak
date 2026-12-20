// 아기 사진: 휴대폰에서 가장 긴 변 약 400px, JPEG로 줄임. 80KB 이하가 될 때까지 화질을 한 단계씩 낮춤.
const MAX_SIDE = 400;
const LIMIT = 80 * 1024;
const QUALITIES = [0.85, 0.75, 0.65, 0.55, 0.45, 0.35, 0.25];

// 사진 방향(EXIF)을 반영해 읽음. 지원하지 않으면 <img>(요즘 브라우저는 방향을 자동 반영)로.
async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* <img>로 */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}

const toBlob = (canvas, q) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));

function b64Of(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** resizePhoto(file) -> {b64, blob}: b64는 서버로 보낼 글자(data: 머리 없음), blob은 미리보기용 */
export async function resizePhoto(file, { maxSide = MAX_SIDE, limit = LIMIT } = {}) {
  const src = await decode(file);
  const sw = src.width || src.naturalWidth, sh = src.height || src.naturalHeight;
  if (!sw || !sh) throw new Error('bad_photo');
  let scale = Math.min(1, maxSide / Math.max(sw, sh));
  for (let round = 0; round < 4; round++) {
    const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // 투명한 그림이 검게 나오지 않게
    ctx.drawImage(src, 0, 0, w, h);
    for (const q of QUALITIES) {
      const blob = await toBlob(canvas, q);
      if (blob && blob.size <= limit) {
        return { b64: b64Of(new Uint8Array(await blob.arrayBuffer())), blob };
      }
    }
    scale *= 0.8; // 화질을 가장 낮춰도 크면 크기를 줄여 다시
  }
  throw new Error('photo_too_big');
}
