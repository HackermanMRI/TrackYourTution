"""
Builds the PWA icons in public/icons from the ৳ glyph of Nirmala UI Bold (Windows).
Run once when the icon changes:  python scripts/build-icons.py
Outputs: icon.svg (vector, any size), icon-192.png, icon-512.png, maskable-512.png
(glyph inside the 80% safe zone, full-bleed background), apple-touch-icon.png (180, opaque).
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from PIL import Image, ImageDraw
import numpy as np

FONT = Path("C:/Windows/Fonts/NirmalaB.ttf")
OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
VIOLET, CYAN, INK, VOID = (124, 92, 255), (34, 211, 238), "#07061A", (7, 6, 26)

font = TTFont(FONT)
gname = font.getBestCmap()[0x09F3]  # ৳ BENGALI RUPEE SIGN
glyphs = font.getGlyphSet()
bp = BoundsPen(glyphs); glyphs[gname].draw(bp)
xmin, ymin, xmax, ymax = bp.bounds
pp = SVGPathPen(glyphs); glyphs[gname].draw(pp)
path_d = pp.getCommands()

def glyph_transform(size: float, fill: float) -> str:
    """Fit the glyph's bounds into `fill` of a size×size box, centred, flipping font y-up to SVG y-down."""
    w, h = xmax - xmin, ymax - ymin
    s = size * fill / max(w, h)
    tx = (size - w * s) / 2 - xmin * s
    ty = (size + h * s) / 2 + ymin * s
    return f"translate({tx:.2f} {ty:.2f}) scale({s:.5f} {-s:.5f})"

def svg(size: int, fill: float, radius: float) -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7C5CFF"/><stop offset="1" stop-color="#22D3EE"/>
    </linearGradient>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="{size}" height="{size}" rx="{radius}" fill="url(#g)"/>
  <rect width="{size}" height="{size}" rx="{radius}" fill="url(#s)"/>
  <path d="{path_d}" transform="{glyph_transform(size, fill)}" fill="{INK}"/>
</svg>
'''

(OUT / "icon.svg").write_text(svg(512, 0.56, 112), encoding="utf-8")

# Raster versions: draw the same design with Pillow (supersampled 4× for smooth edges).
from fontTools.pens.basePen import BasePen

class PolyPen(BasePen):
    """Flattens the glyph outline into polygons (curves sampled) for Pillow."""
    def __init__(self, gs, steps=24):
        super().__init__(gs); self.polys, self.cur, self.steps = [], [], steps
    def _moveTo(self, p): self.cur = [p]
    def _lineTo(self, p): self.cur.append(p)
    def _curveToOne(self, p1, p2, p3):
        p0 = self.cur[-1]
        for i in range(1, self.steps + 1):
            t = i / self.steps; mt = 1 - t
            self.cur.append((mt**3*p0[0] + 3*mt*mt*t*p1[0] + 3*mt*t*t*p2[0] + t**3*p3[0],
                             mt**3*p0[1] + 3*mt*mt*t*p1[1] + 3*mt*t*t*p2[1] + t**3*p3[1]))
    def _qCurveToOne(self, p1, p2):
        p0 = self.cur[-1]
        for i in range(1, self.steps + 1):
            t = i / self.steps; mt = 1 - t
            self.cur.append((mt*mt*p0[0] + 2*mt*t*p1[0] + t*t*p2[0], mt*mt*p0[1] + 2*mt*t*p1[1] + t*t*p2[1]))
    def _closePath(self): self.polys.append(self.cur); self.cur = []
    _endPath = _closePath

poly = PolyPen(glyphs); glyphs[gname].draw(poly)

def png(size: int, fill: float, radius_frac: float, name: str):
    S = size * 4
    yy, xx = np.mgrid[0:S, 0:S]
    t = ((xx + yy) / (2 * (S - 1)))[..., None]
    grad = Image.fromarray(np.round(np.array(VIOLET) + (np.array(CYAN) - np.array(VIOLET)) * t).astype("uint8"))
    # top shine
    shine = Image.new("L", (S, S), 0)
    sd = ImageDraw.Draw(shine)
    for y in range(int(S * 0.55)):
        sd.line([(0, y), (S, y)], fill=round(82 * (1 - y / (S * 0.55))))
    grad = Image.composite(Image.new("RGB", (S, S), (255, 255, 255)), grad, shine)
    w, h = xmax - xmin, ymax - ymin
    s = S * fill / max(w, h)
    tx = (S - w * s) / 2 - xmin * s
    ty = (S + h * s) / 2 + ymin * s
    # even-odd fill: XOR all contours so the glyph's counters stay open
    acc = np.zeros((S, S), dtype=bool)
    for p in poly.polys:
        layer = Image.new("1", (S, S), 0)
        ImageDraw.Draw(layer).polygon([(tx + x * s, ty - y * s) for x, y in p], fill=1)
        acc ^= np.array(layer, dtype=bool)
    mask = Image.fromarray((acc * 255).astype("uint8"))
    img = Image.composite(Image.new("RGB", (S, S), VOID), grad, mask)
    if radius_frac > 0:
        corner = Image.new("L", (S, S), 0)
        ImageDraw.Draw(corner).rounded_rectangle([0, 0, S - 1, S - 1], radius=S * radius_frac, fill=255)
        rgba = img.convert("RGBA"); rgba.putalpha(corner); img = rgba
    img.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
    print("wrote", name)

png(192, 0.56, 0.22, "icon-192.png")
png(512, 0.56, 0.22, "icon-512.png")
png(512, 0.42, 0, "maskable-512.png")       # full bleed; glyph well inside the 80% safe circle
png(180, 0.52, 0, "apple-touch-icon.png")   # iOS rounds the corners itself and needs it opaque
print("wrote icon.svg")
