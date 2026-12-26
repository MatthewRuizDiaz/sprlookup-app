"""Make the two files each background picture needs: python3 scripts/pictures.py (needs Pillow).

<picture>.bin       where the rivers are, one byte a point, 384 wide: what glows and carries a pulse
<picture>-mist.webp a very small copy, which the glass boxes use as frost

They are made here, and not in the browser, because some browsers and privacy extensions hand a
page blank pixels when it reads a picture back: the glow vanished and the glass turned black.
"""

from pathlib import Path

from PIL import Image

PUBLIC = Path(__file__).resolve().parent.parent / "public"
W = 384


def smooth(low, high, value):
    t = max(0.0, min(1.0, (value - low) / (high - low)))
    return t * t * (3 - 2 * t)


def rivers(picture):
    """What is clearly greener or warmer than the water around it, row by row."""
    height = round(W * picture.height / picture.width)
    small = picture.resize((W, height), Image.Resampling.BOX).load()
    out = bytearray(W * height)
    for y in range(height):
        green = [small[x, y][1] - 0.82 * small[x, y][2] for x in range(W)]
        warm = [small[x, y][0] - 0.8 * small[x, y][2] for x in range(W)]
        # Most of a row is water, so its lower quarter is what water looks like there.
        g = min(-14, sorted(green)[W >> 2])
        r = min(-14, sorted(warm)[W >> 2])
        for x in range(W):
            out[y * W + x] = int(255 * max(smooth(g + 12, g + 50, green[x]), smooth(r + 16, r + 60, warm[x])))
    return bytes(out)


for path in sorted(PUBLIC.glob("rivers*.webp")):
    if path.stem.endswith("-mist"):
        continue
    picture = Image.open(path).convert("RGB")
    path.with_suffix(".bin").write_bytes(rivers(picture))
    # Halved step by step, so that no detail survives as blocks.
    small = picture
    while small.width > 96:
        width = max(96, small.width >> 1)
        small = small.resize((width, max(1, small.height >> 1)), Image.Resampling.BILINEAR)
    small.save(path.with_name(f"{path.stem}-mist.webp"), quality=90)
    print(path.name)
