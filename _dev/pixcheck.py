from PIL import Image
import sys


def cls(c):
    r, g, b = c
    s = max(c) - min(c)
    if b > r + 20 and b > 60 and g >= r:
        return '~'
    if s > 30 and g >= b and g > 70 and r > 50:
        return '.'
    if s > 25 and r >= g >= b and r > 120:
        return ','
    if 120 < (r + g + b) / 3 < 235 and s < 12:
        return '+'
    if (r + g + b) / 3 < 90:
        return ' '
    return '_'


def art(path, box, cols=70, rows=30):
    im = Image.open(path).convert("RGB")
    px = im.load()
    x0, y0, x1, y1 = box
    print("=" * 72)
    print(path)
    print("=" * 72)
    for ry in range(rows):
        yy = y0 + (y1 - y0) * ry // rows + (y1 - y0) // (2 * rows)
        line = ""
        for rx in range(cols):
            xx = x0 + (x1 - x0) * rx // cols + (x1 - x0) // (2 * cols)
            line += cls(px[xx, yy])
        print(line)


def brightness(path, box):
    im = Image.open(path).convert("RGB")
    px = im.load()
    x0, y0, x1, y1 = box
    tot = 0
    n = 0
    for y in range(y0, y1, 7):
        for x in range(x0, x1, 7):
            r, g, b = px[x, y]
            tot += (r + g + b) / 3
            n += 1
    return round(tot / n, 1)


ARTS = [
    ("_shots/k-seed1.png", "种子 1"),
    ("_shots/k-seed8888.png", "种子 8888"),
    ("_shots/k-demo.png", "发展 300 天"),
]

for path, label in ARTS:
    art(path, (430, 120, 1180, 800))

print()
print("brightness  day:", brightness("_shots/k-demo.png", (430, 120, 1180, 800)),
      " night:", brightness("_shots/k-night.png", (430, 120, 1180, 800)))
