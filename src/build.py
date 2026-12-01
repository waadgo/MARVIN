#!/usr/bin/env python3
"""Build MARVIN (dist.html) from one source tree.

Run from this folder:  python3 build.py          (self-contained page, libraries and fonts inside)
                       python3 build.py --cdn    (the same, loading the libraries from their CDNs)

Inputs (since v5.0 the page is edited directly; there is no v3.0 page to patch any more):
  page.html      the page: head, markup of every panel and dialog, the Instructions text. Markers:
                   <!--@@include css/app.css@@-->   the styles
                   <!--@@include js/*.js@@-->       every file in js/, in file-name order, one blank line between
                   <!--@@jsfive@@-->                the HDF5 reader (vendor/jsfive-0.4.2-hdf5.js + jsfive_patch.py)
                   <!--@@examples_panel@@-->        the Examples tab (examples.py + examples/*.jpg)
                   <!--@@about_panel@@-->           the About tab (about.py + licenses/)
                   <!--@@themes@@-->                Tailwind colour scales as CSS variables, the four themes (themes.py)
                   <!--@@tailwind_css@@-->          the compiled Tailwind CSS (tailwind_css.py + tailwind/, MARVIN 1.0)
                   @@VERSION@@                      the version number
  css/app.css    the styles
  js/*.js        the code (00_head … 01g come from the v3.0 page, 02 … from v3.1 onward)
Output: dist.html and THIRD_PARTY_NOTICES.md, plus a report of definition checks.
"""
import glob
import re
import sys

import about as AB
import examples as EX
import jsfive_patch
import tailwind_css
import themes

VERSION = "1.6.1"
# MARVIN 1.6: Processing Tools workspace tab beside Display and Register (enabled by default only when
# launched from the terminal launcher), sharing Display's slice views, open layers, and segmentation
# editor; hybrid on-demand Apptainer/Singularity container catalog (FONDUE v1.6, RAVEN v1.6, GOUHFI,
# FastSurferVINN --seg_only, standalone Apache-2.0 SynthSeg, BISON, native microSAM, and 5-fold
# microSAM_neun ensemble outputting both binary raw + AIS watershed masks); manual terminal container
# management (--list-tools, --download-tools, --register-tool, --tools-dir); GPU auto-detection (--nv)
# with CPU fallback, transparent MINC 1 -> MINC 2 conversion, browser-dropped file staging, live log
# streaming, cancel, automatic output loading (immune to /api/stat tracker blockers), instant chaining,
# one-click Fine-tune in Display, and provenance/BibTeX export.
VERSION_DATE = "1 December 2026"

problems = []
mods = {f: open(f, encoding="utf-8").read() for f in sorted(glob.glob("js/*.js"))}


def put(text, marker, new):
    n = text.count(marker)
    if n != 1:
        problems.append(f"marker {marker}: expected 1, found {n}")
        return text
    return text.replace(marker, new)


tpl = open("page.html", encoding="utf-8").read()
for m in re.finditer(r"<!--@@include ([\w./-]+)@@-->\n", tpl):
    if m.group(1) != "js/*.js":
        tpl = put(tpl, m.group(0), open(m.group(1), encoding="utf-8").read())
tpl = put(tpl, "<!--@@include js/*.js@@-->\n", "\n".join(mods.values()))
tpl = put(tpl, "<!--@@jsfive@@-->", "<script>\n" + jsfive_patch.patched_source() + "\n</script>")
tpl = put(tpl, "<!--@@themes@@-->", themes.marker_html())
tpl = put(tpl, "<!--@@examples_panel@@-->", EX.examples_panel())
tpl = put(tpl, "<!--@@about_panel@@-->", AB.about_panel(VERSION, VERSION_DATE))
problems += [f"Examples screenshot missing: examples/{f}" for f in EX.MISSING]
tpl = tpl.replace("@@VERSION@@", VERSION)
# MARVIN 1.0 (LP3): the Tailwind CSS is compiled at build time from the assembled page (tailwind_css.py runs the
# tailwindcss 3.4.17 tool of tailwind/; Node.js needed) and goes last in <head>, where the 5.0d Play script put it
tpl = put(tpl, "<!--@@tailwind_css@@-->", tailwind_css.style_element(tailwind_css.compile_css(tpl, problems)))
if re.search(r"<!--@@\w|@@VERSION@@", tpl):
    problems.append("a marker was left in the page")
for f, t in mods.items():
    if not t.endswith("\n"):
        problems.append(f"{f} must end with a newline")
out = tpl
page = out[: out.index("<script>\n      /****")]

# ================================================================= checks
js = out[out.index("<script>\n      /****") : out.rindex("</script>")]
fn_defs = re.findall(r"^      (?:async )?function (\w+)\(", js, re.M)
var_defs = re.findall(r"^      (?:const|let|var|class) (\w+)", js, re.M)
multi = re.findall(r"^      let (\w+),\s*\n?\s*(\w+)", js, re.M)
dups = sorted({n for n in fn_defs + var_defs if (fn_defs + var_defs).count(n) > 1})
if dups:
    problems.append(f"duplicate top-level definitions: {dups}")
defined = set(fn_defs) | set(var_defs) | {x for pair in multi for x in pair}
# also names declared in comma lists: "let a, b, c;" spanning lines
for m in re.finditer(r"^      (?:let|const) ([^;=]+?)(?:;|=)", js, re.M):
    for name in re.findall(r"\b([A-Za-z_]\w*)\b", m.group(1)):
        defined.add(name)

# inline handlers in the markup
handlers = re.findall(r'\bon[a-z]+="([^"]*)"', out)
called = set()
for h in handlers:
    for name in re.findall(r"(?<![\.\w$])([A-Za-z_]\w*)\s*\(", h):
        called.add(name)
skip = {"event", "Number", "parseInt", "History", "if", "confirm"}
missing = sorted(n for n in called - skip if n not in defined)
if missing:
    problems.append(f"inline handlers call undefined functions: {missing}")
for m in re.finditer(r"History\.(\w+)\(", out):
    if not re.search(rf"\b{m.group(1)}\s*[,:]|\b{m.group(1)}\s*\}}", mods["js/09_history.js"][-3000:]):
        problems.append(f"History.{m.group(1)} not exported")

# ids used from JS that are not in the markup
ids_js = set(re.findall(r'getElementById\(\s*["\']([\w-]+)["\']\s*\)', js))
ids_html = set(re.findall(r'\bid="([\w-]+)"', out))
id_missing = sorted(i for i in ids_js - ids_html)
dup_ids = sorted({i for i in re.findall(r'\bid="([\w-]+)"', page) if re.findall(r'\bid="([\w-]+)"', page).count(i) > 1})
if dup_ids:
    problems.append(f"duplicate element ids: {dup_ids}")

for leftover in ("LABEL_DEFS", "rawT1", "activeStrokeDiffs", "animate3D", "offscreenCtx", "applyParsedFileToWorkspace"):
    if re.search(rf"\b{leftover}\b", js):
        problems.append(f"leftover reference: {leftover}")

# calls to names defined nowhere (any indentation); a review list, not a hard failure
BUILTINS = set("""if for while switch catch function return typeof await async new super import delete void in of
Math Number String Boolean Array Object JSON Date Promise Error TypeError RangeError Map Set WeakMap WeakSet Symbol RegExp
Intl Proxy Reflect BigInt Float32Array Float64Array Int8Array Int16Array Int32Array Uint8Array Uint16Array Uint32Array
Uint8ClampedArray BigInt64Array BigUint64Array DataView ArrayBuffer SharedArrayBuffer parseInt parseFloat isNaN isFinite
setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame alert confirm prompt fetch
Blob File FileReader URL URLSearchParams TextEncoder TextDecoder structuredClone queueMicrotask CompressionStream DecompressionStream
Response Request ReadableStream WritableStream TransformStream Worker Image ImageData OffscreenCanvas createImageBitmap
getComputedStyle matchMedia encodeURIComponent decodeURIComponent atob btoa ResizeObserver MutationObserver
IntersectionObserver Event CustomEvent PointerEvent KeyboardEvent DOMMatrix Path2D AbortController escape unescape
WebGLRenderingContext WebGL2RenderingContext Notification FormData Headers XMLHttpRequest Node Element HTMLElement
eval require define constructor""".split())
import jsstrip

jss = jsstrip.strip(js)
def_names = set(re.findall(r"\bfunction\s*\*?\s*(\w+)\s*\(", jss))
def_names |= set(re.findall(r"\b(?:const|let|var|class)\s+(\w+)", jss))
for m in re.finditer(r"\b(?:const|let|var)\s*[\[{]([^\]}=]*)[\]}]", jss):
    def_names |= set(re.findall(r"(?<![:\w])(\w+)\s*(?=[,}\]=]|$)", m.group(1) + ","))
for m in re.finditer(r"\b(?:const|let|var)\s+([^;]*?);", jss):
    def_names |= set(re.findall(r"(?:^|,)\s*(\w+)\s*(?==|,|$)", m.group(1)))
def_names |= set(re.findall(r"^\s*(?:async\s+)?(\w+)\s*\([^)]*\)\s*\{", jss, re.M))  # method shorthand
for m in re.finditer(r"\(([^()]*)\)\s*=>|function\s*\w*\s*\(([^()]*)\)", jss):
    def_names |= set(re.findall(r"\b(\w+)\b", (m.group(1) or m.group(2) or "")))
def_names |= set(re.findall(r"\b(\w+)\s*=>", jss))
def_names |= set(re.findall(r"catch\s*\((\w+)\)", jss))
calls = set(re.findall(r"(?<![\.\w$])([A-Za-z_$][\w$]*)\s*\(", jss))
undefined_calls = sorted(c for c in calls - BUILTINS - def_names if not c[0].isdigit())
# offline: the libraries and fonts go inside the page (after the checks above, which
# look at MARVIN's own code only); "python3 build.py --cdn" keeps the CDN links
if "--cdn" not in sys.argv:
    import vendor_inline

    out = vendor_inline.inline(out, problems)
open("dist.html", "w", encoding="utf-8").write(out)
open("THIRD_PARTY_NOTICES.md", "w", encoding="utf-8").write(AB.notices_md(VERSION))
print(f"dist.html: {len(out):,} bytes, {out.count(chr(10)):,} lines")
print("ids used in JS but not in the static markup:", id_missing)
print("calls to names defined nowhere (review):", undefined_calls)
if problems:
    print("PROBLEMS:")
    for p in problems:
        print("  -", p)
    sys.exit(1)
print("checks OK")
