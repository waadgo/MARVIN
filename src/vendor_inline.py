"""Put the third-party libraries and fonts inside the page, so it works offline.
(MARVIN 1.0: the Tailwind Play CDN script left the page; the CSS is compiled at build time, tailwind_css.py.)

Used by build.py after its checks. Each file in vendor/ is checked against the
SHA-256 recorded here (the hashes of the files the CDNs served on 2026-11-10,
cross-checked with the cdnjs SRI hashes and the npm tarball), so a changed or
corrupted copy stops the build instead of going into the page.

  library            version  licence          replaces
  three.js           r128     MIT              cdnjs three.js/r128/three.min.js
  pako               2.1.0    MIT AND Zlib     cdnjs pako/2.1.0/pako.min.js
  Lucide             0.469.0  ISC              unpkg lucide@0.469.0/dist/umd/lucide.min.js
  Inter, JetBrains Mono (latin + latin-ext)   SIL OFL 1.1   Google Fonts @import
"""
import base64
import hashlib
import os

HERE = os.path.dirname(os.path.abspath(__file__))

SCRIPTS = [
    (
        '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>',
        "three_r128.min.js",
        "9274bbcec8d96168626c732b5d31c775aa8cfb7eaa0599bec0c175908a2c1ce2",
        "three.js r128 (MIT licence, https://threejs.org), from cdnjs",
    ),
    (
        '<script src="https://cdnjs.cloudflare.com/ajax/libs/pako/2.1.0/pako.min.js"></script>',
        "pako_2.1.0.min.js",
        "ede2693a4a6a5126b9d35669062b358ecab6ae7b9b86a1cf302feb45a8514907",
        "pako 2.1.0 (MIT AND Zlib licence, https://github.com/nodeca/pako), from cdnjs",
    ),
    (
        '<script src="https://unpkg.com/lucide@0.469.0/dist/umd/lucide.min.js"></script>',
        "lucide_0.469.0.min.js",
        "5de4fffddc1b41ad1226d5e986fcc552adb8ad9efd1566e71dfdcdb664f9a6c2",
        "Lucide icons 0.469.0 (ISC licence, https://lucide.dev), from the npm package",
    ),
]

FONT_IMPORT = (
    '@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700'
    '&family=JetBrains+Mono:wght@400;500;600&display=swap");'
)
LATIN = (
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, "
    "U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"
)
LATIN_EXT = (
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, "
    "U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF"
)
# (family, weight range of the variable font, file, sha256, unicode range); the same
# files and ranges Google Fonts serves for the @import above
FONTS = [
    ("Inter", "400 700", "inter_latin-ext.woff2", "34b9c504cab7a73e37b746343a449132e56cf7b5481af2cb81dc74dcff25c956", LATIN_EXT),
    ("Inter", "400 700", "inter_latin.woff2", "3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62", LATIN),
    ("JetBrains Mono", "400 600", "jetbrainsmono_latin-ext.woff2", "db5ff4db83e580426280e9337a58dc57d3a83784a1b03ad80914651594441d52", LATIN_EXT),
    ("JetBrains Mono", "400 600", "jetbrainsmono_latin.woff2", "83c005d49d8a6a50474c73a5a36ac0468076e9c4a29da7bdb14995d80560a5be", LATIN),
]


def _read(name, sha, problems):
    data = open(os.path.join(HERE, "vendor", name), "rb").read()
    got = hashlib.sha256(data).hexdigest()
    if got != sha:
        problems.append(f"vendor/{name}: SHA-256 {got} is not the recorded {sha}")
    return data


def inline(page, problems):
    """Return the page with every CDN script and the font import replaced by inline copies."""
    for tag, name, sha, note in SCRIPTS:
        code = _read(name, sha, problems).decode("utf-8")
        if "</script" in code.lower() or "<!--" in code:
            problems.append(f"vendor/{name} contains </script or <!-- and cannot be inlined as is")
        n = page.count(tag)
        if n != 1:
            problems.append(f"inline {name}: expected 1 script tag, found {n}")
            continue
        page = page.replace(tag, f"<script>/* {note}; inlined so the page works offline */\n{code}\n</script>")
    faces = ["/* Inter and JetBrains Mono (SIL Open Font Licence 1.1), latin + latin-ext, from Google Fonts; inlined for offline use */"]
    for family, weight, name, sha, rng in FONTS:
        b64 = base64.b64encode(_read(name, sha, problems)).decode("ascii")
        faces.append(
            f"@font-face {{ font-family: '{family}'; font-style: normal; font-weight: {weight}; font-display: swap; "
            f"src: url(data:font/woff2;base64,{b64}) format('woff2'); unicode-range: {rng}; }}"
        )
    n = page.count(FONT_IMPORT)
    if n != 1:
        problems.append(f"font @import: expected 1, found {n}")
    else:
        page = page.replace(FONT_IMPORT, "\n      ".join(faces))
    # nothing may still be fetched from the network
    import re

    for rx in (r'<script[^>]*\bsrc="https?:', r'<link[^>]*\bhref="https?:', r'@import\s+url\(\s*["\']?https?:'):
        for m in re.finditer(rx, page):
            problems.append(f"still loads from the network: {page[m.start():m.start() + 120]!r}")
    return page
