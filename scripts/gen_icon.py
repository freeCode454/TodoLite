"""Generate the TodoLite app icon (run with: python scripts/gen_icon.py)."""
from PIL import Image, ImageDraw

S = 512
OUT = "src-tauri/icons"

# gradient background (indigo -> sky blue)
grad = Image.new("RGBA", (S, S))
gd = ImageDraw.Draw(grad)
for y in range(S):
    t = y / (S - 1)
    c = (
        int(79 + (56 - 79) * t),
        int(107 + (189 - 107) * t),
        int(245 + (248 - 245) * t),
        255,
    )
    gd.line([(0, y), (S, y)], fill=c)

mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=118, fill=255)
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
img.paste(grad, (0, 0), mask)

d = ImageDraw.Draw(img)
white = (255, 255, 255, 255)
soft = (255, 255, 255, 170)

# three checklist rows: dot + bar
rows = [(168, 0.72), (256, 0.92), (344, 0.58)]
for cy, ratio in rows:
    d.ellipse([116, cy - 20, 156, cy + 20], fill=white)
    x1 = 196
    x2 = int(x1 + 200 * ratio)
    d.rounded_rectangle([x1, cy - 14, x2, cy + 14], radius=14, fill=white)

img.save(f"{OUT}/icon.png")
img.resize((256, 256), Image.LANCZOS).save(f"{OUT}/128x128@2x.png")
img.resize((128, 128), Image.LANCZOS).save(f"{OUT}/128x128.png")
img.resize((32, 32), Image.LANCZOS).save(f"{OUT}/32x32.png")
img.save(
    f"{OUT}/icon.ico",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("icons written to", OUT)
