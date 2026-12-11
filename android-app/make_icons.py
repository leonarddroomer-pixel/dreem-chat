# v53: dreem launcher + notification icons from ../icon-512.png (run in the cloud build after `npx cap add android`).
import os
from PIL import Image
SRC = os.path.join(os.path.dirname(__file__), "..", "icon-512.png")
RES = os.path.join(os.path.dirname(__file__), "android", "app", "src", "main", "res")
src = Image.open(SRC).convert("RGBA")
dens = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
for d, k in dens.items():
    folder = os.path.join(RES, "mipmap-" + d); os.makedirs(folder, exist_ok=True)
    s = round(48 * k)  # legacy launcher icon
    src.resize((s, s), Image.LANCZOS).save(os.path.join(folder, "ic_launcher.png"))
    src.resize((s, s), Image.LANCZOS).save(os.path.join(folder, "ic_launcher_round.png"))
    f = round(108 * k)  # adaptive foreground: icon in the middle 66 %
    fg = Image.new("RGBA", (f, f), (0, 0, 0, 0)); inner = round(f * 0.66)
    fg.paste(src.resize((inner, inner), Image.LANCZOS), ((f - inner) // 2, (f - inner) // 2))
    fg.save(os.path.join(folder, "ic_launcher_foreground.png"))
    # small notification icon: the white chat bubble only, as a white silhouette
    n = round(24 * k)
    px = src.resize((256, 256), Image.LANCZOS).load()
    mono = Image.new("RGBA", (256, 256), (0, 0, 0, 0)); mp = mono.load()
    for y in range(256):
        for x in range(256):
            r, g, b, a = px[x, y]
            if a > 128 and r > 200 and g > 200 and b > 200: mp[x, y] = (255, 255, 255, 255)
    dfolder = os.path.join(RES, "drawable-" + d); os.makedirs(dfolder, exist_ok=True)
    mono.resize((n, n), Image.LANCZOS).save(os.path.join(dfolder, "ic_stat_dreem.png"))
# adaptive icon background colour = dreem green
vals = os.path.join(RES, "values"); os.makedirs(vals, exist_ok=True)
open(os.path.join(vals, "ic_launcher_background.xml"), "w").write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1F5F3A</color>\n</resources>\n')
print("icons done")
