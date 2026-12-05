# Rey, All The Jedi (SKY 014, swudb's 779 x 554 PNG): the deploy cost badge and its fold, the 7
# painted out, as a transparent PNG at twice the frame's scale. Run again on a sharper printing
# when there is one (its crop and outline below are Rey's pixels):
#
#   python -I tools/cut_deploy_badge.py <Rey's PNG from swudb.com/images/cards/SKY/014.png> public/templates/leader/deploy-badge.png
import sys
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
x0, y0, x1, y1 = 684, 413, 754, 507
crop = np.asarray(im.crop((x0, y0, x1, y1))).astype(float)
R, G, B = crop[..., 0], crop[..., 1], crop[..., 2]
gold = (R > 140) & (G > 90) & (G < 215) & (B < 120) & (R - B > 90)

# The 7: inside the badge's face, what isn't gold, grown by a pixel
h, w = gold.shape
face = np.zeros_like(gold)
face[444 - y0:491 - y0, 690 - x0:749 - x0] = True
# Anything on the face unlike its row's gold (the row's median), grown by 2 pixels: the 7's white,
# its dark edge and its soft gold-tinted rim
hole = np.zeros_like(face)
for y in range(h):
    cols = np.nonzero(face[y])[0]
    if not len(cols):
        continue
    med = np.median(crop[y, cols], axis=0)
    diff = np.sqrt(((crop[y, cols] - med) ** 2).sum(axis=1))
    hole[y, cols[diff > 18]] = True
for _ in range(2):
    grown = hole.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            grown |= np.roll(np.roll(hole, dy, 0), dx, 1)
    hole = grown & face
# Filled from the gold around it: along its row and its column, nearer pixels weighing more
filled = crop.copy()
for y, x in zip(*np.nonzero(hole)):
    acc, wsum = np.zeros(3), 0.0
    for dy, dx in ((0, -1), (0, 1), (-1, 0), (1, 0)):
        yy, xx, d = y, x, 0
        while 0 <= yy < h and 0 <= xx < w and hole[yy, xx]:
            yy += dy
            xx += dx
            d += 1
        if 0 <= yy < h and 0 <= xx < w and face[yy, xx]:
            acc += crop[yy, xx] / d
            wsum += 1 / d
    if wsum:
        filled[y, x] = acc / wsum
patched = Image.fromarray(filled.clip(0, 255).astype('uint8'))
# Smooth the patch alone a little, so no seam shows
soft = patched.filter(ImageFilter.GaussianBlur(1.2))
hole_img = Image.fromarray((hole * 255).astype('uint8')).filter(ImageFilter.GaussianBlur(1))
patched = Image.composite(soft, patched, hole_img)

# The outline: the fold (from the box's right edge) and the hexagon, drawn 8 times finer
scale = 8
poly = [(701, 415), (737, 430), (752, 440), (752, 494), (720, 506), (686, 494), (686, 440), (701, 437)]
mask = Image.new('L', (w * scale, h * scale), 0)
ImageDraw.Draw(mask).polygon([((px - x0) * scale, (py - y0) * scale) for px, py in poly], fill=255)

# Frame scale: 1000 / 779 across, 718 / 554 down; twice that
size = (round(w * 1000 / 779 * 2), round(h * 718 / 554 * 2))
rgb = patched.resize(size, Image.LANCZOS)
alpha = mask.resize(size, Image.LANCZOS)
rgb.putalpha(alpha)
rgb.save(out)
print(size, int(hole.sum()), 'pixels painted')
