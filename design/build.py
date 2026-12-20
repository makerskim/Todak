"""시안.src.html에 쓰인 글자만 골라 담아(서브셋) 글꼴이 들어 있는 HTML 하나로 만든다.
글꼴: 프리텐다드 하나(굵기 가변). SIL Open Font License 1.1.
결과: ../docs/화면시안.html"""
import base64, io, pathlib
from fontTools import subset
from fontTools.ttLib import TTFont

here = pathlib.Path(__file__).parent
src = (here / "시안.src.html").read_text(encoding="utf-8")
chars = set(src) | set("0123456789:+-–%ml.,()!?\"' ")
text = "".join(sorted(c for c in chars if c >= " "))

# (글꼴 이름, 파일, 굵기 범위)
fonts = [
    ("Pretendard", "PretendardVariable.woff2", "100 900"),
]
faces = []
for family, file, weight in fonts:
    font = TTFont(here / "fonts" / file)
    opts = subset.Options()
    opts.flavor = "woff2"
    opts.layout_features = ["*"]
    sub = subset.Subsetter(opts)
    sub.populate(text=text)
    sub.subset(font)  # 가변 글꼴의 굵기 축은 그대로 남는다
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode()
    faces.append(
        f'@font-face{{font-family:"{family}";font-weight:{weight};font-style:normal;font-display:block;'
        f'src:url(data:font/woff2;base64,{b64}) format("woff2")}}'
    )
    print(family, len(buf.getvalue()) // 1024, "KB")
# 사진: design/photos/login.jpg (로그인 화면 위쪽)만 줄여 넣는다. 아기 사진은 넣지 않음(빈 그림)
from PIL import Image
rules = []
for key, size in [("login", 900)]:
    f = here / "photos" / f"{key}.jpg"
    if not f.exists():
        continue
    im = Image.open(f).convert("RGB")
    im.thumbnail((size, size * 2))
    if key != "login":  # 아기 사진은 가운데를 정사각형으로
        w, h = im.size; m = min(w, h)
        im = im.crop(((w - m) // 2, (h - m) // 3, (w - m) // 2 + m, (h - m) // 3 + m)).resize((size, size))
    b = io.BytesIO(); im.save(b, "JPEG", quality=80, optimize=True, progressive=True)
    rules.append(f".ph-{key}{{background-image:url(data:image/jpeg;base64,{base64.b64encode(b.getvalue()).decode()})}}")
    print("photo", key, len(b.getvalue()) // 1024, "KB")
src = src.replace("/*PHOTOS*/", "\n".join(rules))
out = src.replace("/*FONTFACE*/", "/* 글꼴: Pretendard (SIL OFL 1.1), 쓰인 글자만 담음 */\n" + "\n".join(faces))
(here.parent / "docs" / "화면시안.html").write_text(out, encoding="utf-8")
print("chars", len(text))
