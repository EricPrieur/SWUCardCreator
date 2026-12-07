"""Clean the Villainy Leader Unit frames (the deployed side) after extraction.

The scans they were cut from leave a thin edge of the art's orange-brown around the tops of the
Power and HP boxes, along the bar between them, and a copper line on the top bar's upper edge (the
user, 2026-12-07: "Villainy frame has cutting issues mainly around the stats area", in Standard,
Hyperspace and Prescient). The Heroism Leader Unit frame is clean there and its boxes are the same
art, so it is the reference:

  1. Heroism's outline in the stats band and above the top bar (what lies outside it goes);
  2. the top of each box: Heroism's pixels (not its cream frame sides), and Heroism's again where
     orange is left on them;
  3. the bar between the boxes: the orange-brown fringe made see-through;
  4. the top bar's upper edge: Heroism's dark outline instead of the copper one.

Running it twice changes nothing more. Then publish:

  python tools/fix_villainy_leader_unit.py
  python tools/compose_frames.py && python tools/compose_frames.py --standard

compose_frames.py re-encodes every frame; keep only the villainy-unit ones in the commit.
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BAND = slice(555, 665)  # the Power and HP boxes and the bar between them
BOXES = [(22, 118), (592, 696)]  # the box columns, left and right
BOX_TOP = slice(560, 640)
BAR = slice(118, 592)


def orange(z):
    """The scan's orange-brown: red over green over blue, not the red box's own red."""
    return (z[..., 3] > 0) & (z[..., 0] > 70) & (z[..., 0] > z[..., 1] + 20) & (z[..., 1] >= z[..., 2])


def fix(folder):
    ref = np.array(Image.open(ROOT / folder / "leader" / "heroism-unit.png").convert("RGBA")).astype(int)
    alpha = ref[..., 3]
    cream = (ref[..., 0] > 150) & (ref[..., 1] > 140) & (ref[..., 2] > 110) & (np.abs(ref[..., 0] - ref[..., 2]) < 70)
    for name in ["villainy-unit", "villainy-unit-space"]:
        path = ROOT / folder / "leader" / (name + ".png")
        im = np.array(Image.open(path).convert("RGBA")).astype(int)
        # 1. Heroism's outline
        im[BAND, :, 3] = np.minimum(im[BAND, :, 3], alpha[BAND, :])
        im[:40, 100:490, 3] = np.minimum(im[:40, 100:490, 3], alpha[:40, 100:490])
        # 2. The box tops
        for x0, x1 in BOXES:
            sub = im[BOX_TOP, x0:x1]
            src = ref[BOX_TOP, x0:x1]
            box = (src[..., 3] > 0) & ~cream[BOX_TOP, x0:x1]
            sub[box] = src[box]
            left = orange(sub) & (src[..., 3] > 0)
            sub[left] = src[left]
            im[BOX_TOP, x0:x1] = sub
        # 3. The bar between them
        bar = im[BAND, BAR]
        bar[..., 3][orange(bar)] = 0
        im[BAND, BAR] = bar
        # 4. The top bar's upper edge
        top = im[26:32, 100:600]
        copper = orange(top)
        top[copper] = ref[26:32, 100:600][copper]
        im[26:32, 100:600] = top
        Image.fromarray(im.astype(np.uint8)).save(path)
        print(folder, name)


if __name__ == "__main__":
    for folder in ["frames", "frames-standard"]:
        fix(folder)
