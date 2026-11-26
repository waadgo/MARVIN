#!/usr/bin/env python3
"""Colour themes of MARVIN (v5.0): Dark, Light, High contrast, Dim.

Used by build.py (marker <!--@@themes@@--> in page.html). It writes two things:
  1. the Tailwind configuration (since MARVIN 1.0 a dict for the build tool, tailwind_css.py): every colour scale used by the page (slate, sky, emerald,
     amber, fuchsia, rose, indigo, cyan, teal, pink, purple, violet) and the four "ink" page
     backgrounds point at CSS variables, so the 400+ colour classes in the markup need no edit;
  2. one block of CSS variables per theme on <html data-theme="...">.

Three sets of variables, because one colour plays different roles:
  --c-<scale>-<shade>   backgrounds, rings, fills and every other use   (Tailwind "colors")
  --t-<scale>-<shade>   text                                            (Tailwind "textColor")
  --b-<scale>-<shade>   borders and dividers                            (Tailwind "borderColor")
  --x-<hex>             the fixed colours of css/app.css that are not on a Tailwind scale
The values are "R G B" triples, used as rgb(var(--c-slate-900) / 0.7).

How a theme is made: each colour is moved in OKLab (perceptual lightness L 0..1, hue kept):
  dark       the v4.6 colours; only dim text (shades 400-800) is lifted to relative luminance
             Y >= 0.30, so text keeps a contrast of at least 4.5 : 1 on the panels (slate-800)
  light      lightness turned over, L' = 1 - 0.94 (L - 0.10): dark panels become light, light
             text becomes dark; dim text is held at Y <= 0.09
  dim        a softer dark theme, L' = 0.16 + 0.72 L, colours 15 % less saturated; text Y >= 0.52
  contrast   dark panels darker (L' = 0.45 L), light colours lighter (L' = 1 - 0.3 (1 - L));
             text Y >= 0.62, borders Y >= 0.22 so every edge is seen
The slice views keep their own background (Settings > Slice background, black by default).

Text size: the Tailwind font sizes (text-xs … text-3xl, and text-fs10 / text-fs11 that replace the
v4.6 text-[10px] / text-[11px]) and every font-size of css/app.css are multiples of --ts.
"""
import json

# MARVIN 1.2 (UI Unslop): neutral architectural charcoal for `slate` and calm clinical steel-blue for `sky`
# (replacing the default blue-tinted Tailwind slate + neon cyan-sky accent) so chrome stays quiet and the
# MRI slices and scientific colourmaps carry the visual richness.
PALETTE = {
    "slate": "fafafa f4f4f5 e4e4e7 d4d4d8 a1a1aa 71717a 52525b 3a3a40 242529 17181b 0e0f11",
    "sky": "f2f6fa e3edf6 c4daf0 98bee3 6aa1d6 4985c2 356da6 285685 1f4469 173350 0f2236",
    "emerald": "ecfdf5 d1fae5 a7f3d0 6ee7b7 34d399 10b981 059669 047857 065f46 064e3b 022c22",
    "amber": "fffbeb fef3c7 fde68a fcd34d fbbf24 f59e0b d97706 b45309 92400e 78350f 451a03",
    "fuchsia": "fdf4ff fae8ff f5d0fe f0abfc e879f9 d946ef c026d3 a21caf 86198f 701a75 4a044e",
    "rose": "fff1f2 ffe4e6 fecdd3 fda4af fb7185 f43f5e e11d48 be123c 9f1239 881337 4c0519",
    "indigo": "eef2ff e0e7ff c7d2fe a5b4fc 818cf8 6366f1 4f46e5 4338ca 3730a3 312e81 1e1b4b",
    "cyan": "ecfeff cffafe a5f3fc 67e8f9 22d3ee 06b6d4 0891b2 0e7490 155e75 164e63 083344",
    "teal": "f0fdfa ccfbf1 99f6e4 5eead4 2dd4bf 14b8a6 0d9488 0f766e 115e59 134e4a 042f2e",
    "pink": "fdf2f8 fce7f3 fbcfe8 f9a8d4 f472b6 ec4899 db2777 be185d 9d174d 831843 500724",
    "purple": "faf5ff f3e8ff e9d5ff d8b4fe c084fc a855f7 9333ea 7e22ce 6b21a8 581c87 3b0764",
    "violet": "f5f3ff ede9fe ddd6fe c4b5fd a78bfa 8b5cf6 7c3aed 6d28d9 5b21b6 4c1d95 2e1065",
}
SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950]
# page backgrounds (matte neutral charcoal surfaces)
INK = {"app": "0c0d0f", "side": "121316", "bar": "141519", "well": "090a0c"}
# fixed colours of css/app.css that are not on a Tailwind scale (see csscolors.py)
EXTRA = "090b10 0b101b 0b1220 0c2a3d 0e1522 111827 121f31 122336 153a51 17263a 253247 273449 293548".split()
THEMES = ["dark", "light", "dim", "contrast"]
THEME_NAMES = {"dark": "Dark", "light": "Light", "dim": "Dim", "contrast": "High contrast"}


# ---------------------------------------------------------------- colour maths
def hex_rgb(h):
    return [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def gam(c):
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def to_oklab(rgb):
    r, g, b = (lin(c) for c in rgb)
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return [
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    ]


def from_oklab_lin(L, a, b):
    l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ]


def from_oklab(L, a, b):
    """sRGB 0..1 of an OKLab colour; the chroma is reduced until it fits in sRGB."""
    L = min(1.0, max(0.0, L))
    k = 1.0
    for _ in range(40):
        rgb = from_oklab_lin(L, a * k, b * k)
        if all(-1e-6 <= c <= 1 + 1e-6 for c in rgb):
            break
        k *= 0.92
    return [gam(min(1.0, max(0.0, c))) for c in rgb]


def lum(rgb):
    r, g, b = (lin(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def with_lum(lab, target, up):
    """Move L until the relative luminance reaches the target (up: at least, else at most)."""
    L, a, b = lab
    lo, hi = (L, 1.0) if up else (0.0, L)
    if up and lum(from_oklab(L, a, b)) >= target:
        return lab
    if not up and lum(from_oklab(L, a, b)) <= target:
        return lab
    for _ in range(40):
        mid = (lo + hi) / 2
        y = lum(from_oklab(mid, a, b))
        if (y >= target) == up:
            hi, lo = (mid, lo) if up else (hi, mid)
        else:
            lo, hi = (mid, hi) if up else (lo, mid)
    return [hi if up else lo, a, b]


def triple(rgb):
    return " ".join(str(round(c * 255)) for c in rgb)


# ---------------------------------------------------------------- the four themes
def move(theme, lab):
    L, a, b = lab
    if theme == "light":
        return [1 - 0.94 * (L - 0.10), a, b]
    if theme == "dim":
        return [0.16 + 0.72 * L, a * 0.85, b * 0.85]
    if theme == "contrast":
        return [L * 0.45 if L < 0.5 else 1 - 0.3 * (1 - L), a, b]
    return [L, a, b]


def colour(theme, hx, role, shade=None):
    """role: 'c' (background and other), 't' (text), 'b' (border)."""
    lab = move(theme, to_oklab(hex_rgb(hx)))
    light_text = shade is None or shade <= 700  # light text on dark panels in the dark theme
    if role == "t":
        if theme == "dark" and shade is not None and 400 <= shade <= 800:
            lab = with_lum(lab, 0.30, True)
        elif theme == "light" and shade is not None and 400 <= shade <= 800:
            lab = with_lum(lab, 0.09, False)
        elif theme == "dim" and light_text:
            lab = with_lum(lab, 0.52, True)
        elif theme == "contrast" and light_text:
            lab = with_lum(lab, 0.62, True)
    if role == "b" and theme == "contrast":
        lab = with_lum(lab, 0.22, True)
    return triple(from_oklab(*lab))


def variables(theme):
    out = []
    for fam, hexes in PALETTE.items():
        for shade, hx in zip(SHADES, hexes.split()):
            for role in "ctb":
                out.append(f"--{role}-{fam}-{shade}: {colour(theme, hx, role, shade)};")
    for name, hx in INK.items():
        out.append(f"--c-ink-{name}: {colour(theme, hx, 'c')};")
    for hx in EXTRA:
        out.append(f"--x-{hx}: {colour(theme, hx, 'c')};")
    white = {"dark": "255 255 255", "dim": "255 255 255", "contrast": "255 255 255", "light": "8 12 20"}[theme]
    out.append(f"--t-white: {white};")
    # colours read by the canvas code (colour bar, histogram, 1D profile) and the slice bar
    out.append(f"--canvas-panel: {colour(theme, '0e0f11', 'c')};")
    out.append(f"--canvas-empty: {colour(theme, '111215', 'c')};")
    out.append(f"--canvas-text: {colour(theme, 'a1a1aa', 't', 400)};")
    out.append(f"--canvas-line: {colour(theme, '6aa1d6', 'c')};")
    out.append(f"--canvas-hist: {colour(theme, '6aa1d6', 'c')};")
    out.append(f"--canvas-grid: {colour(theme, 'a1a1aa', 'c')};")
    out.append(f"--color-scheme: {'light' if theme == 'light' else 'dark'};")
    dpc = [
        ("bg", "0c0d0f", "c", None),  # behind the canvas (the window)
        ("panel", "141518", "c", None),  # floating bars, cards, pop-overs
        ("panel2", "1c1d21", "c", None),  # fields, selected chips, the histogram's ground
        ("line", "2c2e34", "b", None),  # hair lines between groups and around floating parts
        ("text", "eaeaea", "t", None),  # names and values
        ("muted", "a1a4ab", "t", 400),  # secondary text: labels of fields, card heads
        ("faint", "868991", "t", 500),  # quietest text: file numbers, voxel indices, units
        ("accent", "6aa1d6", "c", None),  # restrained clinical steel-blue accent
        ("accent-text", "8ebae6", "t", 400),  # accent as text on a tinted ground
        ("on-accent", "0c1118", "c", None),  # text on a solid accent fill
        ("target", "e5ae5b", "t", 400),  # the target volume in Register
        ("target-fill", "e5ae5b", "c", None),  # the target's tint behind its T
        ("ok", "54ba8f", "c", None),  # saved indicator
        ("badge", "2c2e35", "c", None),  # key badge on a tool button
        ("badge-text", "c8cbd2", "t", 300),  # key badge letter
    ]
    for name, hx, role, shade in dpc:
        out.append(f"--dpc-{name}: {colour(theme, hx, role, shade)};")
    # the shadow under floating parts stays dark in every theme (turned over, it would be white in Light)
    out.append(f"--dpc-shadow: {'40 48 64' if theme == 'light' else '0 0 0'};")
    return out


def css():
    blocks = []
    for th in THEMES:
        sel = ':root, :root[data-theme="dark"]' if th == "dark" else f':root[data-theme="{th}"]'
        blocks.append(f"      {sel} {{\n        " + "\n        ".join(variables(th)) + "\n      }")
    return "\n".join(blocks) + "\n      :root { color-scheme: var(--color-scheme); }\n"


def tailwind_theme():
    """Return the Tailwind configuration of the page as a dict: {"darkMode": ..., "theme": {"extend": ...}}.

    MARVIN 1.0 (LP3): this is the object the Play CDN script used to receive as `tailwind.config`; since
    MARVIN 1.0 tailwind_css.py writes it to tailwind/build_theme.json for the tailwindcss build tool.
    """
    def scale(prefix):
        d = {fam: {str(s): f"rgb(var(--{prefix}-{fam}-{s}) / <alpha-value>)" for s in SHADES} for fam in PALETTE}
        return d

    colors = scale("c")
    colors["ink"] = {k: f"rgb(var(--c-ink-{k}) / <alpha-value>)" for k in INK}
    text = scale("t")
    text["white"] = "rgb(var(--t-white) / <alpha-value>)"
    border = scale("b")
    # text size (Settings: S, M, L, XL = 87.5, 100, 115, 130 %): every font size is a multiple of --ts
    ts = lambda v: f"calc({v} * var(--ts, 1))"
    sizes = {"fs10": ts("10px"), "fs11": ts("11px")}
    for k, (fs, lh) in {"xs": ("0.75rem", "1rem"), "sm": ("0.875rem", "1.25rem"), "base": ("1rem", "1.5rem"), "lg": ("1.125rem", "1.75rem"),
                        "xl": ("1.25rem", "1.75rem"), "2xl": ("1.5rem", "2rem"), "3xl": ("1.875rem", "2.25rem")}.items():
        sizes[k] = [ts(fs), {"lineHeight": ts(lh)}]
    cfg = {"darkMode": "class", "theme": {"extend": {"colors": colors, "textColor": text, "borderColor": border, "divideColor": border, "fontSize": sizes}}}
    return cfg


def tailwind_config():
    """The configuration as the JavaScript statement the Play CDN script read (kept for reference; unused since MARVIN 1.0)."""
    return "tailwind.config = " + json.dumps(tailwind_theme(), separators=(",", ":")) + ";"


def marker_html():
    # MARVIN 1.0 (LP3): only the theme variables; the Tailwind CSS itself is compiled at build time
    # (tailwind_css.py) and put at the end of <head> (marker <!--@@tailwind_css@@-->)
    return "<style id=\"dpThemes\">\n" + css() + "    </style>"


if __name__ == "__main__":
    for th in THEMES:
        print(th, [v for v in variables(th) if "slate-900" in v or "slate-500" in v or "ink-app" in v])
