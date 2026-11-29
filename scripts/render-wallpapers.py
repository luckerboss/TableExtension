"""Render the original Tablo ribbon at native resolution. Requires numpy and Pillow."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

PALETTES = {
    "dusk": [(28, 24, 39), (68, 38, 108), (66, 43, 112), (95, 68, 135), (28, 32, 70), (82, 32, 28)],
    "tide": [(15, 27, 37), (21, 61, 80), (33, 74, 91), (83, 124, 119), (16, 47, 75), (17, 47, 50)],
    "ember": [(36, 23, 35), (90, 39, 49), (113, 55, 40), (130, 94, 60), (60, 31, 48), (69, 41, 32)],
}
WIDTH = 3440
# Preserve the original 1500 by 960 composition when the viewport changes.
HEIGHT = round(WIDTH * 960 / 1500)
WALLPAPER_HEIGHT = 1440


def render(palette):
    base, ambient, band_color, rim_color, secondary_color, left_color = np.array(palette)
    x = np.linspace(0, 1, WIDTH)[None, :]
    baseline = 0.67 - 0.43 * x + 0.145 * np.sin(6.2 * x - 1)
    ridge = baseline + 0.013 * np.sin(9 * x)
    random = np.random.default_rng(191)
    pixels = np.empty((HEIGHT, WIDTH, 3), dtype=np.uint8)
    for start in range(0, HEIGHT, 128):
        stop = min(start + 128, HEIGHT)
        y = np.arange(start, stop)[:, None] / (HEIGHT - 1)
        haze = np.exp(-((x - 0.76) / 0.49) ** 2 - ((y - 0.25) / 0.45) ** 2)
        band = np.exp(-((y - ridge + 0.035) / 0.080) ** 2)
        rim = np.exp(-((y - ridge) / 0.018) ** 2) * (0.25 + 0.75 * x)
        secondary = np.exp(-((y - baseline - 0.17 - 0.075 * np.sin(4 * x + 0.4)) / 0.10) ** 2)
        left = np.exp(-((x + 0.04) / 0.49) ** 2 - ((y - 0.57) / 0.38) ** 2)
        light = (base + haze[..., None] * ambient + band[..., None] * band_color
                 + rim[..., None] * rim_color + secondary[..., None] * secondary_color
                 + left[..., None] * left_color)
        grain = random.normal(0, 1.65, (stop - start, WIDTH, 1))
        pixels[start:stop] = np.clip(light * (1 - 0.36 * y[..., None]) + grain, 0, 255)
    return pixels


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--png-dir", type=Path, help="Also export 3440 by 1440 desktop wallpapers.")
    args = parser.parse_args()
    assets = Path(__file__).resolve().parents[1] / "public" / "wallpapers"
    assets.mkdir(exist_ok=True)
    if args.png_dir:
        args.png_dir.mkdir(parents=True, exist_ok=True)
    for name, palette in PALETTES.items():
        frame = render(palette)
        Image.fromarray(frame).save(assets / f"{name}-{WIDTH}.webp", quality=98, method=5)
        if args.png_dir:
            top = (HEIGHT - WALLPAPER_HEIGHT) // 2
            Image.fromarray(frame[top:top + WALLPAPER_HEIGHT]).save(
                args.png_dir / f"{name}-{WIDTH}x{WALLPAPER_HEIGHT}.png"
            )


if __name__ == "__main__":
    main()
