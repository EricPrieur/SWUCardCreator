"""Extract blank promo frames from swudb scans (tools/fetch_promo.py, in source-cards/promo/).

Two families of Organized Play promos:
  - prize: black, a starfield and white orbit lines, the art in a round window. Its text box
    grows with the card's text, so it comes in three heights, each from the scans of that height
    (tall: 5 lines, mid: 3 to 4, short: 2). The 2026 Galactic Championship's (P26 199-203) has a
    bigger circle: left out.
  - gold, silver, blue: full art, a year badge in the type bar, the bars in metal.

The scans of one frame are lined up on the first; pixels most of them agree on are frame, the
rest is art (see-through). In the dark panels the printed text is white: each pixel takes its
darkest value across the cards. The aspect icons are left out (the site lays them on, any
combination); behind them is what the cards with fewer icons show there. The cost icon is
rebuilt empty from every scan's (the digit masked out of each); power and HP are the
Hyperspace master's, the same icons.

Usage: python -I tools/extract_promo.py [style ...]   (then publishes every master to the site)
       python -I tools/extract_promo.py --publish   (publishes only)
Writes frames-promo/<style>/<kind>.png (unit, unit-space, unit-subtitle, event), lossless, 718 x 1000,
and frames-promo/icons/<aspect>.png, the aspect icons the site lays on.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "source-cards" / "promo"
HYPER = ROOT / "frames"
OUT = ROOT / "frames-promo"
SIZE = (718, 1000)
SHIFT = 8
AGREE = 30.0
ASPECT_IDS = {1: "aggression", 2: "command", 3: "cunning", 4: "vigilance", 5: "heroism", 6: "villainy"}

# Hyperspace's icon centres on a unit (frames.ts)
H_COST, H_POWER, H_HP = (72, 73), (73, 638), (636, 638)
SLOT_STEP = 71

# The prize frame's three heights: the scans of each (the same art printed twice counted once)
PRIZE = {
    "tall": ["P25-103", "P26-284", "P26-285", "P26-287", "P26-289"],
    "mid": ["P25-101", "P26-234", "P26-235", "P26-272", "P26-275", "P26-286"],
    "short": ["P26-236", "P26-238", "P26-239", "P26-270", "P26-271", "P26-273", "P26-274", "P26-288"],
}
PRIZE_LEFT_OUT = {"P25-102", "P25-113", "P25-114", "P25-115", "P25-116", "P25-117",
                  "P26-199", "P26-200", "P26-201", "P26-202", "P26-203"}
# Rows above this are the same at every height: voted on by all the prize scans
PRIZE_SPLIT = 560
# What moves with the height (at the middle height): the trait bar and stat icons to the text
# box's foot
PRIZE_MOVING = (25, 600, 695, 905)

# Per style: where the icons are, against Hyperspace's (dx, dy); the first aspect slot's centre;
# the dark see-through bars whose white text is wiped (x0, y0, x1, y1, inside their outline);
# the subtitle bar with its rim (cleared on the plain frame, kept as an overlay); the game text's
# see-through panel; where the card line strip starts; what is always art (see-through, however
# many arts agree there); and what of the strip is metal
METAL = dict(
    icons=(0, 0), stats=(0, 30), slot1=(72, 150),
    bars=[(140, 111, 648, 155), (140, 668, 577, 695), (177, 166, 612, 197)],
    pills=[(138, 57, 340, 86), (433, 57, 650, 86)],
    # the subtitle bar starts under the name bar's metal rim (rows 156-165, kept on every card)
    subtitle=(160, 166, 628, 206),
    text_panel=(33, 722, 687, 920),
    strip=928,
    art=[(40, 207, 718, 612), (125, 612, 590, 660), (130, 0, 718, 44), (0, 0, 118, 57),
         (40, 166, 160, 207), (628, 166, 718, 207),
         (688, 44, 718, 207), (0, 0, 24, 1000),
         # between the trait bar and the text panel, and the row above the panel's paint
         (100, 709, 595, 717), (100, 721, 590, 722)],
    strip_metal=(0, 0, 82, 940),
    side_line=(18, 42),
    # the year badge in the type bar: opaque wherever most cards agree (two print runs of a colour
    # can sit a pixel apart there, which the strict vote takes for art)
    # it rises 3 px above the type bar; the dark rows above that are art
    badge=(338, 51, 440, 110),
    # its black outline on top, inset from the box's first row at each end (the corners chamfered)
    badge_cap=(7, 6),
    # what runs straight across: the name bar's lower rim, the trait bar's foot
    lines=[(145, 155, 643, 166), (170, 197, 620, 205)],
)
STYLES = {
    # four scans only, their art dark: the panels' darkness measured on the silver ones too
    # Four dark arts agree here and there: the shape is silver's (the same frame, twelve scans),
    # the colours gold's own
    "gold": dict(METAL, pool=["gold", "silver"], space_from="silver", shape_from="silver"),
    # its scans' art is light: the panels' darkness measured on the gold ones too
    "silver": dict(METAL, pool=["gold", "silver"], own_panel=True),
    # The 2026 Galactic Championship's: its top bars 5 px higher
    "blue": dict(METAL, icons=(-2, -2), slot1=(70, 147), pool=["gold", "silver"],
                 bars=[(140, 106, 648, 149), (140, 668, 577, 695), (177, 163, 612, 192)],
                 pills=[(138, 52, 335, 81), (433, 52, 650, 81)],
                 subtitle=(160, 163, 628, 201), badge=(330, 46, 446, 104),
                 lines=[(145, 149, 643, 163), (170, 192, 620, 201)],
                 art=[(40, 207, 718, 612), (125, 612, 590, 660), (130, 0, 718, 44), (0, 0, 116, 52),
                      (40, 163, 160, 207), (628, 163, 718, 207), (688, 39, 718, 207), (0, 0, 24, 1000),
                      (100, 709, 595, 717), (100, 721, 590, 722)]),
}


def load(path):
    im = Image.open(path).convert("RGBA")
    if im.size != SIZE:
        im = im.resize(SIZE, Image.LANCZOS)
    return np.array(im).astype(np.float32)


def shifted(a, dx, dy):
    pad = np.pad(a, ((SHIFT, SHIFT), (SHIFT, SHIFT), (0, 0)), mode="edge")
    h, w = a.shape[:2]
    return pad[SHIFT + dy:SHIFT + dy + h, SHIFT + dx:SHIFT + dx + w]


def align(ref, a, probes):
    """a moved to where its probe areas best match ref's (padded once, only the probes compared)."""
    pad = np.pad(a, ((SHIFT, SHIFT), (SHIFT, SHIFT), (0, 0)), mode="edge")
    best = None
    for dy in range(-SHIFT, SHIFT + 1):
        for dx in range(-SHIFT, SHIFT + 1):
            err = sum(np.abs(pad[SHIFT + dy + y0:SHIFT + dy + y1, SHIFT + dx + x0:SHIFT + dx + x1, :3]
                             - ref[y0:y1, x0:x1, :3]).mean() for x0, y0, x1, y1 in probes)
            if best is None or err < best[0]:
                best = (err, dx, dy)
    return shifted(a, best[1], best[2])


# Lined up on the type bar, its metal lines above and below the UNIT pill: the same on every
# unit (inside the pill alone, all black, nothing pins the height)
PROBES = [(120, 40, 340, 104)]


def stack(paths, ref=None, probes=None):
    cards = [load(p) for p in paths]
    ref = cards[0] if ref is None else ref
    return np.stack([align(ref, c, probes or PROBES) for c in cards]), ref


def info(paths):
    out = []
    for p in paths:
        meta = json.loads((p.parent / "info.json").read_text("utf-8"))
        out.append(meta[p.stem])
    return out


def vote(st, tol=None):
    """The median and where most cards agree with it."""
    n = len(st)
    med = np.median(st, 0)
    near = (np.abs(st[..., :3] - med[None, ..., :3]).max(-1) < AGREE).sum(0)
    tol = (1 if n >= 4 else 0) if tol is None else tol
    return med, near >= n - tol


def tidy(mask, smallest=300, hole=60):
    """The frame without stray specks where a few arts happen to agree, its pinholes filled."""
    labels, count = ndimage.label(mask)
    sizes = ndimage.sum(mask, labels, range(1, count + 1))
    keep = np.isin(labels, 1 + np.nonzero(sizes >= smallest)[0])
    holes, count = ndimage.label(~keep)
    sizes = ndimage.sum(~keep, holes, range(1, count + 1))
    return keep | np.isin(holes, 1 + np.nonzero(sizes < hole)[0])


def over(frame, patch, x0, y0):
    """patch laid over frame at x0, y0, blended by its alpha."""
    h, w = patch.shape[:2]
    under = frame[y0:y0 + h, x0:x0 + w]
    a, b = patch[..., 3:] / 255.0, under[..., 3:] / 255.0
    alpha = a + b * (1 - a)
    under[..., :3] = (patch[..., :3] * a + under[..., :3] * b * (1 - a)) / np.maximum(alpha, 1e-6)
    under[..., 3:] = alpha * 255


def hyper_icon(key, centre, reach=62):
    """A clean power or HP icon from the Hyperspace unit master, as RGBA, and its top-left corner:
    the opaque piece around centre, cut to the icon's own outline (the gem standing on a point,
    the round HP icon; as CardView's solidAreas draws them), so no bit of the panel it touches
    comes with it."""
    h = load(HYPER / "unit" / (key + ".png"))
    cx, cy = centre
    box = h[cy - reach:cy + reach, cx - reach:cx + reach].copy()
    im = Image.new("L", (2 * reach * 4, 2 * reach * 4), 0)
    draw = ImageDraw.Draw(im)
    if centre == H_POWER:
        gem = [(0, -60), (42, -40), (42, 30), (0, 52), (-43, 30), (-43, -40)]
        draw.polygon([((x + reach) * 4, (y + reach) * 4) for x, y in gem], fill=255)
    else:
        draw.ellipse([(reach - 46) * 4, (reach - 52) * 4, (reach + 46) * 4, (reach + 52) * 4], fill=255)
    shape = np.array(im.resize((2 * reach, 2 * reach), Image.LANCZOS)).astype(np.float32) / 255.0
    shape = ndimage.grey_dilation(shape, size=(7, 7))
    box[..., 3] *= shape
    return box, (cx - reach, cy - reach)


def aspect_icons():
    """The aspect icons the site lays on a promo frame: Hyperspace's, cut from the second slot of
    frames where the icon hangs free (tools/compose_frames.py ICON_SOURCES)."""
    sources = {
        "vigilance": "vigilance-vigilance", "command": "command-command", "aggression": "aggression-aggression",
        "cunning": "cunning-cunning", "heroism": "cunning-heroism", "villainy": "cunning-villainy",
    }
    (OUT / "icons").mkdir(parents=True, exist_ok=True)
    x0, y0, x1, y1 = 30, 184, 116, 266
    for aspect, key in sources.items():
        block = load(HYPER / "unit" / (key + ".png"))[y0:y1, x0:x1].copy()
        block[:2, :, 3] = 0  # the top rows are the tip of the icon above
        Image.fromarray(block.round().clip(0, 255).astype(np.uint8), "RGBA").save(OUT / "icons" / (aspect + ".png"))
    print("icons:", ", ".join(sources))


COST_REACH = 56
# The promo cost icon's hexagon around its centre: flat sides, a point at the top and bottom
COST_HEX = [(-43, -33), (1, -43), (44, -33), (44, 41), (1, 51), (-43, 41)]


def hex_mask(points, reach, scale=4):
    """A soft-edged polygon (points around the patch's middle) as an alpha mask, 0 to 1."""
    size = 2 * reach * scale
    im = Image.new("L", (size, size), 0)
    ImageDraw.Draw(im).polygon([((x + reach) * scale, (y + reach) * scale) for x, y in points], fill=255)
    return np.array(im.resize((2 * reach, 2 * reach), Image.LANCZOS)).astype(np.float32) / 255.0


def smooth_fill(img, missing, rounds=400):
    """Holes filled by letting their edges run in: each round, a missing pixel takes the mean of
    its known neighbours (a harmonic fill, smooth, no streaks)."""
    img = img.copy()
    _, (iy, ix) = ndimage.distance_transform_edt(missing, return_indices=True)
    img[missing] = img[iy[missing], ix[missing]]
    kernel = np.array([[0, 1, 0], [1, 0, 1], [0, 1, 0]], np.float32) / 4
    for _ in range(rounds):
        for c in range(img.shape[2]):
            blurred = ndimage.convolve(img[..., c], kernel, mode="nearest")
            img[..., c][missing] = blurred[missing]
    return img


def cost_icon(pools):
    """The promo cost icon, empty: every scan's cost icon lined up, each pixel the median of the
    scans whose digit does not cover it. The digit is cream (much blue in it) with a dark olive
    outline and shadow; the icon is orange and yellow with little blue, its rays light yellow.
    What every digit covers (the very middle) is filled from around it: the site's number goes
    on top there."""
    patches = []
    for st, (cx, cy) in pools:
        for card in st:
            patches.append(card[cy - COST_REACH:cy + COST_REACH, cx - COST_REACH:cx + COST_REACH])
    ref = patches[0]
    shape = hex_mask(COST_HEX, COST_REACH)
    rim = (shape > 0.5) & ~ndimage.binary_erosion(shape > 0.5, iterations=7)
    lined = []
    for p in patches:
        best = None
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                s = shifted(p, dx, dy)
                e = np.abs(s[..., :3] - ref[..., :3])[rim].mean()
                if best is None or e < best[0]:
                    best = (e, s)
        lined.append(best[1])
    st = np.stack(lined)
    r, g, b = st[..., 0], st[..., 1], st[..., 2]
    inner = ndimage.binary_erosion(shape > 0.5, iterations=9)
    digit = ((b > 170) | ((r < 135) & (g < 135))) & inner[None]
    digit = np.stack([ndimage.binary_dilation(d, iterations=3) & inner for d in digit])
    clean = np.where(digit[..., None], np.nan, st)
    with np.errstate(all="ignore"):
        icon = np.nanmedian(clean, 0)
    missing = np.isnan(icon[..., 0])
    icon = smooth_fill(np.nan_to_num(icon), missing)
    icon[..., 3] = shape * 255
    print(f"cost icon: {len(st)} scans, {missing.sum()} pixels every digit covers")
    return icon


def see_through(frame, st, box, art_box=(150, 250, 600, 600), paint=(10.0, 9.0, 12.0), floor=0.5):
    """A dark see-through panel: its darkness row by row, from how much darker the cards are there
    than in their art. The same low share of each row and of the art is compared (the 30th
    percentile), so the printed white text does not count."""
    x0, y0, x1, y1 = box
    ax0, ay0, ax1, ay1 = art_box
    art = np.percentile(st[:, ay0:ay1:4, ax0:ax1:4, :3].mean(-1), 30)
    level = np.mean(paint)
    rows = np.array([np.percentile(st[:, y, x0:x1, :3].mean(-1), 30) for y in range(y0, y1)])
    alphas = np.clip(1 - (rows - level) / max(art - level, 1), floor, 0.98)
    # smoothed down the panel: the printed panel darkens evenly, the rows' noise is the art's
    if len(alphas) > 30:
        alphas = ndimage.uniform_filter1d(ndimage.median_filter(alphas, 15, mode="nearest"), 21, mode="nearest")
    frame[y0:y1, x0:x1, :3] = paint
    frame[y0:y1, x0:x1, 3] = alphas[:, None] * 255


def letters(frame, scans, box, white=246.0):
    """The words printed in a type bar's pill (UNIT, GROUND, SPACE), on its see-through paint: what
    every scan has light there, as white with a soft edge."""
    x0, y0, x1, y1 = box
    light = scans[:, y0:y1, x0:x1, :3].mean(-1).min(0)
    a = np.clip((light - 120) / (225 - 120), 0, 1)[..., None]
    part = frame[y0:y1, x0:x1]
    base = part[..., 3:] / 255.0
    alpha = a + base * (1 - a)
    part[..., :3] = (white * a + part[..., :3] * base * (1 - a)) / np.maximum(alpha, 1e-6)
    part[..., 3:] = alpha * 255


def band(frame, box, near=40, width=31):
    """A line that runs straight across, drawn whole and opaque: each row the colour most of it has
    (what the art laid over it differs from that), its slow sheen along the row kept."""
    x0, y0, x1, y1 = box
    xs = np.arange(x0, x1)
    for y in range(y0, y1):
        row = frame[y, x0:x1, :3]
        typical = np.median(row, 0)
        ok = np.abs(row - typical).max(-1) < near
        if ok.sum() < 3:
            frame[y, x0:x1, :3] = typical
        else:
            smooth = ndimage.median_filter(row[ok], size=(width, 1), mode="nearest")
            frame[y, x0:x1, :3] = np.stack([np.interp(xs, xs[ok], smooth[:, c]) for c in range(3)], -1)
        frame[y, x0:x1, 3] = 255


# Each metal style's frame shape (where it is opaque), for the styles that borrow one
SHAPES = {}


def metal_unit(style, cfg, cost, pool):
    """pool: the scans the see-through panels' darkness is measured on (more than this style's
    own, when they are few and dark)."""
    folder = SRC / style / "unit"
    paths = sorted(folder.glob("*.png"))
    st, ref = stack(paths)
    meta = info(paths)
    # With few scans every one must agree: four arts agree often enough in their dark parts
    med, agree = vote(st, tol=0 if len(st) <= 5 else 1)
    for x0, y0, x1, y1 in cfg["art"]:
        agree[y0:y1, x0:x1] = False
    frame = med.copy()
    solid = tidy(agree)
    SHAPES[style] = solid.copy()
    if cfg.get("shape_from"):
        solid = SHAPES[cfg["shape_from"]].copy()
    x0, y0, x1, y1 = cfg["badge"]
    near = (np.abs(st[:, y0:y1, x0:x1, :3] - med[None, y0:y1, x0:x1, :3]).max(-1) < AGREE).sum(0)
    badge = ndimage.binary_fill_holes(near > len(st) // 2)
    parts, n = ndimage.label(badge)
    if n:
        sizes = ndimage.sum(badge, parts, range(1, n + 1))
        badge = parts == 1 + int(np.argmax(sizes))
    solid[y0:y1, x0:x1] |= badge
    # The dark art that stuck to the badge, in thin bits, opened away (the badge is chunky); the
    # rows a line runs through, from one side of the box to the other, kept as voted
    # and the type bar's rows, the pills'. Below them the badge's foot is symmetric: what dark art
    # stuck to one side only is dropped there
    part = solid[y0:y1, x0:x1].copy()
    ys = np.arange(y0, y1)
    py0, py1 = cfg["pills"][0][1], cfg["pills"][0][3]
    through = (solid[y0:y1, x0 - 1] & solid[y0:y1, x1]) | ((ys >= py0) & (ys < py1))
    opened = ndimage.binary_opening(part, iterations=2)
    flipped = opened[:, ::-1]
    best = max(range(-8, 9), key=lambda s: (opened & np.roll(flipped, s, axis=1)).sum())
    foot = (ys >= py1)[:, None]
    opened = np.where(foot, ndimage.binary_opening(opened & np.roll(flipped, best, axis=1)), opened)
    solid[y0:y1, x0:x1] = np.where(through[:, None], part, opened)
    # each row of the foot one span, through the badge's middle: bits on the line under it dropped
    mid = (x1 - x0) // 2 + best // 2
    for i in np.where(~through & (ys >= py1))[0]:
        row = solid[y0 + i, x0:x1]
        if row[mid]:
            runs, _ = ndimage.label(row)
            keep = runs == runs[mid]
            # its black outline 2 px outside the metal border: more is dark art agreeing
            metal = np.where(keep & (med[y0 + i, x0:x1, :3].mean(-1) > 60))[0]
            if len(metal):
                keep[:max(metal[0] - 2, 0)] = False
                keep[metal[-1] + 3:] = False
            solid[y0 + i, x0:x1] = keep
    # Its top: a black outline one row high over the metal edge, the dark art above it dropped
    if cfg.get("badge_cap"):
        left, right = cfg["badge_cap"]
        solid[y0 - 4:y0, x0:x1] = False
        edge = np.where(solid[y0, x0:x1])[0]
        if len(edge):
            a, b = x0 + edge[0] + left, x0 + edge[-1] + 1 - right
            solid[y0 - 1, a:b] = True
            frame[y0 - 1, a:b, :3] = (0, 0, 2)
    frame[..., 3] = np.where(solid, 255, 0)
    # The lines that run straight across (the name bar's lower rim, the trait bar's foot): the art
    # breaks over them on many cards, and the print runs sit a pixel apart. Drawn whole, each row
    # from the colour most of it has
    for box in cfg["lines"]:
        band(frame, box)
    # the bars are nearly black on the cards: no lighter than this, however light the art measured
    for box in cfg["bars"] + cfg["pills"]:
        see_through(frame, pool, box, floor=0.86)
    # the few pixels between each pill and the badge: the pill's paint, up to the badge's edge
    (_, py0, lx, py1), (rx, _, _, _) = cfg["pills"]
    for y in range(py0, py1):
        x = lx
        while x < rx and frame[y, x, 3] < 255:
            frame[y, x] = frame[y, lx - 1]
            x += 1
        x = rx - 1
        while x >= lx and frame[y, x, 3] < 255:
            frame[y, x] = frame[y, rx]
            x -= 1
    # the text panel as light as the style's own cards show it
    see_through(frame, st if cfg.get("own_panel") else pool, cfg["text_panel"])
    finish(frame, st, meta, cfg, cost)
    ground = frame.copy()
    for box in cfg["pills"]:
        letters(ground, st, box)
    return ground, frame, st, ref


# The silver event frame (P26 230, 268, 269): the same type bar and name bar as a unit, then a
# trait bar and the game text in a see-through panel up top, a silver rim on its left; full art
# below. Three scans only, one with its art over the panel's foot: frame where two agree, and only
# inside the frame's own areas.
EVENT = dict(
    METAL,
    regions=[(115, 44, 700, 110), (330, 40, 446, 110), (125, 100, 700, 210), (70, 210, 645, 470), (70, 470, 135, 485)],
    bars=[(142, 112, 648, 156), (152, 166, 636, 196)],
    text_panel=(86, 224, 631, 464),
    top_rule=(86, 220, 130, 224),
    side_line=(78, 86),
    strip_metal=(0, 0, 0, 0),
    stats=None,
    # the art, for the panel's darkness: below the panel (a unit's is where an event's panel is)
    art_box=(100, 520, 650, 900),
)


def metal_event(style, cost, pool):
    cfg = EVENT
    paths = sorted((SRC / style / "event").glob("*.png"))
    st, ref = stack(paths)
    meta = info(paths)
    med, agree = vote(st, tol=1)
    inside = np.zeros(agree.shape, bool)
    for x0, y0, x1, y1 in cfg["regions"]:
        inside[y0:y1, x0:x1] = True
    # where two dark arts agree is not frame: the metal only, with its thin dark outline
    metal = med[..., :3].mean(-1) > 100
    frame = med.copy()
    solid = tidy(agree & inside & ndimage.binary_dilation(metal, iterations=2), smallest=120)
    x0, y0, x1, y1 = cfg["badge"]
    near = (np.abs(st[:, y0:y1, x0:x1, :3] - med[None, y0:y1, x0:x1, :3]).max(-1) < AGREE).sum(0)
    badge = ndimage.binary_fill_holes(near >= len(st) - 1)
    parts, n = ndimage.label(badge)
    if n:
        badge = parts == 1 + int(np.argmax(ndimage.sum(badge, parts, range(1, n + 1))))
    solid[y0:y1, x0:x1] |= badge
    frame[..., 3] = np.where(solid, 255, 0)
    for box in cfg["bars"] + cfg["pills"]:
        see_through(frame, pool, box, floor=0.86)
        x0, y0, x1, y1 = box
        solid[y0:y1, x0:x1] = True
    finish(frame, st, meta, cfg, cost)
    # the panel after the slots are cleared: it runs under the second and third aspect slots
    see_through(frame, st, cfg["text_panel"], art_box=cfg["art_box"])
    # even, as printed: three arts measure it unevenly row by row
    x0, y0, x1, y1 = cfg["text_panel"]
    frame[y0:y1, x0:x1, 3] = max(np.median(frame[y0:y1, x0:x1, 3]), 0.72 * 255)
    x0, y0, x1, y1 = cfg["top_rule"]
    frame[y0:y1, x0:x1] = frame[y0:y1, x1:x1 + 1]
    letters(frame, st, cfg["pills"][0])
    return frame


def finish(frame, st, meta, cfg, cost):
    """The icons: aspect slots emptied (the site lays its own on), the cost icon empty, power and
    HP Hyperspace's; the card line strip wiped."""
    dx, dy = cfg["icons"]
    sx, sy = cfg["slot1"]
    counts = np.array([len(m["aspects"]) for m in meta])
    top, bottom = sy - 38, sy + 2 * SLOT_STEP + 40
    if not cfg.get("opaque"):
        # Full art behind the slots: see-through, but for the metal line down the side, which
        # runs on straight from below them
        x0, x1 = cfg["side_line"]
        frame[top:bottom, :sx + 46, 3] = 0
        frame[top:bottom, x0:x1] = frame[bottom + 20, x0:x1][None]
    else:
        # Each aspect slot: what the cards with no icon there show; where none does (the first
        # slot), the frame beside it, run in. Where the round art window reaches in, see-through
        for slot in range(3):
            cy = sy + slot * SLOT_STEP
            box = (slice(cy - 38, cy + 40), slice(sx - 46, sx + 46))
            open_ = frame[box][..., 3] == 0
            bare = st[counts <= slot]
            if len(bare):
                med, agree = vote(bare, tol=0 if len(bare) < 3 else 1)
                part = med[box].copy()
                darker = bare[(slice(None),) + box].min(0)
                part[~agree[box]] = darker[~agree[box]]
            else:
                part = frame[box].copy()
                inside = np.zeros(part.shape[:2], bool)
                inside[4:-4, 4:-4] = True
                known = ~inside & ~open_
                _, (iy, ix) = ndimage.distance_transform_edt(~known, return_indices=True)
                part = part[iy, ix]
            part[..., 3] = np.where(open_, 0, 255)
            frame[box] = part
    # the cost icon
    cx, cy = H_COST[0] + dx, H_COST[1] + dy
    r = COST_REACH
    over(frame, cost, cx - r, cy - r)
    # power and HP: the Hyperspace master's, the cards' own wiped from around them first
    if cfg.get("stats"):
        px, py = cfg["stats"]
        for centre in (H_POWER, H_HP):
            stat_icon(frame, centre, px, py)
    # The card line strip: see-through on full art (the site prints its own dark band) but for the
    # metal bracket in its corner (the prize frame wipes its own)
    if not cfg.get("opaque"):
        strip = cfg["strip"]
        x0, _, x1, y1 = cfg["strip_metal"]
        keep = np.zeros(frame.shape[:2], bool)
        keep[:y1, x0:x1] = True
        frame[strip:, :, 3] *= keep[strip:]


def subtitle_split(frame, box, behind):
    """The frame without the subtitle bar (behind: what shows there instead), and the bar alone."""
    x0, y0, x1, y1 = box
    bar = np.zeros_like(frame)
    bar[y0:y1, x0:x1] = frame[y0:y1, x0:x1]
    plain = frame.copy()
    plain[y0:y1, x0:x1] = behind[y0:y1, x0:x1]
    return plain, bar


# The prize frame at its middle height; the others move the trait bar and the text box's top by
# HEIGHT_SHIFT (the stats with them), the text box's foot staying where it is
PRIZE_CFG = dict(
    opaque=True, icons=(5, 31), slot1=(78, 180),
    stat_icons={"power": (8, 29), "hp": (-2, 30)},
    probes=[(100, 30, 360, 75)],
    # dark insides of the bars, their words wiped: name, trait, text box
    bars=[(146, 78, 574, 137)],
    low_bars=[(145, 642, 572, 691), (70, 715, 648, 893)],
    subtitle=(204, 148, 514, 185),
    pills=[(146, 42, 336, 59), (381, 42, 570, 59)],
    strip=(32, 930, 686, 978),
)
HEIGHT_SHIFT = {"tall": -37, "mid": 0, "short": 37}


def row_dark(frame, st, box, dark=70):
    """A dark bar's inside, its printed words wiped: each row the median of what is dark in it,
    across every card."""
    x0, y0, x1, y1 = box
    for y in range(y0, y1):
        px = st[:, y, x0:x1, :3].reshape(-1, 3)
        dim = px[px.mean(-1) < dark]
        frame[y, x0:x1, :3] = np.median(dim, 0) if len(dim) else 12
        frame[y, x0:x1, 3] = 255


def prize_unit(height, cost):
    """The prize frame of one height: the rows above PRIZE_SPLIT voted on by every prize scan,
    those below by the scans of this height; the round art window see-through."""
    cfg = PRIZE_CFG
    paths = [p for p in sorted((SRC / "prize" / "unit").glob("*.png")) if p.stem not in PRIZE_LEFT_OUT]
    st, ref = stack(paths, probes=cfg["probes"])
    meta = info(paths)
    names = [p.stem for p in paths]
    mine = np.array([n in PRIZE[height] for n in names])
    shift = HEIGHT_SHIFT[height]
    frame = np.zeros_like(st[0])
    barrier = np.zeros(frame.shape[:2], bool)
    # Below PRIZE_SPLIT only the trait bar, the stat icons and the text box move with the height:
    # around them (the stars, the orbit lines, the ring) every scan votes whose own moving parts
    # are not there; on them, this height's scans alone
    low = st[:, PRIZE_SPLIT:]
    def cover(h):
        c = np.zeros(low.shape[1:3], bool)
        if h is None:
            c[:] = True
        else:
            x0, y0, x1, y1 = PRIZE_MOVING
            c[y0 + HEIGHT_SHIFT[h] - PRIZE_SPLIT:y1 - PRIZE_SPLIT, x0:x1] = True
        return c
    heights = [next((h for h in PRIZE if n in PRIZE[h]), None) for n in names]
    own = cover(height)
    use = np.stack([np.ones_like(own) if h == height else ~cover(h) & ~own for h in heights])
    votes = np.where(use[..., None], low, np.nan)
    with np.errstate(all="ignore"):
        low_med = np.nanmedian(votes, 0)
    low_n = use.sum(0)
    low_near = ((np.abs(votes[..., :3] - low_med[None, ..., :3]).max(-1) < AGREE) & use).sum(0)
    top = st[:, :PRIZE_SPLIT]
    top_med = np.median(top, 0)
    top_near = (np.abs(top[..., :3] - top_med[None, ..., :3]).max(-1) < AGREE).sum(0)
    for rows, med, near, n in ((slice(0, PRIZE_SPLIT), top_med, top_near, len(top)),
                               (slice(PRIZE_SPLIT, None), low_med, low_near, low_n)):
        frame[rows] = med
        # what is frame for the window's sake: most cards agree (a few arts break out of the
        # circle, over its ring)
        barrier[rows] = near >= n - np.maximum(2, n // 4)
    # Above the HP icon a placing's tag (TOP 8, CHAMPION, JUDGE) is printed on some: voted on by
    # the cards without one, of every height (the circle there does not move)
    tagged = np.array([any(w in (m.get("releaseSource") or "") for w in ("Top", "Finalist", "Champion", "Judge", "Staff"))
                       for m in meta])
    rows, cols = slice(PRIZE_SPLIT, 612 + shift), slice(500, None)
    plain = ~tagged & mine if (~tagged & mine).sum() >= 2 else ~tagged
    frame[rows, cols] = np.median(st[plain][:, rows, cols], 0)
    frame[..., 3] = 255
    low = [(x0, y0 + shift, x1, y1 if i else y1 + shift) for i, (x0, y0, x1, y1) in enumerate(cfg["low_bars"])]
    # the text box's top line moves with it; its foot does not
    sub_inner = (212, 155, 505, 177)
    for box in cfg["bars"] + [sub_inner]:
        row_dark(frame, st, box)
    for box in low:
        row_dark(frame, st[mine], box)
    for x0, y0, x1, y1 in cfg["bars"] + low + [cfg["subtitle"]]:
        barrier[y0:y1, x0:x1] = True
    # The icons down the left (they vary card to card) are frame to the window: it is found
    # without them, then the circle it makes is opened under them too
    sx, sy = cfg["slot1"]
    cx, cy = H_COST[0] + cfg["icons"][0], H_COST[1] + cfg["icons"][1]
    icons = (sx - 46, cy - 50, sx + 46, sy + 2 * SLOT_STEP + 40)
    x0, y0, x1, y1 = icons
    barrier[y0:y1, x0:x1] = True
    # The round window: what the middle of the card reaches without crossing the frame
    labels, _ = ndimage.label(~barrier)
    window = labels == labels[400, 359]
    if window[0].any() or window[:, 0].any() or window[:, -1].any() or window[-1].any():
        raise SystemExit(f"prize {height}: the art window leaks to the card's edge")
    window = ndimage.binary_fill_holes(window)
    # the circle: its centre half way across each row, its radius fitted from each row's width
    # below the icons, above PRIZE_SPLIT: the same rows for every height, so one circle and the
    # same top half for all three
    rows = np.arange(370, PRIZE_SPLIT - 5)
    spans = [np.nonzero(window[y])[0] for y in rows]
    lefts = np.array([sp.min() for sp in spans]); rights = np.array([sp.max() for sp in spans])
    ccx = float(np.median((lefts + rights) / 2))
    half = (rights - lefts) / 2
    # half^2 = r^2 - (y - ccy)^2: a line in y once expanded, fitted by least squares
    A = np.stack([2 * rows, np.ones_like(rows)], 1).astype(float)
    b = half ** 2 + rows ** 2
    (ccy, c), *_ = np.linalg.lstsq(A, b, rcond=None)
    radius = float(np.sqrt(c + ccy ** 2))
    print(f"  circle: centre {ccx:.1f},{ccy:.1f} radius {radius:.1f}")
    yy, xx = np.mgrid[:frame.shape[0], :frame.shape[1]]
    disk = (xx - ccx) ** 2 + (yy - ccy) ** 2 < (radius - 1.5) ** 2
    under_icons = np.zeros_like(window)
    under_icons[y0:y1, x0:x1] = True
    window |= disk & under_icons & (yy > cy + 40)
    # Between the trait bar and the text box the circle runs on behind them: the art shows there
    # where the cards do not agree on frame
    gap = np.zeros_like(window)
    gap[low[0][3]:low[1][1], low[0][0]:low[0][2]] = True
    window |= disk & gap & ~ndimage.binary_dilation(barrier & gap, iterations=1)
    x0, y0, x1, y1 = cfg["subtitle"]
    window[y0:y1, x0:x1] = False
    window = ndimage.binary_opening(window, iterations=1)
    frame[window, 3] = 0
    finish(frame, st, meta, dict(cfg, stats=None), cost)
    for key, centre in (("power", H_POWER), ("hp", H_HP)):
        dx, dy = cfg["stat_icons"][key]
        stat_icon(frame, centre, dx, dy + shift)
    # the card line strip: black, its printed words wiped
    x0, y0, x1, y1 = cfg["strip"]
    frame[y0:y1, x0:x1, :3] = 0
    blank = frame.copy()
    for box in cfg["pills"]:
        row_dark(blank, st, box)
    behind = frame.copy()
    behind[..., 3] = 0
    return frame, blank, behind, st, ref


def stat_icon(frame, centre, dx, dy):
    """A Hyperspace power or HP icon laid on at its place moved by dx, dy, the cards' own wiped
    from around it first."""
    icon, (x0, y0) = hyper_icon("vigilance-heroism", centre)
    x0, y0 = x0 + dx, y0 + dy
    h, w = icon.shape[:2]
    under = frame[y0:y0 + h, x0:x0 + w]
    shape = icon[..., 3] > 128
    reach = ndimage.binary_dilation(shape, iterations=6) & ~shape
    beyond = ~ndimage.binary_dilation(shape, iterations=6)
    _, (iy, ix) = ndimage.distance_transform_edt(~beyond, return_indices=True)
    under[reach] = under[iy[reach], ix[reach]]
    over(frame, icon, x0, y0)


def save(frame, style, name):
    to = OUT / style / (name + ".png")
    to.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(frame.round().clip(0, 255).astype(np.uint8), "RGBA").save(to)
    print(f"  -> {to.relative_to(ROOT)}")


def space_scans():
    """Every space unit's scan, whatever its style: SPACE is printed the same on all of them."""
    return sorted(SRC.glob("*/unit-space/*.png"))


def main():
    wanted = sys.argv[1:]
    aspect_icons()
    # the cost icon, from every unit scan of every style
    pools = []
    stacks = {}
    for style, cfg in STYLES.items():
        paths = sorted((SRC / style / "unit").glob("*.png"))
        st, _ = stack(paths)
        stacks[style] = st
        pools.append((st, (H_COST[0] + cfg["icons"][0], H_COST[1] + cfg["icons"][1])))
    prize = [p for p in sorted((SRC / "prize" / "unit").glob("*.png")) if p.stem not in PRIZE_LEFT_OUT]
    pst, _ = stack(prize, probes=PRIZE_CFG["probes"])
    pools.append((pst, (H_COST[0] + PRIZE_CFG["icons"][0], H_COST[1] + PRIZE_CFG["icons"][1])))
    cost = cost_icon(pools)
    Image.fromarray(cost.round().clip(0, 255).astype(np.uint8), "RGBA").save(OUT / "icons" / "cost.png")
    # the styles whose shape others borrow first
    order = sorted(STYLES, key=lambda k: "shape_from" in STYLES[k])
    for style in order:
        cfg = STYLES[style]
        lender = any(STYLES[w].get("shape_from") == style for w in wanted if w in STYLES)
        if wanted and style not in wanted and not lender:
            continue
        if wanted and style not in wanted:
            metal_unit(style, cfg, cost, np.concatenate([stacks[s] for s in cfg.get("pool", [style])]))
            continue
        print(style)
        pool = np.concatenate([stacks[s] for s in cfg.get("pool", [style])])
        ground, blank, st, ref = metal_unit(style, cfg, cost, pool)
        behind = ground.copy()
        behind[..., 3] = 0
        for name, frame in (("unit", ground), ("unit-space", None)):
            if frame is None:
                # SPACE in the right pill: the words from a space unit of this style, or of any
                frame = blank.copy()
                letters(frame, st, cfg["pills"][0])
                own = sorted((SRC / cfg.get("space_from", style) / "unit-space").glob("*.png"))
                scan = align(ref, load((own or space_scans())[0]), PROBES)
                x0, y0, x1, y1 = cfg["pills"][1]
                letters(frame, scan[None], cfg["pills"][1])
            plain, bar = subtitle_split(frame, cfg["subtitle"], behind)
            save(plain, style, name)
            if name == "unit":
                save(bar, style, "unit-subtitle")
    if not wanted or "silver" in wanted or "event" in wanted:
        print("silver event")
        pool = np.concatenate([stacks[s] for s in STYLES["silver"]["pool"]])
        save(metal_event("silver", cost, pool), "silver", "event")
    if not wanted or "prize" in wanted:
        for height in PRIZE:
            print("prize", height)
            frame, blank, behind, st, ref = prize_unit(height, cost)
            spaced = blank.copy()
            letters(spaced, st, PRIZE_CFG["pills"][0])
            prize_space = sorted((SRC / "prize" / "unit-space").glob("*.png"))
            letters(spaced, align(ref, load(prize_space[0]), PRIZE_CFG["probes"])[None], PRIZE_CFG["pills"][1])
            for name, f in (("unit", frame), ("unit-space", spaced)):
                plain, bar = subtitle_split(f, PRIZE_CFG["subtitle"], behind)
                save(plain, "prize-" + height, name)
                if name == "unit":
                    save(bar, "prize-" + height, "unit-subtitle")


SITE = ROOT / "public" / "templates-promo"


def publish():
    """The masters to the site as WebP (public/templates-promo/<style>/<name>.webp), with small
    copies for the frame picker (thumb/<style>/), and the icons."""
    count = 0
    for path in sorted(OUT.glob("*/*.png")):
        style = path.parent.name
        im = Image.open(path).convert("RGBA")
        target = SITE / style / (path.stem + ".webp")
        target.parent.mkdir(parents=True, exist_ok=True)
        im.save(target, "WEBP", quality=92)
        if style != "icons" and not path.stem.endswith("-subtitle"):
            thumb = SITE / "thumb" / style / (path.stem + ".webp")
            thumb.parent.mkdir(parents=True, exist_ok=True)
            im.resize((240, round(240 * im.height / im.width)), Image.LANCZOS).save(thumb, "WEBP", quality=85)
        count += 1
    print("published:", count)


if __name__ == "__main__":
    if sys.argv[1:] != ["--publish"]:
        main()
    publish()
