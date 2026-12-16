# iOS app icon (1024 px, no transparency – Apple rejects alpha) from ../icon-512.png, dreem green behind it.
import os, json
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__))
src = Image.open(os.path.join(here, "..", "icon-512.png")).convert("RGBA").resize((1024, 1024), Image.LANCZOS)
bg = Image.new("RGB", (1024, 1024), (31, 95, 58)); bg.paste(src, (0, 0), src)
d = os.path.join(here, "ios", "App", "App", "Assets.xcassets", "AppIcon.appiconset")
os.makedirs(d, exist_ok=True)
for f in os.listdir(d):
    if f.endswith(".png"): os.remove(os.path.join(d, f))
bg.save(os.path.join(d, "AppIcon-1024.png"))
json.dump({"images": [{"filename": "AppIcon-1024.png", "idiom": "universal", "platform": "ios", "size": "1024x1024"}],
           "info": {"author": "xcode", "version": 1}}, open(os.path.join(d, "Contents.json"), "w"), indent=2)
print("icon written", d)
