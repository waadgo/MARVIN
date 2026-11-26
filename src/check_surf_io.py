#!/usr/bin/env python3
"""Command-line check of DisplayPad's surface and MGH readers and writers (js/31_surf_io.js).

The JavaScript really runs in a browser: the script writes a small page with the test files (as base64)
next to copies of 31_surf_io.js and pako in <DP_TMP>/surf_check/, opens it in a headless Chrome (own
profile "surf_check_profile") and reads the results back from the page (--dump-dom). The references are
nibabel and numpy, plus FreeSurfer and minc-toolkit programs when they are installed.

Checks (one PASS / FAIL line each):
  a. FreeSurfer surfaces written by nibabel (with and without the volume footer, and the old quadrangle
     files FF FF FF / FF FF FD written here byte by byte): vertices bit for bit (float32), faces, stamp and
     footer exactly as nibabel.freesurfer.read_geometry reads them; a damaged footer is reported, not fatal;
  b. surface RAS -> scanner RAS: a conformed footer gives a shift by c_ras; an oblique, non-cubic footer
     gives nibabel's MGHHeader.get_affine() @ inv(get_vox2ras_tkr()) within 1e-4 mm on the vertices;
     FreeSurfer's mris_convert --to-scanner agrees within 1e-4 mm; its scanner-space output (footer codes
     2 1 20) is read as useRealRAS;
  c. per-vertex files (new and old curv format) bit for bit as read_morph_data;
  d. .annot (colour-table version 2 written by nibabel.write_annot, and the old table layout written here):
     labels, stored values and colour table as read_annot;
  e. GIFTI (.surf, .shape, .func, .label) in ASCII, Base64Binary, GZipBase64Binary, little- and big-endian,
     row- and column-major, FLOAT32 / INT32 / UINT8, with transform, metadata and label table, as
     nibabel.load reads them; a FreeSurfer-written GIFTI as well;
  f. MNI .obj made by minc-toolkit (create_tetra, ASCII; convert_object, binary) against the file text
     and bicobj2vtk; Wavefront .obj (quads, a/t/n corners, negative numbers) against a numpy fan split;
  g. MGH / MGZ written by nibabel: every voxel type (uint8, int16, int32, float32), odd sizes, several
     frames, gzip or not: voxels bit for bit, vox2ras and tkr matrices, voxel sizes, scan parameters;
     goodRASflag 0 as FreeSurfer's mri_info reads it (the default) and as nibabel reads it (option);
     mghLayoutInfo gives the app's volume description;
  h. writers: FreeSurfer surface (with footer) and curv read by nibabel (and mris_convert --to-scanner),
     GIFTI (Base64Binary, GZipBase64Binary, transform) read by nibabel (and mris_convert), MNI .obj read
     by minc-toolkit (print_n_polygons, bicobj2vtk, convert_object), binary STL parsed with numpy;
  i. refusals with plain-English messages: cut-short files, wrong magic numbers, unsupported GIFTI data
     type, external GIFTI data, unsupported MGH voxel type, non-polygon MNI objects;
  j. surfDetectFormat names every test file correctly;
  k. time to read a 300,000-vertex FreeSurfer surface and a 256^3 float32 .mgz in Chrome.
Checks that need FreeSurfer or minc-toolkit print "SKIP ..." (not counted) when the programs are missing.

Inputs:  js/31_surf_io.js and vendor/pako_2.1.0.min.js (next to this script). ALL test data
         are synthetic, made here with numpy / nibabel from seeded random numbers (--seed) or with
         minc-toolkit's create_tetra from seeded parameters; no FreeSurfer subject, no participant data.
Outputs: scratch files with fixed names in testout/surf/ (overwritten on every run; nothing else is
         deleted) and the generated page in <DP_TMP>/surf_check/. Printed: one line per check, the last
         line exactly "cli_surf_io: <n> checks, <f> failed". Exit code 0 only when nothing failed.
Conventions: millimetres, RAS. Surface RAS = FreeSurfer's tkregister RAS; scanner RAS = the volume
         header's world (MGH vox2ras). Voxel (i, j, k): i = first (fastest) file axis.
Dependencies: Python with numpy, scipy and nibabel (for example FreeSurfer's fspython, or a conda
         environment), Google Chrome; optional FreeSurfer (mris_convert, mri_info) and minc-toolkit
         (create_tetra, convert_object, bicobj2vtk, print_n_polygons).
Example:
  cd src && . ./env.sh && "$DP_PYTHON" check_surf_io.py
  cd src && . ./env.sh && "$DP_PYTHON" check_surf_io.py --seed 7      (other random data)
"""
import argparse
import base64
import html
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import warnings

import nibabel as nib
import numpy as np
from nibabel import gifti
from nibabel.freesurfer import io as fsio
from nibabel.freesurfer.mghformat import MGHHeader
from nibabel.nifti1 import data_type_codes, intent_codes, xform_codes


def windows_temp_folders():
    """The Windows temp folder (%TEMP%) for a run on WSL without env.sh: (as WSL sees it, as Windows sees it).

    cmd.exe prints %TEMP% as a Windows path (started in /mnt/c, so cmd.exe does not warn about a Linux
    working folder); wslpath -u turns it into the /mnt/c/... folder that this script writes into. When
    either program fails, Windows' own C:\\Windows\\Temp is returned. Example result: ("/mnt/c/Windows/Temp", "C:\\Windows\\Temp")
    when %TEMP% is C:\\Windows\\Temp (a user's own temp folder lies below AppData\\Local).
    """
    try:
        printed = subprocess.run(["cmd.exe", "/c", "echo %TEMP%"], cwd="/mnt/c", capture_output=True, text=True, timeout=30)
        windows_folder = printed.stdout.strip()
        converted = subprocess.run(["wslpath", "-u", windows_folder], capture_output=True, text=True, timeout=30)
        wsl_folder = converted.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        windows_folder, wsl_folder = "", ""
    if not windows_folder or not wsl_folder:
        return "/mnt/c/Windows/Temp", "C:\\Windows\\Temp"
    return wsl_folder, windows_folder


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_WORK_DIR = os.path.join(SCRIPT_DIR, "testout", "surf")
MODULE_PATH = os.path.join(SCRIPT_DIR, "js", "31_surf_io.js")
PAKO_PATH = os.path.join(SCRIPT_DIR, "vendor", "pako_2.1.0.min.js")
# Platform: env.sh sets DP_PLATFORM, DP_CHROME, DP_TMP, DP_TMP_CHROME, DP_MINC_BIN and DP_FREESURFER_HOME.
# Without them (script started by hand): the WSL platform, the MINC tools on the PATH and the Windows temp
# folder (windows_temp_folders, below).
PLATFORM = os.environ.get("DP_PLATFORM", "wsl")
DEFAULT_CHROME = os.environ.get("DP_CHROME", "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe")
# The minc-toolkit folder: DP_MINC_BIN (set by env.sh), else the folder of mincinfo on the PATH, else
# /usr/local/bin (where the programs are then simply not found, and the checks say so).
DEFAULT_MINC_BIN = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")
DEFAULT_FREESURFER_HOME = os.environ.get("DP_FREESURFER_HOME") or os.environ.get("FREESURFER_HOME") or "/usr/local/freesurfer"
# The page lives in a temp folder that Chrome can open as a file:// URL (the Windows temp folder on WSL).
if "DP_TMP" in os.environ and "DP_TMP_CHROME" in os.environ:
    TMP_SHELL = os.environ["DP_TMP"]
    TMP_CHROME = os.environ["DP_TMP_CHROME"]
else:
    TMP_SHELL, TMP_CHROME = windows_temp_folders()
PAGE_DIR = os.path.join(TMP_SHELL, "surf_check")
if PLATFORM == "wsl":
    PAGE_URL = "file:///" + TMP_CHROME.replace("\\", "/") + "/surf_check/page.html"
    # Own profile name; the app's test Chromes use dp_test_profile* and are never touched here.
    CHROME_PROFILE = TMP_CHROME + "\\surf_check_profile"
else:
    PAGE_URL = "file://" + os.path.join(TMP_CHROME, "surf_check", "page.html")
    CHROME_PROFILE = os.path.join(TMP_CHROME, "surf_check_profile")
CHROME_TIMEOUT_S = 300
# Sizes of the timing inputs (the task's numbers: a large cortical surface, a conformed volume)
BIG_SURFACE_VERTICES = 300_000
BIG_VOLUME_SIZE = 256
# Time limits in Chrome, ms per read (median of the repeats). Measured on a Linux workstation (headless Chrome,
# 2026-11-12): 11 ms for the 300,000-vertex surface (10.8 MB) and 235 ms for the 256^3 float32 .mgz
# (inflate 1.4 MB -> 67 MB with pako, then byte swap). The limits are what a user accepts when opening
# a file (a quarter of a second for a surface, two seconds for a 67 MB volume); they are about 20 and
# 8 times the measurement, so a slower laptop (Windows Chrome) or a busy machine passes,
# while a reader that copies the data number by number through generic code paths fails.
TIME_LIMIT_SURFACE_MS = 250
TIME_LIMIT_MGZ_MS = 2000

# Runs inside the page: each call names one operation; the results go into <pre id="out">.
# Binary data travel as base64 of little-endian bytes ({dtype, length, b64}); atob / btoa are the
# browser's own, so the module's base64 code is not used to check itself.
RUNNER_JS = r"""
(function () {
  function fromB64(text) {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let k = 0; k < binary.length; k++) out[k] = binary.charCodeAt(k);
    return out;
  }
  function toB64(u8) {
    const parts = [];
    for (let k = 0; k < u8.length; k += 32768) parts.push(String.fromCharCode.apply(null, u8.subarray(k, k + 32768)));
    return btoa(parts.join(""));
  }
  function pack(a) {
    if (!a) return null;
    return { dtype: a.constructor.name, length: a.length, b64: toB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)) };
  }
  // sum over 32-bit words of word * (index * 2654435761 + 1), modulo 2^32 (the same in check_surf_io.py)
  function hash32(a) {
    const w = new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
    let h = 0;
    for (let i = 0; i < w.length; i++) {
      const m = (Math.imul(i, 2654435761) + 1) >>> 0;
      h = (h + Math.imul(w[i], m)) >>> 0;
    }
    return h;
  }
  function surfaceResult(s) {
    return {
      format: s.format, nVertices: s.nVertices, nFaces: s.nFaces, createdBy: s.createdBy, volumeInfo: s.volumeInfo,
      useRealRAS: s.useRealRAS, coordinateSpace: s.coordinateSpace, footerProblem: s.footerProblem, warnings: s.warnings,
      vertices: pack(s.vertices), faces: pack(s.faces),
    };
  }
  function giiResult(g) {
    return {
      version: g.version, numberOfDataArrays: g.numberOfDataArrays, metadata: g.metadata, labelTable: g.labelTable, warnings: g.warnings,
      dataArrays: g.dataArrays.map((d) => ({
        intent: d.intent, intentCode: d.intentCode, dataType: d.dataType, dims: d.dims, encoding: d.encoding, endian: d.endian,
        arrayIndexingOrder: d.arrayIndexingOrder, metadata: d.metadata, transforms: d.transforms, data: pack(d.data),
      })),
    };
  }
  function objResult(o) {
    return {
      format: o.format, nVertices: o.nVertices, nFaces: o.nFaces, nPolygons: o.nPolygons, colourFlag: o.colourFlag,
      surfaceProperties: o.surfaceProperties, vertices: pack(o.vertices), faces: pack(o.faces),
      normals: pack(o.normals), colours: pack(o.colours),
    };
  }
  function mghResult(m, withData) {
    const out = {};
    for (const key of Object.keys(m)) if (key !== "data") out[key] = m[key];
    out.data = withData ? pack(m.data) : null;
    out.dataType = m.data.constructor.name;
    out.layout = mghLayoutInfo(m, "test." + m.format);
    return out;
  }
  const READERS = {
    surfReadFreeSurfer, surfReadCurv, surfReadAnnot, giiRead, surfReadObj, mghRead,
    giiReadText: (bytes) => giiRead(new TextDecoder("utf-8").decode(bytes)),
  };
  function runOne(c) {
    const bytes = c.b64 !== undefined ? fromB64(c.b64) : null;
    if (c.op === "platform") return { littleEndian: SURF_PLATFORM_LITTLE_ENDIAN };
    if (c.op === "fsRead") {
      const s = surfReadFreeSurfer(bytes);
      const out = surfaceResult(s);
      try { out.toScanner = surfSurfaceToScanner(s); } catch (e) { out.toScanner = { thrown: String(e.message) }; }
      return out;
    }
    if (c.op === "forVolume") return surfTkrToScannerForVolume(c.dims, c.vox2ras);
    if (c.op === "curvRead") {
      const r = surfReadCurv(bytes);
      return { format: r.format, nVertices: r.nVertices, nFaces: r.nFaces, values: pack(r.values), warnings: r.warnings };
    }
    if (c.op === "annotRead") {
      const r = surfReadAnnot(bytes);
      return { format: r.format, nVertices: r.nVertices, labels: pack(r.labels), values: pack(r.values), colorTable: r.colorTable, colorTableFile: r.colorTableFile, warnings: r.warnings };
    }
    if (c.op === "giiRead") {
      const g = giiRead(c.asString ? new TextDecoder("utf-8").decode(bytes) : bytes);
      const out = giiResult(g);
      if (c.surface) {
        const s = giiSurface(g);
        out.surface = { vertices: pack(s.vertices), faces: pack(s.faces), nVertices: s.nVertices, nFaces: s.nFaces, transforms: s.transforms };
      }
      return out;
    }
    if (c.op === "objRead") return objResult(surfReadObj(bytes));
    if (c.op === "mghRead") return mghResult(mghRead(bytes, c.opts || {}), true);
    if (c.op === "detect") return surfDetectFormat(bytes, c.filename);
    if (c.op === "refuse") {
      READERS[c.reader](bytes);
      return { notThrown: true };
    }
    // ---------- writers: inputs are little-endian float32 vertices and uint32 faces ----------
    const vertices = c.vertices ? new Float32Array(fromB64(c.vertices).buffer) : null;
    const faces = c.faces ? new Uint32Array(fromB64(c.faces).buffer) : null;
    if (c.op === "fsWrite") {
      const opts = { createdBy: c.createdBy };
      if (c.volume) opts.volumeInfo = surfVolumeInfoFromVolume(c.volume.dims, c.volume.vox2ras, c.volume.filename);
      if (c.useRealRAS) opts.useRealRAS = true;
      const written = surfWriteFreeSurfer(vertices, faces, opts);
      const back = surfReadFreeSurfer(written);
      const out = { bytes: toB64(written), volumeInfo: opts.volumeInfo || null, readBack: surfaceResult(back) };
      try { out.toScanner = surfSurfaceToScanner(back); } catch (e) { out.toScanner = { thrown: String(e.message) }; }
      return out;
    }
    if (c.op === "curvWrite") {
      const values = new Float32Array(fromB64(c.values).buffer);
      const written = surfWriteCurv(values, { nFaces: c.nFaces });
      return { bytes: toB64(written), readBack: pack(surfReadCurv(written).values) };
    }
    if (c.op === "giiWrite") {
      const text = giiWriteSurface(vertices, faces, { encoding: c.encoding, transform: c.transform, metadata: c.metadata, pointsetMetadata: c.pointsetMetadata });
      const back = giiSurface(giiRead(text));
      return { text, readBack: { vertices: pack(back.vertices), faces: pack(back.faces), transforms: back.transforms } };
    }
    if (c.op === "objWrite") {
      const text = surfWriteMniObj(vertices, faces, { colour: c.colour });
      return { text, readBack: objResult(surfReadObj(text)) };
    }
    if (c.op === "stlWrite") return { bytes: toB64(surfWriteStl(vertices, faces)) };
    if (c.op === "time") {
      const times = [];
      let result = null;
      for (let r = 0; r < c.repeats; r++) {
        result = null;
        const t0 = performance.now();
        result = c.reader === "fs" ? surfReadFreeSurfer(bytes) : mghRead(bytes);
        times.push(performance.now() - t0);
      }
      const sorted = times.slice().sort((a, b) => a - b);
      const out = { times, median: sorted[Math.floor(sorted.length / 2)], inputBytes: bytes.length };
      if (c.reader === "fs") Object.assign(out, { nVertices: result.nVertices, nFaces: result.nFaces, verticesHash: hash32(result.vertices), facesHash: hash32(result.faces) });
      else Object.assign(out, { dims: result.dims, nframes: result.nframes, dtype: result.dtype, dataHash: hash32(result.data), vox2ras: result.vox2ras });
      return out;
    }
    throw new Error("unknown op " + c.op);
  }
  const out = {};
  for (const call of window.surfCheckCalls) {
    try {
      out[call.id] = runOne(call);
    } catch (e) {
      out[call.id] = { thrown: String((e && e.message) || e), isError: e instanceof Error };
    }
  }
  document.getElementById("out").textContent = JSON.stringify(out);
})();
"""

PAGE_HTML = """<!doctype html>
<html><head><meta charset="utf-8"><title>surf check</title></head>
<body><pre id="err"></pre><pre id="out">not run</pre>
<script>window.onerror = function (m, s, l) { document.getElementById("err").textContent += m + " (" + s + ":" + l + ")\\n"; };</script>
<script src="pako_2.1.0.min.js"></script>
<script src="31_surf_io.js"></script>
<script src="calls.js"></script>
<script src="runner.js"></script>
</body></html>
"""

CHECK_LINES = []


def report(passed, text):
    """Print one PASS / FAIL line and remember the outcome."""
    CHECK_LINES.append(bool(passed))
    print(("PASS " if passed else "FAIL ") + text, flush=True)


def skip(text):
    """Print a SKIP line (a check that needs a program that is not installed); not counted."""
    print("SKIP " + text, flush=True)


# ============================================================ running the JavaScript
def stop_check_chromes():
    """Stop only the Chrome processes started with the surf_check_profile (never the app's test Chromes)."""
    command = (
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | "
        "Where-Object { $_.CommandLine -like '*surf_check_profile*' } | "
        "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
    )
    if PLATFORM == "wsl":
        subprocess.run(["powershell.exe", "-NoProfile", "-Command", command], capture_output=True, timeout=60)
    else:
        # Linux: only this user's processes (-u) whose command line (-f) names the surf_check profile
        subprocess.run(["pkill", "-u", os.environ.get("USER", ""), "-f", "--", "user-data-dir=[^ ]*surf_check_profile"], capture_output=True, timeout=60)


def run_js_in_chrome(calls, chrome_path):
    """Run the calls in a headless Chrome page that loads pako and js/31_surf_io.js.

    calls: list of {"id", "op", ...} (see RUNNER_JS). Returns {id: result} as JSON values.
    """
    os.makedirs(PAGE_DIR, exist_ok=True)
    shutil.copyfile(MODULE_PATH, os.path.join(PAGE_DIR, "31_surf_io.js"))
    shutil.copyfile(PAKO_PATH, os.path.join(PAGE_DIR, "pako_2.1.0.min.js"))
    with open(os.path.join(PAGE_DIR, "calls.js"), "w", encoding="utf-8") as f:
        f.write("window.surfCheckCalls = " + json.dumps(calls) + ";\n")
    with open(os.path.join(PAGE_DIR, "runner.js"), "w", encoding="utf-8") as f:
        f.write(RUNNER_JS)
    with open(os.path.join(PAGE_DIR, "page.html"), "w", encoding="utf-8") as f:
        f.write(PAGE_HTML)
    command = [
        chrome_path,
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        f"--user-data-dir={CHROME_PROFILE}",
        "--dump-dom",
        PAGE_URL,
    ]
    try:
        finished = subprocess.run(command, capture_output=True, text=True, timeout=CHROME_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        stop_check_chromes()
        raise RuntimeError(f"Chrome did not finish the check page within {CHROME_TIMEOUT_S} s")
    page_errors = re.search(r'<pre id="err">(.*?)</pre>', finished.stdout, re.S)
    if page_errors and page_errors.group(1).strip():
        print("JavaScript errors on the check page:\n" + html.unescape(page_errors.group(1)))
    found = re.search(r'<pre id="out">(.*?)</pre>', finished.stdout, re.S)
    if not found or found.group(1) == "not run":
        raise RuntimeError(f"The check page produced no results (Chrome exit code {finished.returncode}); stderr: {finished.stderr[-500:]}")
    return json.loads(html.unescape(found.group(1)))


# ============================================================ small helpers
JS_DTYPES = {"Float32Array": "<f4", "Uint32Array": "<u4", "Int32Array": "<i4", "Int16Array": "<i2", "Uint8Array": "u1"}


def b64(data):
    """bytes -> base64 text (for calls.js)."""
    return base64.b64encode(bytes(data)).decode("ascii")


def unpack(packed):
    """{dtype, length, b64} from the page -> numpy array of that type (little-endian)."""
    raw = base64.b64decode(packed["b64"])
    array = np.frombuffer(raw, dtype=JS_DTYPES[packed["dtype"]])
    assert array.size == packed["length"], "length of a packed array"
    return array


def same_bits(js_array, reference, dtype):
    """True when js_array (a little-endian array from unpack) holds exactly the bits of `reference`
    converted to `dtype`. For float32 that means a float64 reference must hold float32 values."""
    expected = np.ascontiguousarray(np.asarray(reference).astype(np.dtype(dtype).newbyteorder("<"))).ravel()
    return js_array.dtype.itemsize == expected.dtype.itemsize and js_array.tobytes() == expected.tobytes()


def same_float32_values(read_values, original):
    """True when values read back by nibabel or a Python parser (any float type or byte order) are
    exactly the float32 numbers of `original`: equal as float64 (so no rounding happened) and equal in
    bits once both are little-endian float32 (so -0 and NaN patterns match too)."""
    read64 = np.asarray(read_values, dtype=np.float64).ravel()
    original64 = np.asarray(original, dtype=np.float64).ravel()
    if read64.shape != original64.shape:
        return False
    values_equal = np.array_equal(read64, original64, equal_nan=True)
    bits_equal = le_bytes(read_values, "f4") == le_bytes(original, "f4")
    return bool(values_equal and bits_equal)


def mgh_matrices_float64(header):
    """vox2ras and tkr vox2ras of an MGH header computed in float64, as FreeSurfer does. nibabel's
    get_affine() and get_vox2ras_tkr() multiply the float32 header fields in float32, which moves
    the matrices by up to a few 1e-6 mm; the JavaScript reader works in float64 like FreeSurfer."""
    directions = np.asarray(header["Mdc"], dtype=np.float64).T  # columns = directions of the x, y, z voxel axes
    delta = np.asarray(header["delta"], dtype=np.float64)
    dims = np.asarray(header["dims"][:3], dtype=np.float64)
    scaled = directions * delta
    vox2ras = np.eye(4)
    vox2ras[:3, :3] = scaled
    vox2ras[:3, 3] = np.asarray(header["Pxyz_c"], dtype=np.float64) - scaled @ dims / 2
    tkr = np.array([
        [-delta[0], 0, 0, delta[0] * dims[0] / 2],
        [0, 0, delta[2], -delta[2] * dims[2] / 2],
        [0, -delta[1], 0, delta[1] * dims[1] / 2],
        [0, 0, 0, 1],
    ])
    return vox2ras, tkr


def hash32(array):
    """The page's hash32: sum of word * (index * 2654435761 + 1) over 32-bit words, modulo 2^32."""
    words = np.frombuffer(np.ascontiguousarray(array).tobytes(), dtype="<u4").astype(np.uint64)
    index = np.arange(words.size, dtype=np.uint64)
    multiplier = (index * np.uint64(2654435761) + np.uint64(1)) & np.uint64(0xFFFFFFFF)
    return int(((words * multiplier) & np.uint64(0xFFFFFFFF)).sum() & np.uint64(0xFFFFFFFF))


def le_bytes(array, dtype):
    """numpy array -> its little-endian bytes as `dtype` (what the page's writers take)."""
    return np.ascontiguousarray(np.asarray(array).astype(np.dtype(dtype).newbyteorder("<"))).tobytes()


def write_file(path, data):
    with open(path, "wb") as f:
        f.write(data)


def read_file(path):
    with open(path, "rb") as f:
        return f.read()


def apply_matrix(M, points):
    """4x4 matrix (column vectors) applied to an (n, 3) array, in float64."""
    points = np.asarray(points, dtype=np.float64)
    return points @ np.asarray(M, dtype=np.float64)[:3, :3].T + np.asarray(M, dtype=np.float64)[:3, 3]


def run_tool(command, work_dir):
    """Run a FreeSurfer / MINC program in work_dir; raise with its messages when it fails."""
    finished = subprocess.run(command, cwd=work_dir, capture_output=True, text=True, timeout=300)
    if finished.returncode != 0:
        raise RuntimeError(f"{' '.join(command)} failed ({finished.returncode}): {finished.stderr[-800:]} {finished.stdout[-400:]}")
    return finished.stdout


def random_rotation(rng):
    """A random 3x3 rotation (orthonormal, determinant +1), rounded to float32 values."""
    q, r = np.linalg.qr(rng.normal(size=(3, 3)))
    q = q * np.sign(np.diag(r))
    if np.linalg.det(q) < 0:
        q[:, 0] = -q[:, 0]
    return q.astype(np.float32).astype(np.float64)


def random_mesh(rng, n_vertices, n_faces):
    """Random float32 vertices (+-100 mm) and random int32 faces (vertex numbers 0 .. n-1)."""
    vertices = ((rng.random((n_vertices, 3)) - 0.5) * 200).astype(np.float32)
    faces = rng.integers(0, n_vertices, size=(n_faces, 3)).astype(np.int32)
    return vertices, faces


def torus_mesh(n_around, n_tube, major_mm, minor_mm, centre):
    """A closed torus: vertex a * n_tube + b at angle a around the axis and b around the tube; two
    triangles per grid square. Returns float32 (n, 3) vertices and int32 (m, 3) faces."""
    a = np.arange(n_around)[:, None] * (2 * np.pi / n_around)
    b = np.arange(n_tube)[None, :] * (2 * np.pi / n_tube)
    ring = major_mm + minor_mm * np.cos(b)
    x = ring * np.cos(a)
    y = ring * np.sin(a)
    z = minor_mm * np.sin(b) + 0 * a
    vertices = (np.stack([x.ravel(), y.ravel(), z.ravel()], axis=1) + centre).astype(np.float32)
    faces = []
    for i in range(n_around):
        for j in range(n_tube):
            p00 = i * n_tube + j
            p10 = ((i + 1) % n_around) * n_tube + j
            p01 = i * n_tube + (j + 1) % n_tube
            p11 = ((i + 1) % n_around) * n_tube + (j + 1) % n_tube
            faces.append([p00, p10, p11])
            faces.append([p00, p11, p01])
    return vertices, np.array(faces, dtype=np.int32)


def footer(volume, voxelsize, rotation, cras, filename):
    """A nibabel volume_info dict (FreeSurfer surface footer) for a volume with these voxel axes."""
    return {
        "head": np.array([2, 0, 20], dtype=np.int32),
        "valid": "1  # volume info valid",
        "filename": filename,
        "volume": np.array(volume, dtype=np.int64),
        "voxelsize": np.array(voxelsize, dtype=np.float64),
        "xras": rotation[:, 0].copy(),
        "yras": rotation[:, 1].copy(),
        "zras": rotation[:, 2].copy(),
        "cras": np.array(cras, dtype=np.float64),
    }


def nibabel_tkr_to_scanner(volume_info):
    """Reference surface RAS -> scanner RAS: nibabel's MGHHeader vox2ras @ inv(tkr vox2ras)."""
    header = MGHHeader()
    header["dims"] = [int(volume_info["volume"][0]), int(volume_info["volume"][1]), int(volume_info["volume"][2]), 1]
    header["goodRASFlag"] = 1
    header["delta"] = volume_info["voxelsize"]
    # nibabel's Mdc field holds the direction cosines as rows (x_ras, y_ras, z_ras), the MGH layout
    header["Mdc"] = np.array([volume_info["xras"], volume_info["yras"], volume_info["zras"]])
    header["Pxyz_c"] = volume_info["cras"]
    return header.get_affine() @ np.linalg.inv(header.get_vox2ras_tkr())


def write_quad_surface(path, coordinates, quads, float_coordinates):
    """An old FreeSurfer quadrangle surface: FF FF FF (int16 mm*100) or FF FF FD (float32), 3-byte counts
    and corner numbers, all big-endian (FreeSurfer's layout; nibabel reads both, cannot write them)."""
    out = bytearray(b"\xff\xff\xfd" if float_coordinates else b"\xff\xff\xff")
    out += len(coordinates).to_bytes(3, "big") + len(quads).to_bytes(3, "big")
    if float_coordinates:
        out += np.asarray(coordinates, dtype=">f4").tobytes()
    else:
        out += np.round(np.asarray(coordinates) * 100).astype(">i2").tobytes()
    for quad in quads:
        for corner in quad:
            out += int(corner).to_bytes(3, "big")
    write_file(path, bytes(out))


def write_old_curv(path, values, n_faces):
    """Old FreeSurfer per-vertex file: 3-byte vertex and face counts, int16 values * 100 (big-endian)."""
    out = len(values).to_bytes(3, "big") + int(n_faces).to_bytes(3, "big") + np.round(np.asarray(values) * 100).astype(">i2").tobytes()
    write_file(path, out)


def write_old_annot(path, values, entries, table_file):
    """.annot with the old colour-table layout: positive entry count, table file name, then
    (name, R, G, B, T) per entry; all int32 big-endian, text with a closing NUL counted in its length."""
    out = bytearray(struct.pack(">i", len(values)))
    for vertex, value in enumerate(values):
        out += struct.pack(">ii", vertex, int(value))
    out += struct.pack(">i", 1)
    out += struct.pack(">i", len(entries))
    text = table_file.encode() + b"\0"
    out += struct.pack(">i", len(text)) + text
    for name, r, g, b, t in entries:
        text = name.encode() + b"\0"
        out += struct.pack(">i", len(text)) + text + struct.pack(">iiii", r, g, b, t)
    write_file(path, bytes(out))


def gifti_big_endian(text):
    """A Base64Binary GIFTI text turned big-endian: every <Data> is decoded, byte-swapped by its DataType
    and re-encoded, and Endian="LittleEndian" becomes "BigEndian" (nibabel only writes the machine's order)."""
    sizes = {"NIFTI_TYPE_FLOAT32": ">f4", "NIFTI_TYPE_INT32": ">i4", "NIFTI_TYPE_UINT8": "u1"}
    pieces = []
    position = 0
    for match in re.finditer(r"<DataArray\b(.*?)>(.*?)</DataArray>", text, re.S):
        attributes = match.group(1)
        data_type = re.search(r'DataType="([^"]+)"', attributes).group(1)
        data_match = re.search(r"<Data>(.*?)</Data>", match.group(2), re.S)
        little = np.frombuffer(base64.b64decode(data_match.group(1)), dtype=sizes[data_type].replace(">", "<"))
        big_text = base64.b64encode(little.astype(sizes[data_type]).tobytes()).decode("ascii")
        new_body = match.group(2)[: data_match.start(1)] + big_text + match.group(2)[data_match.end(1) :]
        new_attributes = attributes.replace('Endian="LittleEndian"', 'Endian="BigEndian"')
        pieces.append(text[position : match.start()])
        pieces.append(f"<DataArray{new_attributes}>{new_body}</DataArray>")
        position = match.end()
    pieces.append(text[position:])
    return "".join(pieces)


def parse_mni_obj_ascii(text):
    """Reference reader of an ASCII MNI polygon object (one object): points, normals, faces (triangles)."""
    tokens = text.split()
    assert tokens[0] == "P", "an ASCII MNI polygon object starts with P"
    n_points = int(tokens[6])
    position = 7
    points = np.array(tokens[position : position + 3 * n_points], dtype=np.float64).reshape(-1, 3)
    position += 3 * n_points
    normals = np.array(tokens[position : position + 3 * n_points], dtype=np.float64).reshape(-1, 3)
    position += 3 * n_points
    n_items = int(tokens[position])
    colour_flag = int(tokens[position + 1])
    n_colours = {0: 1, 1: n_items, 2: n_points}[colour_flag]
    position += 2 + 4 * n_colours
    ends = np.array(tokens[position : position + n_items], dtype=np.int64)
    position += n_items
    indices = np.array(tokens[position : position + ends[-1]], dtype=np.int64)
    triangles = []
    start = 0
    for end in ends:
        for k in range(start + 1, end - 1):
            triangles.append([indices[start], indices[k], indices[k + 1]])
        start = end
    return points, normals, np.array(triangles, dtype=np.int64)


def parse_mni_obj_binary(data):
    """Reference reader of a binary MNI polygon object written on a little-endian machine."""
    assert data[0:1] == b"p", "a binary MNI polygon object starts with p"
    position = 1 + 20
    n_points = struct.unpack_from("<i", data, position)[0]
    position += 4
    points = np.frombuffer(data, dtype="<f4", count=3 * n_points, offset=position).reshape(-1, 3)
    position += 12 * n_points
    normals = np.frombuffer(data, dtype="<f4", count=3 * n_points, offset=position).reshape(-1, 3)
    position += 12 * n_points
    n_items, colour_flag = struct.unpack_from("<ii", data, position)
    position += 8
    n_colours = {0: 1, 1: n_items, 2: n_points}[colour_flag]
    colours = np.frombuffer(data, dtype="<u4", count=n_colours, offset=position)
    position += 4 * n_colours
    ends = np.frombuffer(data, dtype="<i4", count=n_items, offset=position)
    position += 4 * n_items
    indices = np.frombuffer(data, dtype="<i4", count=int(ends[-1]), offset=position)
    return points, normals, colours, ends, indices


def parse_vtk_polydata(text):
    """POINTS and POLYGONS of an ASCII VTK polydata file (bicobj2vtk output)."""
    lines = text.splitlines()
    k = next(i for i, line in enumerate(lines) if line.startswith("POINTS"))
    n_points = int(lines[k].split()[1])
    numbers = []
    k += 1
    while len(numbers) < 3 * n_points:
        numbers.extend(float(x) for x in lines[k].split())
        k += 1
    points = np.array(numbers).reshape(-1, 3)
    k = next(i for i, line in enumerate(lines) if line.startswith("POLYGONS"))
    n_polygons = int(lines[k].split()[1])
    polygons = [list(map(int, lines[k + 1 + p].split()))[1:] for p in range(n_polygons)]
    return points, np.array(polygons, dtype=np.int64)


def wavefront_reference(text):
    """Reference Wavefront reading: v lines, f lines (a, a/t, a//n, a/t/n; negative = from the end),
    polygons fan-split from their first corner."""
    vertices = []
    faces = []
    for line in text.splitlines():
        parts = line.split()
        if not parts:
            continue
        if parts[0] == "v":
            vertices.append([float(parts[1]), float(parts[2]), float(parts[3])])
        elif parts[0] == "f":
            corners = []
            for part in parts[1:]:
                number = int(part.split("/")[0])
                corners.append(number - 1 if number > 0 else len(vertices) + number)
            for k in range(1, len(corners) - 1):
                faces.append([corners[0], corners[k], corners[k + 1]])
    return np.array(vertices, dtype=np.float32), np.array(faces, dtype=np.int64)


def parse_matrix_lines(text):
    """The 4x4 matrix printed by mri_info --vox2ras (4 lines of 4 numbers)."""
    rows = [list(map(float, line.split())) for line in text.strip().splitlines() if len(line.split()) == 4]
    return np.array(rows[-4:])


# ============================================================ test data and the calls for the page
def make_cases(rng, work_dir, tools):
    """Write all synthetic input files to work_dir and build the page calls.

    Returns (calls, data): calls for RUNNER_JS; data holds the references and file paths.
    """
    calls = []
    data = {}

    def add(call_id, op, path=None, **extra):
        call = {"id": call_id, "op": op}
        if path is not None:
            call["b64"] = b64(read_file(path))
        call.update(extra)
        calls.append(call)

    add("platform", "platform")

    # ---------- a. FreeSurfer surfaces ----------
    vertices, faces = random_mesh(rng, 1500, 2900)
    data["mesh"] = (vertices, faces)
    cras = np.round(rng.uniform(-30, 30, 3), 3)
    conformed = footer([256, 256, 256], [1, 1, 1], np.array([[-1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64), cras, "/synthetic/orig.mgz")
    oblique = footer([101, 77, 64], [0.9, 1.1, 2.5], random_rotation(rng), np.round(rng.uniform(-30, 30, 3), 3), "/synthetic/oblique.mgz")
    data["conformed"] = conformed
    data["oblique"] = oblique
    paths = {
        "fs_conformed": os.path.join(work_dir, "lh.conformed.white"),
        "fs_oblique": os.path.join(work_dir, "lh.oblique.white"),
        "fs_nofooter": os.path.join(work_dir, "lh.nofooter.white"),
        "fs_realras": os.path.join(work_dir, "lh.realras.white"),
        "fs_badfooter": os.path.join(work_dir, "lh.badfooter.white"),
        "fs_quad_int": os.path.join(work_dir, "lh.quad_int16"),
        "fs_quad_float": os.path.join(work_dir, "lh.quad_float"),
    }
    fsio.write_geometry(paths["fs_conformed"], vertices, faces, create_stamp="created by check_surf_io.py (synthetic)", volume_info=conformed)
    fsio.write_geometry(paths["fs_oblique"], vertices, faces, create_stamp="created by check_surf_io.py (oblique)", volume_info=oblique)
    fsio.write_geometry(paths["fs_nofooter"], vertices, faces, create_stamp="created by check_surf_io.py (no footer)")
    real_ras = dict(oblique)
    real_ras["head"] = np.array([2, 1, 20], dtype=np.int32)
    fsio.write_geometry(paths["fs_realras"], vertices, faces, create_stamp="created by check_surf_io.py (useRealRAS)", volume_info=real_ras)
    # a damaged footer: code 20, then a line that is not "valid = ..."
    good = read_file(paths["fs_nofooter"])
    write_file(paths["fs_badfooter"], good + struct.pack(">i", 20) + b"this is not a footer line\n")
    quad_vertices = np.round(rng.uniform(-90, 90, (40, 3)), 2)
    quads = rng.integers(0, 40, size=(30, 4))
    write_quad_surface(paths["fs_quad_int"], quad_vertices, quads, float_coordinates=False)
    write_quad_surface(paths["fs_quad_float"], quad_vertices.astype(np.float32), quads, float_coordinates=True)
    for key, path in paths.items():
        add(key, "fsRead", path)
    data["paths"] = dict(paths)

    # the oblique footer as a volume (dims + vox2ras) for surfTkrToScannerForVolume
    oblique_header = MGHHeader()
    oblique_header["dims"] = [101, 77, 64, 1]
    oblique_header["delta"] = oblique["voxelsize"]
    oblique_header["Mdc"] = np.array([oblique["xras"], oblique["yras"], oblique["zras"]])
    oblique_header["Pxyz_c"] = oblique["cras"]
    data["oblique_vox2ras"] = oblique_header.get_affine()
    add("for_volume", "forVolume", dims=[101, 77, 64], vox2ras=oblique_header.get_affine().tolist())

    # FreeSurfer: scanner-space copy (footer codes 2 1 20) and a GIFTI copy of a surface with the oblique
    # footer. FreeSurfer programs build the mesh topology and stop on a random triangle soup, so they get
    # a closed torus (same footer, so the same surface RAS -> scanner RAS matrix).
    torus_vertices, torus_faces = torus_mesh(40, 18, 60.0, 20.0, np.array([5.5, -12.25, 30.0]))
    data["torus"] = (torus_vertices, torus_faces)
    if tools["freesurfer"]:
        fsio.write_geometry(os.path.join(work_dir, "lh.oblique_torus.white"), torus_vertices, torus_faces, create_stamp="created by check_surf_io.py (torus)", volume_info=oblique)
        run_tool(["mris_convert", "--to-scanner", "lh.oblique_torus.white", "lh.oblique_scanner.white"], work_dir)
        run_tool(["mris_convert", "lh.oblique_torus.white", "lh.oblique_fs.gii"], work_dir)
        data["paths"]["fs_scanner"] = os.path.join(work_dir, "lh.oblique_scanner.white")
        data["paths"]["gii_freesurfer"] = os.path.join(work_dir, "lh.oblique_fs.gii")
        add("fs_scanner", "fsRead", data["paths"]["fs_scanner"])
        add("gii_freesurfer", "giiRead", data["paths"]["gii_freesurfer"], surface=True)

    # ---------- c. curv ----------
    curv_values = (rng.normal(size=1500) * 0.3).astype(np.float32)
    data["curv_values"] = curv_values
    data["paths"]["curv_new"] = os.path.join(work_dir, "lh.synthetic.curv")
    data["paths"]["curv_old"] = os.path.join(work_dir, "lh.synthetic_old.curv")
    fsio.write_morph_data(data["paths"]["curv_new"], curv_values, fnum=2900)
    write_old_curv(data["paths"]["curv_old"], np.round(curv_values.astype(np.float64) * 100) / 100, 2900)
    add("curv_new", "curvRead", data["paths"]["curv_new"])
    add("curv_old", "curvRead", data["paths"]["curv_old"])

    # ---------- d. annot ----------
    n_labels = 12
    colours = rng.choice(np.arange(1, 255), size=(n_labels, 3), replace=True)
    colours[:, 0] = np.arange(10, 10 + 20 * n_labels, 20)  # distinct red values -> distinct annotation values
    transparency = np.zeros(n_labels, dtype=np.int64)
    transparency[3] = 64
    ctab = np.column_stack([colours, transparency, np.zeros(n_labels, dtype=np.int64)]).astype(np.int32)
    names = [f"region_{k:02d}" for k in range(n_labels)]
    labels = rng.integers(0, n_labels, size=1500)
    labels[:n_labels] = np.arange(n_labels)  # every entry used, so maxIndex = n_labels
    labels[rng.random(1500) < 0.05] = -1  # some vertices without a label
    labels[n_labels - 1] = n_labels - 1
    data["paths"]["annot_new"] = os.path.join(work_dir, "lh.synthetic.annot")
    fsio.write_annot(data["paths"]["annot_new"], labels, ctab, names, fill_ctab=True)
    old_entries = [(f"old_{k}", int(30 + 40 * k), int(200 - 30 * k), int(5 + 50 * k), 0) for k in range(5)]
    old_values = np.zeros(300, dtype=np.int64)
    old_labels = rng.integers(-1, 5, size=300)
    for vertex, label in enumerate(old_labels):
        if label >= 0:
            r, g, b = old_entries[label][1:4]
            old_values[vertex] = r + 256 * g + 65536 * b
    data["paths"]["annot_old"] = os.path.join(work_dir, "lh.synthetic_old.annot")
    write_old_annot(data["paths"]["annot_old"], old_values, old_entries, "synthetic_table.txt")
    # a vertex whose value matches no entry (the reader gives label -1; nibabel would give an arbitrary index)
    unmatched = bytearray(read_file(data["paths"]["annot_new"]))
    struct.pack_into(">i", unmatched, 4 + 8 * 5 + 4, 0x123456)
    data["paths"]["annot_unmatched"] = os.path.join(work_dir, "lh.unmatched.annot")
    write_file(data["paths"]["annot_unmatched"], bytes(unmatched))
    for key in ["annot_new", "annot_old", "annot_unmatched"]:
        add(key, "annotRead", data["paths"][key])

    # ---------- e. GIFTI ----------
    gii_vertices, gii_faces = random_mesh(rng, 800, 1500)
    data["gii_mesh"] = (gii_vertices, gii_faces)
    xform = np.eye(4)
    xform[:3, :3] = random_rotation(rng) * 1.5
    xform[:3, 3] = np.round(rng.uniform(-20, 20, 3), 4)

    def surface_image(encoding, ordering="RowMajorOrder"):
        coordsys = gifti.GiftiCoordSystem(dataspace="NIFTI_XFORM_TALAIRACH", xformspace="NIFTI_XFORM_SCANNER_ANAT", xform=xform)
        pointset = gifti.GiftiDataArray(
            gii_vertices, intent="NIFTI_INTENT_POINTSET", datatype="NIFTI_TYPE_FLOAT32", encoding=encoding, ordering=ordering,
            coordsys=coordsys, meta=gifti.GiftiMetaData({"AnatomicalStructurePrimary": "CortexLeft", "Note": "x < y & z"}),
        )
        triangles = gifti.GiftiDataArray(gii_faces, intent="NIFTI_INTENT_TRIANGLE", datatype="NIFTI_TYPE_INT32", encoding=encoding, ordering=ordering)
        return gifti.GiftiImage(darrays=[pointset, triangles], meta=gifti.GiftiMetaData({"Description": "synthetic surface", "Date": "2026-11-12"}))

    gii_files = {
        "gii_surf_gz": ("synthetic.surf.gii", surface_image("B64GZ")),
        "gii_surf_b64": ("synthetic_b64.surf.gii", surface_image("B64BIN")),
        "gii_surf_ascii": ("synthetic_ascii.surf.gii", surface_image("ASCII")),
        "gii_surf_colmajor": ("synthetic_colmajor.surf.gii", surface_image("B64GZ", "ColumnMajorOrder")),
    }
    shape_values = rng.normal(size=800).astype(np.float32)
    gii_files["gii_shape"] = (
        "synthetic.shape.gii",
        gifti.GiftiImage(darrays=[gifti.GiftiDataArray(shape_values, intent="NIFTI_INTENT_SHAPE", datatype="NIFTI_TYPE_FLOAT32", encoding="B64GZ")]),
    )
    func_arrays = [gifti.GiftiDataArray(rng.normal(size=800).astype(np.float32), intent="NIFTI_INTENT_TIME_SERIES", datatype="NIFTI_TYPE_FLOAT32", encoding="B64BIN") for _ in range(3)]
    func_arrays.append(gifti.GiftiDataArray(rng.integers(0, 256, size=800).astype(np.uint8), intent="NIFTI_INTENT_NONE", datatype="NIFTI_TYPE_UINT8", encoding="B64GZ"))
    func_arrays.append(gifti.GiftiDataArray(rng.normal(size=(800, 4)).astype(np.float32), intent="NIFTI_INTENT_VECTOR", datatype="NIFTI_TYPE_FLOAT32", encoding="B64BIN", ordering="ColumnMajorOrder"))
    func_arrays.append(gifti.GiftiDataArray(rng.integers(-1000, 1000, size=(800, 2)).astype(np.int32), intent="NIFTI_INTENT_NONE", datatype="NIFTI_TYPE_INT32", encoding="ASCII"))
    gii_files["gii_func"] = ("synthetic.func.gii", gifti.GiftiImage(darrays=func_arrays))
    label_table = gifti.GiftiLabelTable()
    for key in range(6):
        label = gifti.GiftiLabel(key=key, red=round(float(rng.random()), 3), green=round(float(rng.random()), 3), blue=round(float(rng.random()), 3), alpha=1.0 if key else 0.0)
        label.label = "???" if key == 0 else f"area {key}"
        label_table.labels.append(label)
    label_values = rng.integers(0, 6, size=800).astype(np.int32)
    gii_files["gii_label"] = (
        "synthetic.label.gii",
        gifti.GiftiImage(labeltable=label_table, darrays=[gifti.GiftiDataArray(label_values, intent="NIFTI_INTENT_LABEL", datatype="NIFTI_TYPE_INT32", encoding="B64GZ")]),
    )
    gii_files["gii_float64"] = (
        "synthetic_float64.shape.gii",
        gifti.GiftiImage(darrays=[gifti.GiftiDataArray(rng.normal(size=50), intent="NIFTI_INTENT_SHAPE", datatype="NIFTI_TYPE_FLOAT64", encoding="B64BIN")]),
    )
    for key, (name, image) in gii_files.items():
        path = os.path.join(work_dir, name)
        # nibabel 5 refuses to write FLOAT64 arrays unless asked with mode="force" (the file is meant to
        # be refused by DisplayPad, which reads FLOAT32, INT32 and UINT8 only)
        nib.save(image, path, mode="force" if key == "gii_float64" else "strict")
        data["paths"][key] = path
    # big-endian copy of the Base64Binary surface (nibabel writes the machine's order only)
    big_text = gifti_big_endian(read_file(data["paths"]["gii_surf_b64"]).decode("utf-8"))
    data["paths"]["gii_surf_big"] = os.path.join(work_dir, "synthetic_big_endian.surf.gii")
    write_file(data["paths"]["gii_surf_big"], big_text.encode("utf-8"))
    # ASCII column-major written as the GIFTI standard says: numbers in column-major order (first index
    # fastest), line breaks without meaning (5 per line here). The reference is numpy's Fortran reshape.
    column_values = rng.integers(-500, 500, size=(7, 3)).astype(np.int32)
    flat = column_values.ravel(order="F")
    lines = "\n".join(" ".join(str(v) for v in flat[k : k + 5]) for k in range(0, flat.size, 5))
    ascii_column = (
        '<?xml version="1.0" encoding="UTF-8"?>\n<GIFTI Version="1.0" NumberOfDataArrays="1">\n'
        '  <DataArray Intent="NIFTI_INTENT_NONE" DataType="NIFTI_TYPE_INT32" ArrayIndexingOrder="ColumnMajorOrder" '
        'Dimensionality="2" Dim0="7" Dim1="3" Encoding="ASCII" Endian="LittleEndian" ExternalFileName="" ExternalFileOffset="">\n'
        f"    <Data>{lines}</Data>\n  </DataArray>\n</GIFTI>\n"
    )
    data["ascii_column_values"] = column_values
    data["paths"]["gii_ascii_column"] = os.path.join(work_dir, "synthetic_ascii_column.func.gii")
    write_file(data["paths"]["gii_ascii_column"], ascii_column.encode("utf-8"))
    # external data and a file cut in the middle (refusals)
    shape_text = read_file(data["paths"]["gii_shape"]).decode("utf-8")
    external = shape_text.replace('Encoding="GZipBase64Binary"', 'Encoding="ExternalFileBinary"').replace('ExternalFileName=""', 'ExternalFileName="synthetic.shape.bin"')
    data["paths"]["gii_external"] = os.path.join(work_dir, "synthetic_external.shape.gii")
    write_file(data["paths"]["gii_external"], external.encode("utf-8"))
    surf_text = read_file(data["paths"]["gii_surf_gz"])
    data["paths"]["gii_cut"] = os.path.join(work_dir, "synthetic_cut.surf.gii")
    write_file(data["paths"]["gii_cut"], surf_text[: len(surf_text) // 2])
    for key in ["gii_surf_gz", "gii_surf_b64", "gii_surf_ascii", "gii_surf_colmajor", "gii_surf_big"]:
        add(key, "giiRead", data["paths"][key], surface=True)
    for key in ["gii_shape", "gii_func", "gii_label", "gii_ascii_column"]:
        add(key, "giiRead", data["paths"][key])
    add("gii_surf_gz_string", "giiRead", data["paths"]["gii_surf_gz"], asString=True, surface=True)

    # ---------- f. MNI and Wavefront .obj ----------
    if tools["minc"]:
        centre = np.round(rng.uniform(-20, 20, 3), 2)
        radii = np.round(rng.uniform(40, 80, 3), 2)
        run_tool(["create_tetra", "tetra.obj"] + [str(v) for v in centre] + [str(v) for v in radii] + ["5120"], work_dir)
        run_tool(["convert_object", "tetra.obj", "tetra_binary.obj"], work_dir)
        run_tool(["bicobj2vtk", "tetra.obj", "tetra.vtk"], work_dir)
        data["paths"]["obj_mni_ascii"] = os.path.join(work_dir, "tetra.obj")
        data["paths"]["obj_mni_binary"] = os.path.join(work_dir, "tetra_binary.obj")
        add("obj_mni_ascii", "objRead", data["paths"]["obj_mni_ascii"])
        add("obj_mni_binary", "objRead", data["paths"]["obj_mni_binary"])
    wavefront_points = (rng.uniform(-50, 50, (12, 3))).astype(np.float32)
    wavefront_lines = ["# synthetic Wavefront object", "o synthetic", "mtllib none.mtl"]
    for p in wavefront_points:
        wavefront_lines.append("v " + " ".join(repr(float(x)) for x in p))
    wavefront_lines += ["vt 0.5 0.5", "vn 0 0 1", "s off", "f 1 2 3", "f 4/1 5/1 6/1 7/1", "f 8//1 9//1 10//1", "f -3/1/1 -2/1/1 -1/1/1", "f 1 3 5 7 9 11"]
    data["wavefront_text"] = "\n".join(wavefront_lines) + "\n"
    data["paths"]["obj_wavefront"] = os.path.join(work_dir, "synthetic_wavefront.obj")
    write_file(data["paths"]["obj_wavefront"], data["wavefront_text"].encode("ascii"))
    add("obj_wavefront", "objRead", data["paths"]["obj_wavefront"])

    # ---------- g. MGH / MGZ ----------
    mgh_cases = [
        ("mgh_u8", np.uint8, (7, 5, 3), 1, ".mgh"),
        ("mgz_u8", np.uint8, (7, 5, 3), 2, ".mgz"),
        ("mgh_i16", np.int16, (9, 4, 6), 3, ".mgh"),
        ("mgz_i16", np.int16, (5, 6, 7), 1, ".mgz"),
        ("mgh_i32", np.int32, (5, 6, 7), 1, ".mgh"),
        ("mgz_i32", np.int32, (3, 11, 5), 2, ".mgz"),
        ("mgh_f32", np.float32, (9, 4, 6), 3, ".mgh"),
        ("mgz_f32", np.float32, (11, 3, 5), 1, ".mgz"),
    ]
    data["mgh_cases"] = []
    for key, dtype, dims, frames, extension in mgh_cases:
        shape = dims if frames == 1 else dims + (frames,)
        if dtype == np.float32:
            values = (rng.normal(size=shape) * 100).astype(np.float32)
            values.flat[0] = np.nan
            values.flat[1] = -0.0
            values.flat[2] = np.float32(3.4e38)
        else:
            info = np.iinfo(dtype)
            values = rng.integers(info.min, info.max, size=shape, endpoint=True).astype(dtype)
        affine = np.eye(4)
        affine[:3, :3] = random_rotation(rng) @ np.diag(rng.uniform(0.5, 2.5, 3))
        affine[:3, 3] = rng.uniform(-100, 100, 3)
        image = nib.MGHImage(values, affine)
        image.header["tr"] = 2300.5
        image.header["flip_angle"] = 0.15
        image.header["te"] = 2.98
        image.header["ti"] = 900.0
        image.header["fov"] = 256.0
        path = os.path.join(work_dir, f"synthetic_{key}{extension}")
        nib.save(image, path)
        data["paths"][key] = path
        data["mgh_cases"].append(key)
        add(key, "mghRead", path)
    # goodRASflag 0: the float32 .mgh with its flag (bytes 28-29) set to 0
    flag_zero = bytearray(read_file(data["paths"]["mgh_f32"]))
    flag_zero[28:30] = b"\x00\x00"
    data["paths"]["mgh_flag0"] = os.path.join(work_dir, "synthetic_flag0.mgh")
    write_file(data["paths"]["mgh_flag0"], bytes(flag_zero))
    add("mgh_flag0", "mghRead", data["paths"]["mgh_flag0"])
    add("mgh_flag0_nibabel", "mghRead", data["paths"]["mgh_flag0"], opts={"defaultGeometry": "nibabel"})

    # ---------- h. writers ----------
    writer_inputs = {"vertices": b64(le_bytes(torus_vertices, "f4")), "faces": b64(le_bytes(torus_faces, "u4"))}
    # the volume of the written footer: the oblique float32 .mgh (non-cubic voxels, turned axes)
    volume_image = nib.load(data["paths"]["mgh_f32"])
    data["writer_volume"] = volume_image
    volume_spec = {"dims": [int(d) for d in volume_image.shape[:3]], "vox2ras": volume_image.affine.tolist(), "filename": "/synthetic/volume.mgh"}
    add("write_fs", "fsWrite", **writer_inputs, createdBy="created by check_surf_io.py writer", volume=volume_spec)
    add("write_fs_plain", "fsWrite", **writer_inputs, createdBy="created by check_surf_io.py writer")
    add("write_fs_realras", "fsWrite", **writer_inputs, createdBy="created by check_surf_io.py writer", volume=volume_spec, useRealRAS=True)
    data["writer_curv"] = (rng.normal(size=len(torus_vertices)) * 2).astype(np.float32)
    add("write_curv", "curvWrite", values=b64(le_bytes(data["writer_curv"], "f4")), nFaces=int(len(torus_faces)))
    transform = {"matrix": xform.tolist(), "dataSpace": "NIFTI_XFORM_UNKNOWN", "transformedSpace": "NIFTI_XFORM_SCANNER_ANAT"}
    data["writer_transform"] = transform
    for encoding in ["Base64Binary", "GZipBase64Binary"]:
        add(f"write_gii_{encoding}", "giiWrite", **writer_inputs, encoding=encoding, transform=transform, metadata={"Description": "written by DisplayPad <check>"}, pointsetMetadata={"AnatomicalStructurePrimary": "CortexLeft"})
    add("write_obj", "objWrite", **writer_inputs, colour=[1, 0.5, 0.25, 1])
    add("write_stl", "stlWrite", **writer_inputs)

    # ---------- i. refusals (expected words in the message) ----------
    surface_bytes = read_file(paths["fs_conformed"])
    refusals = []

    def refuse(key, reader, content, words):
        path = os.path.join(work_dir, f"refuse_{key}")
        write_file(path, content)
        refusals.append((key, words))
        add(f"refuse_{key}", "refuse", path, reader=reader)

    refuse("fs_cut", "surfReadFreeSurfer", surface_bytes[: 3 + 60 + 8 + 12 * 700], ["freesurfer surface", "cut short"])
    refuse("fs_magic", "surfReadFreeSurfer", b"\xff\xfe\xfe" + surface_bytes[3:], ["not a freesurfer surface", "FF FE FE"])
    refuse("curv_cut", "surfReadCurv", read_file(data["paths"]["curv_new"])[:1000], ["per-vertex", "cut short"])
    refuse("annot_cut", "surfReadAnnot", read_file(data["paths"]["annot_new"])[:-30], ["annotation", "cut short"])
    refuse("gii_float64", "giiRead", read_file(data["paths"]["gii_float64"]), ["NIFTI_TYPE_FLOAT64", "not supported"])
    refuse("gii_external", "giiRead", read_file(data["paths"]["gii_external"]), ["external", "not supported"])
    refuse("gii_cut", "giiRead", read_file(data["paths"]["gii_cut"]), ["gifti", "cut short"])
    refuse("gii_not", "giiRead", b"<?xml version='1.0'?><NotGifti/>", ["not a gifti"])
    mgh_bytes = read_file(data["paths"]["mgh_f32"])
    wrong_version = bytearray(mgh_bytes)
    struct.pack_into(">i", wrong_version, 0, 2)
    refuse("mgh_version", "mghRead", bytes(wrong_version), ["not an mgh", "version"])
    refuse("mgh_cut", "mghRead", mgh_bytes[: 284 + 1000], ["mgh volume cut short"])
    wrong_type = bytearray(mgh_bytes)
    struct.pack_into(">i", wrong_type, 20, 10)
    refuse("mgh_type", "mghRead", bytes(wrong_type), ["voxel type 10", "not supported"])
    mgz_bytes = read_file(data["paths"]["mgz_f32"])
    refuse("mgz_cut", "mghRead", mgz_bytes[: len(mgz_bytes) // 2], ["mgz", "compressed"])
    if tools["minc"]:
        refuse("obj_cut", "surfReadObj", read_file(data["paths"]["obj_mni_ascii"])[:3000], ["mni .obj", "cut short"])
        refuse("obj_binary_cut", "surfReadObj", read_file(data["paths"]["obj_mni_binary"])[:3000], ["mni .obj", "cut short"])
    refuse("obj_lines", "surfReadObj", b"L 1 3\n 0 0 0\n 1 0 0\n 0 1 0\n 1\n 0 1 1 1 1\n 3\n 0 1 2\n", ["lines", "only polygon objects"])
    refuse("obj_unknown", "surfReadObj", b"hello, this is not a mesh\n", ["not an .obj"])
    data["refusals"] = refusals

    # ---------- j. format detection ----------
    detection = {
        "fs_conformed": "freesurfer-surface", "fs_quad_int": "freesurfer-surface", "fs_quad_float": "freesurfer-surface",
        "curv_new": "freesurfer-curv", "curv_old": "freesurfer-curv", "annot_new": "freesurfer-annot", "annot_old": "freesurfer-annot",
        "gii_surf_gz": "gifti", "gii_func": "gifti", "obj_wavefront": "wavefront-obj", "mgh_f32": "mgh", "mgz_f32": "mgz",
    }
    if tools["minc"]:
        detection.update({"obj_mni_ascii": "mni-obj", "obj_mni_binary": "mni-obj"})
    if tools["freesurfer"]:
        detection["gii_freesurfer"] = "gifti"
    data["detection"] = detection
    for key in detection:
        add(f"detect_{key}", "detect", data["paths"][key], filename=os.path.basename(data["paths"][key]))

    # ---------- k. timing inputs ----------
    big_vertices, big_faces = random_mesh(rng, BIG_SURFACE_VERTICES, 2 * BIG_SURFACE_VERTICES - 4)
    data["big_surface"] = (big_vertices, big_faces)
    data["paths"]["big_surface"] = os.path.join(work_dir, "lh.big.white")
    fsio.write_geometry(data["paths"]["big_surface"], big_vertices, big_faces, create_stamp="created by check_surf_io.py (timing)", volume_info=conformed)
    add("time_surface", "time", data["paths"]["big_surface"], reader="fs", repeats=7)
    # a 256^3 float32 volume with a repeating pattern of steps (compresses to a few MB, keeps calls.js small)
    n = BIG_VOLUME_SIZE
    i = np.arange(n, dtype=np.float32)
    big_volume = ((i[:, None, None] % 17) * 0.25 + (i[None, :, None] % 13) + (i[None, None, :] % 11) * 4.0).astype(np.float32)
    data["big_volume"] = big_volume
    data["paths"]["big_volume"] = os.path.join(work_dir, "big.mgz")
    big_affine = np.array([[-1.0, 0, 0, 128.5], [0, 0, 1.0, -127.25], [0, -1.0, 0, 129.75], [0, 0, 0, 1]])
    nib.save(nib.MGHImage(big_volume, big_affine), data["paths"]["big_volume"])
    add("time_mgz", "time", data["paths"]["big_volume"], reader="mgh", repeats=3)
    return calls, data


# ============================================================ checks
def max_abs(a, b):
    return float(np.max(np.abs(np.asarray(a, dtype=np.float64) - np.asarray(b, dtype=np.float64))))


def thrown_text(result):
    return result.get("thrown") if isinstance(result, dict) else None


def check_platform(js):
    print("== page")
    report(js["platform"].get("littleEndian") is True, "the page runs on a little-endian machine (packed arrays are little-endian)")


def check_freesurfer_surfaces(js, data):
    print("== a. FreeSurfer surfaces against nibabel.freesurfer.read_geometry")
    paths = data["paths"]
    for key in ["fs_conformed", "fs_oblique", "fs_nofooter"]:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        if key == "fs_nofooter":
            coords, faces, stamp = fsio.read_geometry(paths[key], read_stamp=True)
            info = {}
        else:
            coords, faces, info, stamp = fsio.read_geometry(paths[key], read_metadata=True, read_stamp=True)
        vertices_ok = same_bits(unpack(result["vertices"]), coords, "f4")
        faces_ok = same_bits(unpack(result["faces"]), faces, "u4")
        report(vertices_ok and faces_ok and result["nVertices"] == len(coords) and result["nFaces"] == len(faces),
               f"{key}: {result['nVertices']} vertices bit for bit, {result['nFaces']} faces exact")
        report(result["createdBy"] == stamp, f"{key}: stamp \"{result['createdBy']}\" as nibabel reads it")
        if key == "fs_nofooter":
            report(result["volumeInfo"] is None and result["footerProblem"] is None and "thrown" in result["toScanner"],
                   "fs_nofooter: no footer -> volumeInfo null, no footer problem, surface RAS -> scanner refused (ask for the volume)")
            continue
        vi = result["volumeInfo"]
        fields_ok = (
            vi["head"] == [int(x) for x in info["head"]]
            and vi["validText"] == info["valid"] and vi["valid"] is True and vi["filename"] == info["filename"]
            and all(np.array_equal(np.array(vi[k], dtype=np.float64), np.asarray(info[k], dtype=np.float64)) for k in ["volume", "voxelsize", "xras", "yras", "zras", "cras"])
        )
        report(fields_ok, f"{key}: footer fields (head {vi['head']}, valid, filename, volume, voxelsize, xras/yras/zras, cras) equal nibabel's volume_info")
    for key in ["fs_quad_int", "fs_quad_float"]:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        coords, faces = fsio.read_geometry(paths[key])
        report(same_bits(unpack(result["vertices"]), coords, "f4") and same_bits(unpack(result["faces"]), faces, "u4"),
               f"{key} ({result['format']}): {result['nVertices']} vertices (float32 of nibabel's values) and {result['nFaces']} triangles from {len(faces) // 2} quads exactly as nibabel")
    bad = js["fs_badfooter"]
    coords, faces = fsio.read_geometry(paths["fs_badfooter"])
    report(not thrown_text(bad) and bad["volumeInfo"] is None and bool(bad["footerProblem"]) and same_bits(unpack(bad["vertices"]), coords, "f4"),
           f"damaged footer: vertices and faces kept, volumeInfo null, footerProblem \"{bad.get('footerProblem')}\" (nibabel's read_metadata raises instead)")
    real = js["fs_realras"]
    report(not thrown_text(real) and real["useRealRAS"] is True and real["coordinateSpace"] == "scanner RAS" and real["volumeInfo"]["head"] == [2, 1, 20]
           and real["toScanner"] == [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]],
           "footer codes 2 1 20: useRealRAS true, scanner RAS, identity to scanner, footer still read (nibabel returns an empty volume_info here)")


def check_tkr_to_scanner(js, data, tools):
    print("== b. surface RAS -> scanner RAS")
    vertices = data["mesh"][0]
    conformed = js["fs_conformed"]["toScanner"]
    shift = np.eye(4)
    shift[:3, 3] = data["conformed"]["cras"]
    report(max_abs(conformed, shift) < 1e-9, f"conformed LIA footer: matrix = shift by c_ras {data['conformed']['cras'].tolist()} (largest element difference {max_abs(conformed, shift):.1e})")
    for key, info in [("fs_conformed", data["conformed"]), ("fs_oblique", data["oblique"])]:
        M = js[key]["toScanner"]
        reference = nibabel_tkr_to_scanner(info)
        difference = max_abs(apply_matrix(M, vertices), apply_matrix(reference, vertices))
        report(difference < 1e-4, f"{key}: vertices in scanner RAS vs nibabel vox2ras @ inv(tkr): largest difference {difference:.2e} mm (limit 1e-4)")
    # The MGH header of the same volume holds float32 numbers, the footer decimal text, so the two
    # matrices differ by float32 rounding (about 1e-6 mm); compared on the vertices within 1e-4 mm.
    for_volume = js["for_volume"]
    difference = max_abs(apply_matrix(for_volume, vertices), apply_matrix(js["fs_oblique"]["toScanner"], vertices))
    report(difference < 1e-4,
           f"surfTkrToScannerForVolume(dims, vox2ras of the oblique volume as a float32 MGH header) moves the vertices as the footer matrix does (largest difference {difference:.1e} mm)")
    if not tools["freesurfer"]:
        skip("mris_convert --to-scanner comparison (FreeSurfer not found)")
        return
    scanner_coords, _ = fsio.read_geometry(data["paths"]["fs_scanner"])
    difference = max_abs(apply_matrix(js["fs_oblique"]["toScanner"], data["torus"][0]), scanner_coords)
    report(difference < 1e-4, f"oblique footer (torus): JS scanner RAS vs FreeSurfer mris_convert --to-scanner: largest difference {difference:.2e} mm (limit 1e-4)")
    scanner = js["fs_scanner"]
    report(not thrown_text(scanner) and scanner["useRealRAS"] is True and same_bits(unpack(scanner["vertices"]), scanner_coords, "f4"),
           f"mris_convert --to-scanner output (footer codes {scanner.get('volumeInfo', {}).get('head')}): read as useRealRAS, vertices bit for bit")


def check_curv(js, data):
    print("== c. per-vertex (curv) files against nibabel.freesurfer.read_morph_data")
    for key in ["curv_new", "curv_old"]:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        reference = fsio.read_morph_data(data["paths"][key])
        report(same_bits(unpack(result["values"]), reference, "f4") and result["nFaces"] == 2900,
               f"{key} ({result['format']}): {result['nVertices']} values bit for bit (float32 of nibabel's), face count {result['nFaces']}")


def check_annot(js, data):
    print("== d. .annot against nibabel.freesurfer.read_annot")
    for key in ["annot_new", "annot_old"]:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        labels, ctab, names = fsio.read_annot(data["paths"][key])
        values, _, _ = fsio.read_annot(data["paths"][key], orig_ids=True)
        report(same_bits(unpack(result["labels"]), labels, "i4") and same_bits(unpack(result["values"]), values, "i4"),
               f"{key} ({result['format']}): labels (index or -1, {int(np.sum(labels == -1))} vertices without label) and stored values as nibabel")
        table = result["colorTable"]
        table_ok = len(table) == len(ctab) and all(
            entry is not None and [entry["r"], entry["g"], entry["b"], entry["t"], entry["value"]] == [int(x) for x in ctab[k]] and entry["name"] == names[k].decode()
            and entry["a"] == 255 - int(ctab[k][3])
            for k, entry in enumerate(table)
        )
        report(table_ok, f"{key}: colour table of {len(table)} entries (name, R, G, B, T, value; alpha = 255 - T) as nibabel's ctab and names")
    unmatched = js["annot_unmatched"]
    labels, _, _ = fsio.read_annot(data["paths"]["annot_new"])
    js_labels = unpack(unmatched["labels"])
    others = np.delete(np.arange(len(labels)), 5)
    report(js_labels[5] == -1 and np.array_equal(js_labels[others], labels[others]) and len(unmatched["warnings"]) == 1,
           f"a value without colour-table entry gives label -1 and a warning (\"{unmatched['warnings'][0] if unmatched.get('warnings') else ''}\")")


def check_gifti(js, data, tools):
    print("== e. GIFTI against nibabel.load")
    keys = ["gii_surf_gz", "gii_surf_b64", "gii_surf_ascii", "gii_surf_colmajor", "gii_surf_big", "gii_shape", "gii_func", "gii_label"]
    if tools["freesurfer"]:
        keys.append("gii_freesurfer")
    for key in keys:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        image = nib.load(data["paths"][key])
        problems = []
        if len(result["dataArrays"]) != len(image.darrays):
            problems.append("number of arrays")
        for k, (js_array, darray) in enumerate(zip(result["dataArrays"], image.darrays)):
            reference = np.asarray(darray.data)
            if js_array["intent"] != intent_codes.niistring[darray.intent]:
                problems.append(f"{k}: intent {js_array['intent']}")
            if js_array["dataType"] != data_type_codes.niistring[darray.datatype]:
                problems.append(f"{k}: data type {js_array['dataType']}")
            if js_array["dims"] != list(darray.dims):
                problems.append(f"{k}: dims {js_array['dims']}")
            # the page returns row-major (C-order) data; nibabel's array has the logical shape
            if not same_bits(unpack(js_array["data"]), reference.ravel(order="C"), reference.dtype.str[1:]):
                problems.append(f"{k}: data")
            if dict(darray.meta) != js_array["metadata"]:
                problems.append(f"{k}: metadata")
            # nibabel keeps one CoordinateSystemTransformMatrix per array; when the file has none (FreeSurfer
            # writes none) nibabel invents an identity UNKNOWN -> UNKNOWN placeholder, and the page lists none
            coordsys = darray.coordsys
            placeholder = (
                coordsys is not None and coordsys.dataspace == 0 and coordsys.xformspace == 0 and np.array_equal(coordsys.xform, np.eye(4))
            )
            if coordsys is None or (placeholder and not js_array["transforms"]):
                if js_array["transforms"]:
                    problems.append(f"{k}: transform where nibabel has none")
            elif len(js_array["transforms"]) != 1:
                problems.append(f"{k}: {len(js_array['transforms'])} transforms instead of 1")
            else:
                transform = js_array["transforms"][0]
                if transform["dataSpace"] != xform_codes.niistring[coordsys.dataspace] or transform["transformedSpace"] != xform_codes.niistring[coordsys.xformspace]:
                    problems.append(f"{k}: transform spaces")
                if not np.array_equal(np.array(transform["matrix"]), coordsys.xform):
                    problems.append(f"{k}: transform matrix")
        if dict(image.meta) != result["metadata"]:
            problems.append("file metadata")
        if key == "gii_label":
            labels = image.labeltable.labels
            js_labels = result["labelTable"] or []
            if len(js_labels) != len(labels) or any(
                [j["key"], j["name"], j["red"], j["green"], j["blue"], j["alpha"]] != [lab.key, lab.label, lab.red, lab.green, lab.blue, lab.alpha]
                for j, lab in zip(js_labels, labels)
            ):
                problems.append("label table")
        encodings = sorted(set(a["encoding"] for a in result["dataArrays"]))
        orders = sorted(set(a["arrayIndexingOrder"] for a in result["dataArrays"]))
        endians = sorted(set(a["endian"] for a in result["dataArrays"]))
        types = sorted(set(a["dataType"].replace("NIFTI_TYPE_", "") for a in result["dataArrays"]))
        report(not problems, f"{key}: {len(result['dataArrays'])} arrays ({', '.join(types)}; {', '.join(encodings)}; {', '.join(endians)}; {', '.join(orders)})"
               + (" with transform" if any(a["transforms"] for a in result["dataArrays"]) else "")
               + (f", label table of {len(result['labelTable'])}" if result["labelTable"] else "")
               + (" as nibabel" if not problems else f": differs in {problems}"))
        if "surface" in result:
            vertices = np.asarray(image.darrays[0].data)
            faces = np.asarray(image.darrays[1].data)
            report(same_bits(unpack(result["surface"]["vertices"]), vertices.ravel(), "f4") and same_bits(unpack(result["surface"]["faces"]), faces.ravel(), "u4"),
                   f"{key}: giiSurface gives {result['surface']['nVertices']} vertices and {result['surface']['nFaces']} faces as nibabel's point set and triangles")
    column = js["gii_ascii_column"]
    report(not thrown_text(column) and same_bits(unpack(column["dataArrays"][0]["data"]), data["ascii_column_values"].ravel(order="C"), "i4"),
           "ASCII ColumnMajorOrder 7 x 3 written as the GIFTI standard says (first index fastest, 5 numbers per line) is read as numpy's Fortran reshape")
    from_string = js["gii_surf_gz_string"]
    report(not thrown_text(from_string) and from_string["surface"]["vertices"]["b64"] == js["gii_surf_gz"]["surface"]["vertices"]["b64"],
           "giiRead of the file as a string gives the same as from its bytes")


def check_obj(js, data, tools):
    print("== f. MNI .obj (minc-toolkit) and Wavefront .obj")
    if tools["minc"]:
        text = read_file(data["paths"]["obj_mni_ascii"]).decode("ascii")
        points, normals, triangles = parse_mni_obj_ascii(text)
        ascii_result = js["obj_mni_ascii"]
        binary_result = js["obj_mni_binary"]
        ok = (not thrown_text(ascii_result) and same_bits(unpack(ascii_result["vertices"]), points, "f4") and same_bits(unpack(ascii_result["normals"]), normals, "f4")
              and same_bits(unpack(ascii_result["faces"]), triangles, "u4"))
        report(ok, f"create_tetra ASCII .obj: {ascii_result.get('nVertices')} points, normals and {ascii_result.get('nFaces')} triangles as the file text says (float32)")
        vtk_points, vtk_polygons = parse_vtk_polydata(read_file(os.path.join(os.path.dirname(data["paths"]["obj_mni_ascii"]), "tetra.vtk")).decode("ascii"))
        difference = max_abs(unpack(ascii_result["vertices"]).reshape(-1, 3), vtk_points) if not thrown_text(ascii_result) else 1.0
        report(difference < 1e-5 and same_bits(unpack(ascii_result["faces"]), vtk_polygons, "u4"),
               f"create_tetra ASCII .obj: points within {difference:.1e} mm of bicobj2vtk's (printed %f) and the same polygons")
        same = not thrown_text(binary_result) and binary_result["format"] == "mni-obj-binary" and all(
            binary_result[k]["b64"] == ascii_result[k]["b64"] for k in ["vertices", "normals", "faces"])
        report(same, "convert_object binary .obj: points, normals and triangles bit for bit as the ASCII original")
    else:
        skip("MNI .obj made by minc-toolkit (create_tetra not found)")
    wavefront = js["obj_wavefront"]
    vertices, faces = wavefront_reference(data["wavefront_text"])
    report(not thrown_text(wavefront) and wavefront["format"] == "wavefront-obj" and same_bits(unpack(wavefront["vertices"]), vertices, "f4") and same_bits(unpack(wavefront["faces"]), faces, "u4"),
           f"Wavefront .obj (triangles, a quad, a/t, a//n, a/t/n, negative numbers, a hexagon): {wavefront.get('nFaces')} triangles as a numpy fan split")


def check_mgh(js, data, tools):
    print("== g. MGH / MGZ against nibabel")
    for key in data["mgh_cases"]:
        result = js[key]
        if thrown_text(result):
            report(False, f"{key}: JavaScript error {thrown_text(result)}")
            continue
        image = nib.load(data["paths"][key])
        header = image.header
        values = np.asanyarray(image.dataobj)
        problems = []
        # voxels: nibabel's array (i, j, k, frame) in Fortran order = the file order, i fastest
        if not same_bits(unpack(result["data"]), values.ravel(order="F"), values.dtype.str[1:]):
            problems.append("voxels")
        shape = list(values.shape) + [1] * (4 - values.ndim)
        if result["dims"] != shape[:3] or result["nframes"] != shape[3]:
            problems.append("size")
        if not np.array_equal(result["voxelSize"], np.asarray(header.get_zooms()[:3], dtype=np.float64)):
            problems.append("voxel sizes")
        # matrices: exact (1e-9) against the float64 formula, within 1e-4 mm against nibabel's float32 arithmetic
        vox2ras64, tkr64 = mgh_matrices_float64(header)
        exact_difference = max(max_abs(result["vox2ras"], vox2ras64), max_abs(result["tkrVox2ras"], tkr64))
        nibabel_difference = max(max_abs(result["vox2ras"], image.affine), max_abs(result["tkrVox2ras"], header.get_vox2ras_tkr()))
        if exact_difference > 1e-9 or nibabel_difference > 1e-4:
            problems.append("matrices")
        scan = result["scanParameters"]
        if scan is None or [scan["tr"], scan["flipAngle"], scan["te"], scan["ti"], scan["fov"]] != [float(header[k]) for k in ["tr", "flip_angle", "te", "ti", "fov"]]:
            problems.append("scan parameters")
        if result["format"] != ("mgz" if key.startswith("mgz") else "mgh"):
            problems.append("format")
        report(not problems,
               f"{key}: {result['typeName']} {'x'.join(map(str, shape))} ({result['dataType']}) voxels bit for bit, voxel sizes, TR/flip/TE/TI/FoV as nibabel; "
               f"vox2ras and tkr {exact_difference:.0e} from the float64 formula, {nibabel_difference:.1e} from nibabel's float32 arithmetic"
               + (f"; differs in {problems}" if problems else ""))
    layout = js["mgh_i16"]["layout"]
    report(layout["spatialDims"] == [{"name": "zspace", "length": 6}, {"name": "yspace", "length": 4}, {"name": "xspace", "length": 9}]
           and layout["affineOverride"] == js["mgh_i16"]["vox2ras"] and layout["frames"] == 3 and layout["datatype"] == "MRI_SHORT",
           f"mghLayoutInfo: spatialDims {[(d['name'], d['length']) for d in layout['spatialDims']]}, affineOverride = vox2ras, frames 3, datatype MRI_SHORT")
    flag0 = js["mgh_flag0"]
    flag0_nibabel = js["mgh_flag0_nibabel"]
    image = nib.load(data["paths"]["mgh_flag0"])
    report(not thrown_text(flag0_nibabel) and max_abs(flag0_nibabel["vox2ras"], image.affine) < 1e-9 and max_abs(flag0_nibabel["tkrVox2ras"], image.header.get_vox2ras_tkr()) < 1e-9,
           f"goodRASflag 0 with defaultGeometry \"nibabel\": vox2ras and tkr equal nibabel's ({flag0_nibabel.get('geometry')})")
    report(not thrown_text(flag0) and flag0["geometry"] == "freesurfer-default" and flag0["voxelSize"] == [1, 1, 1] and max_abs(flag0["tkrVox2ras"], image.header.get_vox2ras_tkr()) < 1e-9,
           "goodRASflag 0 by default: FreeSurfer's geometry (1 mm, LIA, c_ras 0), tkr equal nibabel's; a warning names the flag")
    if tools["freesurfer"]:
        reference = parse_matrix_lines(run_tool(["mri_info", "--vox2ras", data["paths"]["mgh_flag0"]], os.path.dirname(data["paths"]["mgh_flag0"])))
        difference = max_abs(flag0["vox2ras"], reference)
        report(difference < 1e-4, f"goodRASflag 0 by default: vox2ras equals FreeSurfer mri_info --vox2ras (difference {difference:.1e})")
        reference = parse_matrix_lines(run_tool(["mri_info", "--vox2ras", data["paths"]["mgz_f32"]], os.path.dirname(data["paths"]["mgz_f32"])))
        reference_tkr = parse_matrix_lines(run_tool(["mri_info", "--vox2ras-tkr", data["paths"]["mgz_f32"]], os.path.dirname(data["paths"]["mgz_f32"])))
        difference = max(max_abs(js["mgz_f32"]["vox2ras"], reference), max_abs(js["mgz_f32"]["tkrVox2ras"], reference_tkr))
        report(difference < 1e-4, f"oblique .mgz: vox2ras and tkr equal FreeSurfer mri_info (printed with 4-5 decimals; difference {difference:.1e})")
    else:
        skip("goodRASflag 0 and vox2ras against mri_info (FreeSurfer not found)")


def check_writers(js, data, work_dir, tools):
    print("== h. writers")
    vertices, faces = data["torus"]
    volume = data["writer_volume"]
    reference_matrix = volume.affine @ np.linalg.inv(volume.header.get_vox2ras_tkr())
    # FreeSurfer surface with footer
    result = js["write_fs"]
    path = os.path.join(work_dir, "lh.written.white")
    write_file(path, base64.b64decode(result["bytes"]))
    coords, read_faces, info, stamp = fsio.read_geometry(path, read_metadata=True, read_stamp=True)
    report(same_float32_values(coords, vertices) and np.array_equal(read_faces, faces) and stamp == "created by check_surf_io.py writer",
           f"surfWriteFreeSurfer: nibabel reads {len(coords)} vertices bit for bit, {len(read_faces)} faces and the stamp")
    footer_matrix = nibabel_tkr_to_scanner(info)
    difference = max_abs(apply_matrix(footer_matrix, vertices), apply_matrix(reference_matrix, vertices))
    report(list(info["head"]) == [2, 0, 20] and info["valid"].startswith("1") and difference < 1e-4,
           f"surfWriteFreeSurfer footer from surfVolumeInfoFromVolume: nibabel's surface->scanner from it equals the volume's vox2ras @ inv(tkr) (difference {difference:.1e} mm)")
    own = result["readBack"]
    report(own["vertices"]["b64"] == b64(le_bytes(vertices, "f4")) and max_abs(apply_matrix(result["toScanner"], vertices), apply_matrix(reference_matrix, vertices)) < 1e-4,
           "surfWriteFreeSurfer: own reader gives the vertices back and the same surface->scanner matrix")
    plain = js["write_fs_plain"]
    plain_path = os.path.join(work_dir, "lh.written_plain.white")
    write_file(plain_path, base64.b64decode(plain["bytes"]))
    coords, read_faces = fsio.read_geometry(plain_path)
    report(same_float32_values(coords, vertices) and np.array_equal(read_faces, faces) and plain["readBack"]["volumeInfo"] is None,
           "surfWriteFreeSurfer without footer: nibabel reads it; own reader finds no footer")
    report(js["write_fs_realras"]["readBack"]["useRealRAS"] is True and js["write_fs_realras"]["readBack"]["volumeInfo"]["head"] == [2, 1, 20],
           "surfWriteFreeSurfer useRealRAS: footer codes 2 1 20, read back as scanner RAS")
    if tools["freesurfer"]:
        run_tool(["mris_convert", "--to-scanner", "lh.written.white", "lh.written_scanner.white"], work_dir)
        scanner_coords, _ = fsio.read_geometry(os.path.join(work_dir, "lh.written_scanner.white"))
        difference = max_abs(scanner_coords, apply_matrix(reference_matrix, vertices))
        report(difference < 1e-4, f"surfWriteFreeSurfer: FreeSurfer mris_convert --to-scanner uses the written footer as the volume says (difference {difference:.1e} mm)")
    else:
        skip("mris_convert --to-scanner on the written surface (FreeSurfer not found)")
    # curv
    curv_path = os.path.join(work_dir, "lh.written.curv")
    write_file(curv_path, base64.b64decode(js["write_curv"]["bytes"]))
    report(same_float32_values(fsio.read_morph_data(curv_path), data["writer_curv"]) and same_bits(unpack(js["write_curv"]["readBack"]), data["writer_curv"], "f4"),
           f"surfWriteCurv: nibabel read_morph_data and the own reader give the {len(data['writer_curv'])} values bit for bit")
    # GIFTI
    transform = data["writer_transform"]
    for encoding in ["Base64Binary", "GZipBase64Binary"]:
        result = js[f"write_gii_{encoding}"]
        if thrown_text(result):
            report(False, f"giiWriteSurface {encoding}: JavaScript error {thrown_text(result)}")
            continue
        gii_path = os.path.join(work_dir, f"written_{encoding}.surf.gii")
        write_file(gii_path, result["text"].encode("utf-8"))
        image = nib.load(gii_path)
        pointset = image.darrays[0]
        triangles = image.darrays[1]
        ok = (same_float32_values(pointset.data, vertices) and np.array_equal(np.asarray(triangles.data), faces)
              and pointset.intent == intent_codes.code["NIFTI_INTENT_POINTSET"] and triangles.intent == intent_codes.code["NIFTI_INTENT_TRIANGLE"]
              and np.array_equal(pointset.coordsys.xform, np.array(transform["matrix"])) and xform_codes.niistring[pointset.coordsys.xformspace] == "NIFTI_XFORM_SCANNER_ANAT"
              and dict(pointset.meta) == {"AnatomicalStructurePrimary": "CortexLeft"} and dict(image.meta) == {"Description": "written by DisplayPad <check>"})
        report(ok, f"giiWriteSurface {encoding}: nibabel reads the point set bit for bit, the triangles, the transform exactly and the metadata")
        back = result["readBack"]
        report(back["vertices"]["b64"] == b64(le_bytes(vertices, "f4")) and back["faces"]["b64"] == b64(le_bytes(faces, "u4")) and back["transforms"][0]["matrix"] == transform["matrix"],
               f"giiWriteSurface {encoding}: own reader gives vertices, faces and transform back")
        if tools["freesurfer"]:
            run_tool(["mris_convert", gii_path, f"lh.written_{encoding}_from_gii.white"], work_dir)
            coords, read_faces = fsio.read_geometry(os.path.join(work_dir, f"lh.written_{encoding}_from_gii.white"))
            # FreeSurfer 7.2 keeps the coordinates as written (it does not apply the UNKNOWN -> SCANNER_ANAT
            # transform); a FreeSurfer version that applies it is accepted too, and the line says which
            kept = same_float32_values(coords, vertices)
            applied = max_abs(coords, apply_matrix(transform["matrix"], vertices)) < 1e-3
            report(np.array_equal(read_faces, faces) and (kept or applied),
                   f"giiWriteSurface {encoding}: FreeSurfer mris_convert reads it ({len(coords)} vertices "
                   + ("bit for bit, transform not applied" if kept else "with the transform applied" if applied else "that differ")
                   + f", {len(read_faces)} faces)")
        else:
            skip(f"mris_convert reading the written {encoding} GIFTI (FreeSurfer not found)")
    # MNI .obj
    result = js["write_obj"]
    obj_path = os.path.join(work_dir, "written.obj")
    write_file(obj_path, result["text"].encode("ascii"))
    points, normals, triangles = parse_mni_obj_ascii(result["text"])
    own = result["readBack"]
    # the text holds the shortest decimals that give each float32 back, so the parsed float64 numbers
    # equal the vertices only after rounding to float32 (as every float32 reader does)
    report(le_bytes(points, "f4") == le_bytes(vertices, "f4") and np.array_equal(triangles, faces) and own["vertices"]["b64"] == b64(le_bytes(vertices, "f4")),
           "surfWriteMniObj: the text holds every vertex exactly (shortest float32 decimals) and every triangle; own reader agrees")
    lengths = np.linalg.norm(normals, axis=1)
    face_normals = np.cross(vertices[faces[:, 1]].astype(np.float64) - vertices[faces[:, 0]], vertices[faces[:, 2]].astype(np.float64) - vertices[faces[:, 0]])
    summed = np.zeros((len(vertices), 3))
    for corner in range(3):
        np.add.at(summed, faces[:, corner], face_normals)
    expected_normals = summed / np.linalg.norm(summed, axis=1, keepdims=True)
    report(np.max(np.abs(lengths - 1)) < 1e-6 and max_abs(normals, expected_normals) < 1e-6,
           f"surfWriteMniObj: vertex normals are unit area-weighted face normals (largest difference to numpy {max_abs(normals, expected_normals):.1e})")
    if tools["minc"]:
        count = int(run_tool(["print_n_polygons", "written.obj"], work_dir).split()[0])
        run_tool(["bicobj2vtk", "written.obj", "written.vtk"], work_dir)
        vtk_points, vtk_polygons = parse_vtk_polydata(read_file(os.path.join(work_dir, "written.vtk")).decode("ascii"))
        run_tool(["convert_object", "written.obj", "written_binary.obj"], work_dir)
        binary_points, binary_normals, binary_colours, ends, indices = parse_mni_obj_binary(read_file(os.path.join(work_dir, "written_binary.obj")))
        report(count == len(faces) and max_abs(vtk_points, vertices) < 1e-5 and np.array_equal(vtk_polygons, faces),
               f"surfWriteMniObj: minc-toolkit reads it (print_n_polygons {count}; bicobj2vtk points within {max_abs(vtk_points, vertices):.1e} mm, same polygons)")
        report(same_float32_values(binary_points, vertices) and np.array_equal(indices.reshape(-1, 3), faces) and np.array_equal(ends, 3 * np.arange(1, len(faces) + 1))
               and int(binary_colours[0]) == (255 << 24 | 128 << 16 | 64 << 8 | 255),
               f"surfWriteMniObj: convert_object's binary copy holds the vertices bit for bit, the triangles and the colour (packed {int(binary_colours[0]):#010x})")
    else:
        skip("minc-toolkit reading the written .obj (print_n_polygons not found)")
    # STL
    stl = base64.b64decode(js["write_stl"]["bytes"])
    count = struct.unpack_from("<I", stl, 80)[0]
    records = np.frombuffer(stl, dtype=np.dtype([("normal", "<f4", (3,)), ("corners", "<f4", (3, 3)), ("attribute", "<u2")]), offset=84)
    expected = face_normals / np.linalg.norm(face_normals, axis=1, keepdims=True)
    report(len(stl) == 84 + 50 * len(faces) and count == len(faces) and not stl[:5].lower() == b"solid" and same_bits(records["corners"].reshape(-1, 3), vertices[faces].reshape(-1, 3), "f4")
           and max_abs(records["normal"], expected) < 1e-6 and not records["attribute"].any(),
           f"surfWriteStl: {count} triangles, corners bit for bit, unit normals within {max_abs(records['normal'], expected):.1e} of numpy, header not 'solid'")


def check_refusals(js, data):
    print("== i. refusals")
    for key, words in data["refusals"]:
        result = js[f"refuse_{key}"]
        message = thrown_text(result) or ""
        ok = bool(message) and result.get("isError") is True and all(w.lower() in message.lower() for w in words)
        report(ok, f"{key}: \"{message or 'no error thrown'}\"")


def check_detection(js, data):
    print("== j. surfDetectFormat")
    wrong = [f"{key}: {js[f'detect_{key}']} instead of {expected}" for key, expected in data["detection"].items() if js[f"detect_{key}"] != expected]
    report(not wrong, f"{len(data['detection'])} test files named correctly" + (f"; wrong: {wrong}" if wrong else ""))


def check_timing(js, data):
    print("== k. reading time in Chrome")
    result = js["time_surface"]
    vertices, faces = data["big_surface"]
    if thrown_text(result):
        report(False, f"time_surface: JavaScript error {thrown_text(result)}")
    else:
        same = result["verticesHash"] == hash32(vertices.astype("<f4")) and result["facesHash"] == hash32(faces.astype("<u4"))
        report(same and result["nVertices"] == len(vertices), f"300,000-vertex surface: {result['nVertices']} vertices and {result['nFaces']} faces, contents equal (hash) to nibabel's arrays")
        report(result["median"] < TIME_LIMIT_SURFACE_MS,
               f"300,000-vertex surface ({result['inputBytes'] / 1e6:.1f} MB): {result['median']:.1f} ms per read (median of {len(result['times'])}; all {[round(t) for t in result['times']]}; limit {TIME_LIMIT_SURFACE_MS} ms)")
    result = js["time_mgz"]
    if thrown_text(result):
        report(False, f"time_mgz: JavaScript error {thrown_text(result)}")
    else:
        same = result["dataHash"] == hash32(data["big_volume"].ravel(order="F").astype("<f4")) and result["dims"] == [BIG_VOLUME_SIZE] * 3
        report(same, f"256^3 float32 .mgz: {result['dims']} voxels equal (hash) to the numpy volume")
        report(result["median"] < TIME_LIMIT_MGZ_MS,
               f"256^3 float32 .mgz ({result['inputBytes'] / 1e6:.1f} MB compressed, 67.1 MB of voxels): {result['median']:.0f} ms per read (median of {len(result['times'])}; all {[round(t) for t in result['times']]}; limit {TIME_LIMIT_MGZ_MS} ms)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Check js/31_surf_io.js (FreeSurfer, GIFTI, .obj, STL, MGH/MGZ) against nibabel, numpy, FreeSurfer and minc-toolkit.")
    parser.add_argument("--seed", type=int, default=2026, help="seed of the random test data (default 2026)")
    parser.add_argument("--work-dir", default=DEFAULT_WORK_DIR, help="scratch folder for the test files; files with fixed names, overwritten on every run (default testout/surf)")
    parser.add_argument("--chrome", default=DEFAULT_CHROME, help="Chrome that runs the JavaScript (default: DP_CHROME from env.sh, else the Windows Chrome seen from WSL)")
    parser.add_argument("--minc-bin", default=DEFAULT_MINC_BIN, help="folder of the minc-toolkit programs (create_tetra, convert_object, bicobj2vtk, print_n_polygons)")
    parser.add_argument("--freesurfer-home", default=DEFAULT_FREESURFER_HOME, help="FreeSurfer folder (mris_convert, mri_info); default DP_FREESURFER_HOME")
    args = parser.parse_args()

    if not os.path.exists(args.chrome):
        sys.exit(f"Chrome not found at {args.chrome}; give it with --chrome")
    for path in [MODULE_PATH, PAKO_PATH]:
        if not os.path.exists(path):
            sys.exit(f"{path} not found")
    os.environ["PATH"] = os.path.join(args.freesurfer_home, "bin") + os.pathsep + args.minc_bin + os.pathsep + os.environ["PATH"]
    os.environ.setdefault("FREESURFER_HOME", args.freesurfer_home)
    tools = {
        "minc": all(shutil.which(t) for t in ["create_tetra", "convert_object", "bicobj2vtk", "print_n_polygons"]),
        "freesurfer": all(shutil.which(t) for t in ["mris_convert", "mri_info"]),
    }
    print(f"minc-toolkit: {'found' if tools['minc'] else 'not found'} in {args.minc_bin}; FreeSurfer: {'found' if tools['freesurfer'] else 'not found'} in {args.freesurfer_home}")
    os.makedirs(args.work_dir, exist_ok=True)

    rng = np.random.default_rng(args.seed)
    # nibabel warns while the test files are made (footer codes 2 1 20 written on purpose, files it
    # keeps open); the warnings say nothing about the reader under test, so they are silenced here
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        calls, data = make_cases(rng, args.work_dir, tools)
    js = run_js_in_chrome(calls, args.chrome)
    expected_refusals = {f"refuse_{key}" for key, _ in data["refusals"]}
    for key, value in js.items():
        if isinstance(value, dict) and "thrown" in value and key not in expected_refusals:
            print(f"JavaScript error in call {key}: {value['thrown']}")

    check_platform(js)
    check_freesurfer_surfaces(js, data)
    check_tkr_to_scanner(js, data, tools)
    check_curv(js, data)
    check_annot(js, data)
    check_gifti(js, data, tools)
    check_obj(js, data, tools)
    check_mgh(js, data, tools)
    check_writers(js, data, args.work_dir, tools)
    check_refusals(js, data)
    check_detection(js, data)
    check_timing(js, data)

    failed = CHECK_LINES.count(False)
    print(f"cli_surf_io: {len(CHECK_LINES)} checks, {failed} failed")
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
