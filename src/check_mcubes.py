#!/usr/bin/env python3
"""Command-line check of DisplayPad's marching cubes (30_mcubes.js) against scikit-image and SciPy.

The JavaScript really runs, in headless Chrome (a test PC may have no node). Two Chrome runs, each with its own
profile folder "mc_check_profile" (never a "dp_test_profile*" name, which the app's test runner stops):
  1. a page with the test inputs next to a copy of 30_mcubes.js in <DP_TMP>/mc_check/, opened as a file and
     read back with --dump-dom (as check_lm.py does) for checks a-f and h;
  2. a page served by a small HTTP server of this script on 127.0.0.1 for check g: --dump-dom cannot wait for
     a Worker's reply (tested 2026-11-12 with Chrome 157: neither --virtual-time-budget nor --timeout delays
     the dump), so that page posts its results back to the server instead.

Checks (one PASS / FAIL line each):
  table: the case table the page built: each of the 256 cases uses exactly its crossed edges, at most 5
     triangles, and every triangle (vertices at edge midpoints) faces its loop's outward direction, compared
     with skimage's Lorensen table (each case run alone as a 2x2x2 array);
  a. closed: every edge in exactly 2 triangles, each run once in each direction (consistent orientation), the
     triangles around every vertex form one fan, and the expected Euler number (2 per sphere-like piece,
     0 for a torus), for every test label: spheres, an ellipsoid, a torus, cubes touching at a face / an edge /
     a corner, one voxel, a checkerboard, random blobs, random 0/1 noise (12 seeds and densities, and smoothed),
     labels touching the volume border, the whole volume, Int16 / Uint16 / Int32 / Float32 label maps holding
     several labels, an anisotropic volume. Recounted here in Python, and compared with the module's own stats;
  b. volume: |enclosed volume - voxel count| / voxel count < 2 % for spheres of radius 10 and 20 voxels
     without smoothing; radius 5 and smoothing sigma 0.5 and 1 are reported (the limits are explained there);
  c. agreement with skimage.measure.marching_cubes on the same field and level, method "lorensen" and the
     default "lewiner": every JS vertex within 1e-4 voxel of a skimage vertex and every skimage vertex on a grid
     edge within 1e-4 voxel of a JS vertex (Lewiner adds vertices inside some ambiguous cubes: counted, not
     matched); against Lorensen also the same triangle count and Euler number (same pieces, same topology);
     surface area and enclosed volume within 0.5 % on smooth fields, the volume within 0.5 % on the binary
     sphere and ellipsoid (there the JS area is ~0.7 % smaller: its least-area triangles; reported with the true
     sphere area); on binary blobs and noise only the vertex sets are judged; the numpy axes (a0, a1, a2) =
     (k, j, i) are checked to map to the JS (x, y, z) = (i, j, k);
  d. outward orientation: signed volume > 0 for every label; on convex shapes every vertex normal points away
     from the centroid; the JS normals equal area-weighted normals recomputed here; for the anisotropic volume,
     normals recomputed from world positions equal the voxel normals mapped by the inverse transpose of M;
  e. smoothing: mcSmoothMask equals scipy.ndimage.gaussian_filter (mode "constant", the same radius) within
     1e-6, and keeps the volume of a radius-20 sphere within 2 % for sigma 0.5 and 1;
  f. coarsening: mcExtractMask with step 2 and 3 equals a block-majority (and "any") mask computed here, and
     mcCoarsenMask of the step-1 mask; maxTriangles forces step 2, the mesh is still closed and lies in
     full-volume voxel coordinates (its box matches the label's box within one step); an impossible limit stops
     at step 16 and says so;
  g. the worker made by mcWorkerSource(), in a real Worker in Chrome, returns exactly the mesh and stats of the
     direct call, its buffers are transferred, and a bad request gets ok: false with a message;
  h. time in Chrome: a radius-80 sphere in a 192^3 volume and ~1 M voxels of random blobs in a 256^3 volume,
     sigma 0 and 1 (median of 3 runs; the limits are explained in check_timing).

Inputs:  30_mcubes.js (--module; default js/30_mcubes.js, else stagec_modules/30_mcubes.js, next to this
         script). All test volumes are synthetic, made here or in the page from formulas and seeded random
         numbers (--seed); no participant data.
Outputs: the generated pages in <DP_TMP>/mc_check/ (on WSL below the Windows temp folder %TEMP%, on Linux
         /tmp/dp_tests_$USER/mc_check/), replaced on every run. Printed: one line per check, the last
         line exactly "cli_mcubes: <n> checks, <f> failed". Exit code 0 only when nothing failed.
Conventions: label volumes have dims [NX, NY, NZ] and flat index (k*NY + j)*NX + i (i fastest). Here they are
         numpy arrays of shape (NZ, NY, NX) in C order, so array[k, j, i] is voxel (i, j, k); skimage returns
         vertices as (axis 0, axis 1, axis 2) = (k, j, i), reversed here to (i, j, k). Mesh positions are
         full-volume voxel coordinates; triangles counter-clockwise seen from outside.
Platform: env.sh (sourced by run_all_offline.sh) sets DP_PLATFORM, DP_CHROME, DP_TMP, DP_TMP_CHROME. Without
         them: on WSL the Windows Chrome and the Windows temp folder, or, when that Chrome does not exist, the Linux values of
         env.sh (google-chrome on the PATH, ${TMPDIR:-/tmp}/dp_tests_$USER).
Dependencies: Python 3 with numpy, scipy and scikit-image (tested with numpy 1.26.4, scipy 1.14.1,
         scikit-image 0.24.0); Google Chrome.
Example:
  cd src && . ./env.sh && "$DP_PYTHON" check_mcubes.py
  python3 check_mcubes.py --seed 7          (other random noise and blobs)
"""
import argparse
import base64
import html
import http.server
import json
import os
import re
import shutil
import subprocess
import sys
import threading

import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes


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
WSL_CHROME = "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"
# Platform: the values of env.sh when it was sourced; otherwise WSL (with the Windows temp folder), or Linux when there is no
# Windows Chrome (the same choice env.sh makes).
if "DP_PLATFORM" in os.environ:
    PLATFORM = os.environ["DP_PLATFORM"]
else:
    PLATFORM = "wsl" if os.path.exists(WSL_CHROME) else "linux"
if PLATFORM == "wsl":
    DEFAULT_CHROME = os.environ.get("DP_CHROME", WSL_CHROME)
    if "DP_TMP" in os.environ and "DP_TMP_CHROME" in os.environ:
        TMP_SHELL = os.environ["DP_TMP"]
        TMP_CHROME = os.environ["DP_TMP_CHROME"]
    else:
        TMP_SHELL, TMP_CHROME = windows_temp_folders()
else:
    DEFAULT_CHROME = os.environ.get("DP_CHROME") or shutil.which("google-chrome") or shutil.which("google-chrome-stable") or shutil.which("chromium") or ""
    TMP_SHELL = os.environ.get("DP_TMP", os.path.join(os.environ.get("TMPDIR", "/tmp"), "dp_tests_" + os.environ.get("USER", "user")))
    TMP_CHROME = os.environ.get("DP_TMP_CHROME", TMP_SHELL)
PAGE_DIR = os.path.join(TMP_SHELL, "mc_check")
if PLATFORM == "wsl":
    PAGE_URL = "file:///" + TMP_CHROME.replace("\\", "/") + "/mc_check/page.html"
    # Own profile name; the app's test Chromes use dp_test_profile* and are never touched here.
    CHROME_PROFILE = TMP_CHROME + "\\mc_check_profile"
else:
    PAGE_URL = "file://" + os.path.join(TMP_CHROME, "mc_check", "page.html")
    CHROME_PROFILE = os.path.join(TMP_CHROME, "mc_check_profile")
MODULE_CANDIDATES = [os.path.join(SCRIPT_DIR, "js", "30_mcubes.js"), os.path.join(SCRIPT_DIR, "stagec_modules", "30_mcubes.js")]
CHROME_TIMEOUT_S = 300

# Test-data helpers shared by both pages: base64 <-> typed arrays, seeded random numbers, the large volumes of h.
COMMON_JS = r"""
// Typed array from { dtype, b64 } (little-endian bytes, as numpy writes them on x86)
function mcCheckDecode(spec) {
  const binary = atob(spec.b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const types = { uint8: Uint8Array, int16: Int16Array, uint16: Uint16Array, int32: Int32Array, float32: Float32Array, uint32: Uint32Array };
  return new types[spec.dtype](bytes.buffer);
}
// base64 of a typed array's bytes (in pieces: String.fromCharCode takes a limited number of arguments)
function mcCheckEncode(typed) {
  const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
// Seeded random numbers in [0, 1) (mulberry32)
function mcCheckRandom(seed) {
  let state = seed >>> 0;
  return function () {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Label 1 inside a sphere of radius r voxels (centre slightly off the grid centre), in an N^3 volume
function mcCheckSphereVolume(N, r) {
  const labels = new Uint8Array(N * N * N);
  const c = (N - 1) / 2;
  let n = 0;
  for (let k = 0; k < N; k++)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++, n++) if ((i - c - 0.31) ** 2 + (j - c + 0.17) ** 2 + (k - c - 0.23) ** 2 <= r * r) labels[n] = 1;
  return labels;
}
// Label 1 = union of `count` balls (radius 8-20 voxels, centres within +-70 voxels of the centre), N^3 volume
function mcCheckBlobVolume(N, count, seed) {
  const labels = new Uint8Array(N * N * N);
  const random = mcCheckRandom(seed);
  for (let b = 0; b < count; b++) {
    const cx = N / 2 + (2 * random() - 1) * 70, cy = N / 2 + (2 * random() - 1) * 70, cz = N / 2 + (2 * random() - 1) * 70;
    const r = 8 + 12 * random();
    for (let k = Math.max(0, Math.floor(cz - r)); k <= Math.min(N - 1, Math.ceil(cz + r)); k++)
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(N - 1, Math.ceil(cy + r)); j++)
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(N - 1, Math.ceil(cx + r)); i++)
          if ((i - cx) ** 2 + (j - cy) ** 2 + (k - cz) ** 2 <= r * r) labels[(k * N + j) * N + i] = 1;
  }
  return labels;
}
function mcCheckVolume(call) {
  if (call.generate === "sphere") return mcCheckSphereVolume(call.dims[0], call.radius);
  if (call.generate === "blobs") return mcCheckBlobVolume(call.dims[0], call.count, call.seed);
  return mcCheckDecode(call.labels);
}
// Mesh arrays as base64
function mcCheckMesh(result) {
  return { positions: mcCheckEncode(result.positions), normals: mcCheckEncode(result.normals), indices: mcCheckEncode(result.indices) };
}
"""

# Page 1 (--dump-dom): each call names one operation of 30_mcubes.js; the results go into <pre id="out">.
RUNNER_JS = r"""
(function () {
  function runOne(c) {
    if (c.op === "table") return { loopHistogram: Array.from(MC_TABLE.loopHistogram), counts: Array.from(MC_TABLE.counts), triangles: Array.from(MC_TABLE.triangles) };
    if (c.op === "label") {
      const labels = mcCheckVolume(c);
      const result = mcLabelMesh(labels, c.dims, c.labelId, c.opts);
      const out = { stats: result.stats, mesh: mcCheckMesh(result) };
      if (c.wantField) {
        // the field the pipeline used: the mask, smoothed when sigma > 0
        const extracted = mcExtractMask(labels, c.dims, c.labelId, c.opts);
        const field = mcSmoothMask(extracted.mask, extracted.dims, (c.opts && c.opts.smooth) || 0);
        out.extracted = { dims: extracted.dims, origin: extracted.origin, step: extracted.step, count: extracted.count, pad: extracted.pad, bbox: extracted.bbox };
        out.mask = mcCheckEncode(extracted.mask);
        out.field = mcCheckEncode(field);
      }
      return out;
    }
    if (c.op === "field") {
      const field = mcCheckDecode(c.field);
      const mesh = mcMarchingCubes(field, c.dims, c.level);
      return { stats: mcMeshStats(mesh.positions, mesh.indices), positions: mcCheckEncode(mesh.positions), indices: mcCheckEncode(mesh.indices) };
    }
    if (c.op === "masks") {
      // mcExtractMask at several steps and rules, and mcCoarsenMask of the step-1 mask
      const labels = mcCheckVolume(c);
      const one = mcExtractMask(labels, c.dims, c.labelId, {});
      const out = { one: { mask: mcCheckEncode(one.mask), dims: one.dims, origin: one.origin, step: one.step, bbox: one.bbox, count: one.count } };
      for (const step of c.steps) {
        for (const rule of ["majority", "any"]) {
          const direct = mcExtractMask(labels, c.dims, c.labelId, { step, coarsen: rule });
          const coarsened = mcCoarsenMask(one.mask, one.dims, one.origin, one.step, step, { coarsen: rule, pad: 1 });
          out[`${rule}${step}`] = {
            direct: { mask: mcCheckEncode(direct.mask), dims: direct.dims, origin: direct.origin, step: direct.step, coarsen: direct.coarsen },
            coarsened: { mask: mcCheckEncode(coarsened.mask), dims: coarsened.dims, origin: coarsened.origin, step: coarsened.step, coarsen: coarsened.coarsen },
          };
        }
      }
      return out;
    }
    if (c.op === "limit") {
      // the step-1 mesh, then the same label with maxTriangles = half of its triangles, then an impossible limit
      const labels = mcCheckVolume(c);
      const first = mcLabelMesh(labels, c.dims, c.labelId, {});
      const limit = Math.floor(first.triangleCount / 2);
      const limited = mcLabelMesh(labels, c.dims, c.labelId, { maxTriangles: limit });
      const impossible = mcLabelMesh(labels, c.dims, c.labelId, { maxTriangles: 1 });
      return { limit, firstStats: first.stats, stats: limited.stats, mesh: mcCheckMesh(limited), impossibleStats: impossible.stats };
    }
    if (c.op === "time") {
      const labels = mcCheckVolume(c);
      const runs = [];
      for (let r = 0; r < c.repeats; r++) runs.push(mcLabelMesh(labels, c.dims, 1, c.opts).stats);
      return { runs };
    }
    throw new Error("unknown op " + c.op);
  }
  const out = {};
  for (const call of window.mcCheckCalls) {
    try {
      out[call.id] = runOne(call);
    } catch (e) {
      out[call.id] = { thrown: String((e && e.message) || e) };
    }
  }
  document.getElementById("out").textContent = JSON.stringify(out);
})();
"""

PAGE_HTML = """<!doctype html>
<html><head><meta charset="utf-8"><title>mc check</title></head>
<body><pre id="err"></pre><pre id="out">not run</pre>
<script>window.onerror = function (m, s, l) { document.getElementById("err").textContent += m + " (" + s + ":" + l + ")\\n"; };</script>
<script src="30_mcubes.js"></script>
<script src="common.js"></script>
<script src="calls.js"></script>
<script src="runner.js"></script>
</body></html>
"""

# Page 2 (served on 127.0.0.1): the same requests through a real Worker made from mcWorkerSource(), compared with
# the direct call on the main thread; the results are posted to /result.
WORKER_RUNNER_JS = r"""
(async function () {
  const out = {};
  try {
    const url = URL.createObjectURL(new Blob([mcWorkerSource()], { type: "text/javascript" }));
    const worker = new Worker(url);
    const waiting = new Map();
    worker.onmessage = (event) => {
      const resolve = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      resolve(event.data);
    };
    worker.onerror = (event) => { out.workerError = String(event.message); };
    // post one request; `transfer` lists the buffers to move into the worker
    function ask(request, transfer) {
      return new Promise((resolve) => {
        waiting.set(request.id, resolve);
        worker.postMessage(request, transfer);
      });
    }
    function same(a, b) {
      if (!a || !b || a.length !== b.length) return false;
      for (let q = 0; q < a.length; q++) if (a[q] !== b[q] && !(Number.isNaN(a[q]) && Number.isNaN(b[q]))) return false;
      return true;
    }
    // stats without the timings (those differ from run to run)
    function statsText(stats) {
      const copy = {};
      for (const key of Object.keys(stats).sort()) if (!key.startsWith("ms")) copy[key] = stats[key];
      return JSON.stringify(copy);
    }
    for (const call of window.mcWorkerCalls) {
      const labels = mcCheckVolume(call);
      const extracted = mcExtractMask(labels, call.dims, 1, { smooth: call.smooth });
      const options = { smooth: call.smooth, level: 0.5, maxTriangles: call.maxTriangles, coarsen: extracted.coarsen };
      const direct = mcMeshFromMask(extracted.mask, extracted.dims, extracted.origin, extracted.step, options);
      const maskForWorker = extracted.mask.slice();
      const request = { id: call.id, mask: maskForWorker, dims: extracted.dims, origin: extracted.origin, step: extracted.step,
                        smooth: call.smooth, level: 0.5, maxTriangles: call.maxTriangles, coarsen: extracted.coarsen };
      const startTime = performance.now();
      const replyPromise = ask(request, [maskForWorker.buffer]);
      const detached = maskForWorker.byteLength === 0;
      const reply = await replyPromise;
      const roundTripMs = performance.now() - startTime;
      out[call.id] = {
        ok: reply.ok, error: reply.error, id: reply.id, detached, roundTripMs,
        directMs: direct.stats.ms, workerMs: reply.ok ? reply.stats.ms : null,
        triangles: direct.triangleCount, step: direct.stats.step,
        samePositions: same(reply.positions, direct.positions), sameNormals: same(reply.normals, direct.normals),
        sameIndices: same(reply.indices, direct.indices), sameStats: reply.ok && statsText(reply.stats) === statsText(direct.stats),
        types: reply.ok ? [reply.positions.constructor.name, reply.normals.constructor.name, reply.indices.constructor.name] : null,
        mesh: call.sendMesh && reply.ok ? mcCheckMesh(reply) : null,
      };
    }
    // a bad request: no mask
    out.bad = await ask({ id: "bad", mask: null, dims: [3, 3, 3], origin: [0, 0, 0], step: 1 }, []);
    worker.terminate();
    URL.revokeObjectURL(url);
  } catch (e) {
    out.pageError = String((e && e.stack) || e);
  }
  await fetch("/result", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(out) });
})();
"""

WORKER_PAGE_HTML = """<!doctype html>
<html><head><meta charset="utf-8"><title>mc worker check</title></head>
<body><pre id="out">running</pre>
<script>window.onerror = function (m, s, l) { fetch("/result", { method: "POST", body: JSON.stringify({ pageError: m + " (" + s + ":" + l + ")" }) }); };</script>
<script src="30_mcubes.js"></script>
<script src="common.js"></script>
<script src="worker_calls.js"></script>
<script src="worker_runner.js"></script>
</body></html>
"""

CHECK_LINES = []


def report(passed, text):
    """Print one PASS / FAIL line and remember the outcome."""
    CHECK_LINES.append(bool(passed))
    print(("PASS " if passed else "FAIL ") + text, flush=True)


# ============================================================ running the JavaScript
def stop_check_chromes():
    """Stop only the Chrome processes started with the mc_check_profile (never the app's test Chromes)."""
    command = (
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | "
        "Where-Object { $_.CommandLine -like '*mc_check_profile*' } | "
        "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
    )
    if PLATFORM == "wsl":
        subprocess.run(["powershell.exe", "-NoProfile", "-Command", command], capture_output=True, timeout=60)
    else:
        # Linux: only this user's processes (-u) whose command line (-f) names the mc_check profile
        subprocess.run(["pkill", "-u", os.environ.get("USER", ""), "-f", "--", "user-data-dir=[^ ]*mc_check_profile"], capture_output=True, timeout=60)


def write_page_files(module_path, files):
    """Write the page folder: a copy of the module, common.js and the given {name: text} files."""
    os.makedirs(PAGE_DIR, exist_ok=True)
    shutil.copyfile(module_path, os.path.join(PAGE_DIR, "30_mcubes.js"))
    with open(os.path.join(PAGE_DIR, "common.js"), "w", encoding="utf-8") as f:
        f.write(COMMON_JS)
    for name, text in files.items():
        with open(os.path.join(PAGE_DIR, name), "w", encoding="utf-8") as f:
            f.write(text)


def chrome_command(chrome_path, url, dump_dom):
    """Headless Chrome on `url` with the mc_check_profile; --dump-dom prints the page after its load event."""
    command = [chrome_path, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", f"--user-data-dir={CHROME_PROFILE}"]
    if dump_dom:
        command.append("--dump-dom")
    command.append(url)
    return command


def run_js_in_chrome(calls, chrome_path, module_path):
    """Run the calls (list of {"id", "op", ...}, see RUNNER_JS) in page 1. Returns {id: result}."""
    write_page_files(module_path, {"calls.js": "window.mcCheckCalls = " + json.dumps(calls) + ";\n", "runner.js": RUNNER_JS, "page.html": PAGE_HTML})
    try:
        finished = subprocess.run(chrome_command(chrome_path, PAGE_URL, True), capture_output=True, text=True, timeout=CHROME_TIMEOUT_S)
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


def run_worker_page(calls, chrome_path, module_path):
    """Run page 2 (the Worker check) from a small HTTP server on 127.0.0.1 (a free port); the page posts its
    results to /result. Returns them as JSON values."""
    write_page_files(module_path, {"worker_calls.js": "window.mcWorkerCalls = " + json.dumps(calls) + ";\n", "worker_runner.js": WORKER_RUNNER_JS, "worker.html": WORKER_PAGE_HTML})
    received = {}
    done = threading.Event()

    class Handler(http.server.SimpleHTTPRequestHandler):
        """Serves the files of PAGE_DIR and takes the posted results."""

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=PAGE_DIR, **kwargs)

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            received["body"] = self.rfile.read(length).decode("utf-8")
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()
            done.set()

        def log_message(self, *args):
            pass  # no request lines in the check's output

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    process = subprocess.Popen(chrome_command(chrome_path, f"http://127.0.0.1:{port}/worker.html", False), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        finished = done.wait(CHROME_TIMEOUT_S)
    finally:
        process.terminate()
        try:
            process.wait(timeout=20)
        except subprocess.TimeoutExpired:
            process.kill()
        stop_check_chromes()
        server.shutdown()
    if not finished:
        raise RuntimeError(f"The worker page posted no results within {CHROME_TIMEOUT_S} s")
    return json.loads(received["body"])


# ============================================================ volumes and meshes (Python side)
def voxel_grid(dims):
    """Voxel index arrays (i, j, k), each of numpy shape (NZ, NY, NX): array[k, j, i] belongs to voxel (i, j, k)."""
    nx, ny, nz = dims
    k, j, i = np.meshgrid(np.arange(nz), np.arange(ny), np.arange(nx), indexing="ij")
    return i, j, k


def encode(array, dtype):
    """{dtype, b64} of a numpy array in C order: flat index (k*NY + j)*NX + i for shape (NZ, NY, NX)."""
    data = np.ascontiguousarray(array, dtype=np.dtype(dtype).newbyteorder("<"))
    return {"dtype": dtype, "b64": base64.b64encode(data.tobytes()).decode("ascii")}


def decode(text, dtype):
    """numpy array from the base64 of a JS typed array."""
    return np.frombuffer(base64.b64decode(text), dtype=np.dtype(dtype).newbyteorder("<")).copy()


def js_mesh(mesh):
    """(positions V×3, indices F×3, normals V×3) of a mesh the page sent."""
    positions = decode(mesh["positions"], "float32").astype(np.float64).reshape(-1, 3)
    indices = decode(mesh["indices"], "uint32").astype(np.int64).reshape(-1, 3)
    normals = decode(mesh["normals"], "float32").astype(np.float64).reshape(-1, 3) if "normals" in mesh else None
    return positions, indices, normals


def area_and_volume(positions, faces):
    """Surface area and signed enclosed volume (divergence theorem, relative to the centroid) of a mesh."""
    centred = positions - positions.mean(axis=0)
    a, b, c = centred[faces[:, 0]], centred[faces[:, 1]], centred[faces[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1).sum()
    volume = np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6.0
    return float(area), float(volume)


def edge_report(faces, vertex_count):
    """Edge facts of a triangle list, counted independently of the JavaScript:
    every_edge_two (each undirected edge in exactly 2 triangles), oriented (and each directed edge once, so the
    two triangles run it in opposite directions), degenerate triangles, edge count, Euler number V - E + F."""
    a, b, c = faces[:, 0], faces[:, 1], faces[:, 2]
    directed = np.concatenate([np.stack([a, b], 1), np.stack([b, c], 1), np.stack([c, a], 1)])
    directed_keys = directed[:, 0] * vertex_count + directed[:, 1]
    _, directed_counts = np.unique(directed_keys, return_counts=True)
    undirected = np.sort(directed, axis=1)
    _, undirected_counts = np.unique(undirected[:, 0] * vertex_count + undirected[:, 1], return_counts=True)
    every_edge_two = bool(len(faces) > 0 and np.all(undirected_counts == 2))
    oriented = every_edge_two and bool(np.all(directed_counts == 1))
    degenerate = int(np.sum((a == b) | (b == c) | (c == a)))
    used = len(np.unique(faces))
    return {
        "every_edge_two": every_edge_two,
        "oriented": oriented,
        "degenerate": degenerate,
        "edges": int(len(undirected_counts)),
        "largest_multiplicity": int(undirected_counts.max()) if len(faces) else 0,
        "euler": int(used - len(undirected_counts) + len(faces)),
    }


def vertex_fans_ok(faces):
    """True when the triangles around every vertex form ONE closed fan: following, around vertex v, each
    triangle (v, p, q) from p to q visits all of v's triangles once and comes back (its link is one cycle)."""
    link = {}
    for a, b, c in faces.tolist():
        for v, p, q in ((a, b, c), (b, c, a), (c, a, b)):
            around = link.setdefault(v, {})
            if p in around:
                return False
            around[p] = q
    for around in link.values():
        start = next(iter(around))
        current = start
        steps = 0
        while True:
            current = around.get(current)
            steps += 1
            if current is None or steps > len(around):
                return False
            if current == start:
                break
        if steps != len(around):
            return False
    return True


def area_weighted_normals(positions, faces):
    """Unit vertex normals: sums of the face normals (b - a) x (c - a), each as long as twice its area."""
    a, b, c = positions[faces[:, 0]], positions[faces[:, 1]], positions[faces[:, 2]]
    face_normals = np.cross(b - a, c - a)
    sums = np.zeros_like(positions)
    for corner in range(3):
        np.add.at(sums, faces[:, corner], face_normals)
    lengths = np.linalg.norm(sums, axis=1, keepdims=True)
    return sums / np.where(lengths > 0, lengths, 1.0)


def largest_angle(normals_a, normals_b):
    """Largest angle (radians) between corresponding vectors, as atan2(|a x b|, a . b): accurate for tiny angles,
    unlike arccos(a . b), where the float32 rounding of a unit normal (dot product 1 - 3e-8) alone reads as 2.7e-4 rad."""
    sines = np.linalg.norm(np.cross(normals_a, normals_b), axis=1)
    cosines = np.einsum("ij,ij->i", normals_a, normals_b)
    return float(np.arctan2(sines, cosines).max())


def expected_mask(labels, label_id, step, pad, rule):
    """The mask mcExtractMask should make, computed with numpy: blocks of step^3 voxels from the first voxel of
    the label's box, inside when 2*count >= step^3 ("majority") or count >= 1 ("any"), padded with zeros.
    labels has shape (NZ, NY, NX). Returns (mask of shape (d, h, w), origin [i, j, k])."""
    match = labels == label_id
    k_where, j_where, i_where = np.nonzero(match)
    lower = [i_where.min(), j_where.min(), k_where.min()]
    upper = [i_where.max(), j_where.max(), k_where.max()]
    box = match[lower[2] : upper[2] + 1, lower[1] : upper[1] + 1, lower[0] : upper[0] + 1]
    blocks = [-(-box.shape[axis] // step) for axis in range(3)]  # ceil division, numpy axis order (k, j, i)
    filled = np.zeros([blocks[axis] * step for axis in range(3)], dtype=np.int64)
    filled[: box.shape[0], : box.shape[1], : box.shape[2]] = box
    counts = filled.reshape(blocks[0], step, blocks[1], step, blocks[2], step).sum(axis=(1, 3, 5))
    inside = counts * 2 >= step**3 if rule == "majority" else counts >= 1
    mask = np.pad(inside.astype(np.uint8), pad)
    origin = [lower[a] + (step - 1) / 2 - pad * step for a in range(3)]
    return mask, origin


# ============================================================ test data
def sphere_labels(radius, centre_offset=(0.31, -0.17, 0.23), margin=6):
    """Label 1 inside a sphere of `radius` voxels, centre slightly off the grid centre (no symmetric ties)."""
    size = int(2 * radius + 2 * margin)
    dims = [size, size, size]
    i, j, k = voxel_grid(dims)
    centre = [(size - 1) / 2 + d for d in centre_offset]
    labels = ((i - centre[0]) ** 2 + (j - centre[1]) ** 2 + (k - centre[2]) ** 2 <= radius**2).astype(np.uint8)
    return dims, labels


def make_label_cases(rng):
    """Label volumes of checks a-f. Returns {case_id: dict(dims, labels, label_id, opts, dtype, euler,
    convex, triangles)}; euler/triangles = expected values or None."""
    cases = {}

    def add(case_id, dims, labels, euler=None, convex=False, label_id=1, opts=None, dtype="uint8", triangles=None, want_field=False):
        cases[case_id] = dict(dims=dims, labels=labels, label_id=label_id, opts=opts or {}, dtype=dtype, euler=euler, convex=convex, triangles=triangles, want_field=want_field)

    for radius in [5, 10, 20]:
        dims, labels = sphere_labels(radius)
        for sigma in [0, 0.5, 1]:
            add(f"sphere{radius}_s{sigma}", dims, labels, euler=2, convex=(sigma == 0), opts={"smooth": sigma}, want_field=(radius == 10 or sigma == 0))
    # ellipsoid with different radii along i, j, k, off centre, in a non-cubic volume
    dims = [40, 32, 26]
    i, j, k = voxel_grid(dims)
    ellipsoid = (((i - 19.3) / 14) ** 2 + ((j - 14.8) / 9) ** 2 + ((k - 12.6) / 6) ** 2 <= 1).astype(np.uint8)
    add("ellipsoid_s0", dims, ellipsoid, euler=2, convex=True, want_field=True)
    add("ellipsoid_s1", dims, ellipsoid, euler=2, opts={"smooth": 1})
    # torus around the k axis: ring radius 12, tube radius 5
    dims = [44, 40, 20]
    i, j, k = voxel_grid(dims)
    ring = np.sqrt((i - 21.6) ** 2 + (j - 19.7) ** 2)
    torus = ((ring - 12) ** 2 + (k - 9.4) ** 2 <= 25).astype(np.uint8)
    add("torus_s0", dims, torus, euler=0)
    add("torus_s0.7", dims, torus, euler=0, opts={"smooth": 0.7})
    # two 4^3 cubes touching at a face (one box), along an edge or at a corner (two pieces: Euler 4)
    for name, shift, euler in [("face", (4, 0, 0), 2), ("edge", (4, 4, 0), 4), ("corner", (4, 4, 4), 4)]:
        dims = [14, 14, 14]
        labels = np.zeros((14, 14, 14), np.uint8)
        labels[2:6, 2:6, 2:6] = 1
        labels[2 + shift[2] : 6 + shift[2], 2 + shift[1] : 6 + shift[1], 2 + shift[0] : 6 + shift[0]] = 1
        add(f"cubes_{name}", dims, labels, euler=euler)
    labels = np.zeros((5, 5, 5), np.uint8)
    labels[2, 2, 2] = 1
    add("one_voxel", [5, 5, 5], labels, euler=2, convex=True, triangles=8)
    # checkerboard: every label voxel has only outside face neighbours, so each is its own octahedron
    dims = [11, 9, 8]
    i, j, k = voxel_grid(dims)
    checker = ((i + j + k) % 2 == 0).astype(np.uint8)
    add("checkerboard", dims, checker, euler=2 * int(checker.sum()), triangles=8 * int(checker.sum()))
    # random blobs: union of 14 balls (radius 3-8) in a 48^3 volume
    dims = [48, 48, 48]
    i, j, k = voxel_grid(dims)
    blobs = np.zeros((48, 48, 48), bool)
    for _ in range(14):
        centre = rng.uniform(12, 36, 3)
        radius = rng.uniform(3, 8)
        blobs |= (i - centre[0]) ** 2 + (j - centre[1]) ** 2 + (k - centre[2]) ** 2 <= radius**2
    add("blobs_s0", dims, blobs.astype(np.uint8), want_field=True)
    add("blobs_s0.5", dims, blobs.astype(np.uint8), opts={"smooth": 0.5}, want_field=True)
    # random 0/1 noise: 4 seeds x 3 densities, then smoothed noise
    for seed in range(4):
        noise_rng = np.random.default_rng(rng.integers(1 << 31) + seed)
        for density in [0.3, 0.5, 0.7]:
            dims = [17, 15, 13]
            noise = (noise_rng.random((13, 15, 17)) < density).astype(np.uint8)
            add(f"noise_{seed}_{density}", dims, noise, want_field=(seed == 0))
    noise = (rng.random((14, 16, 18)) < 0.5).astype(np.uint8)
    add("noise_s0.6", [18, 16, 14], noise, opts={"smooth": 0.6})
    add("noise_s1", [18, 16, 14], noise, opts={"smooth": 1})
    # labels at the border of the volume: noise that fills the whole volume, a sphere cut by two volume faces,
    # the whole volume as one label
    add("noise_whole_volume", [12, 11, 10], (rng.random((10, 11, 12)) < 0.5).astype(np.uint8))
    dims = [30, 30, 40]
    i, j, k = voxel_grid(dims)
    cut = ((i - 1.5) ** 2 + (j - 2.2) ** 2 + (k - 20.1) ** 2 <= 81).astype(np.uint8)
    add("sphere_cut_by_border", dims, cut, euler=2)
    add("sphere_cut_by_border_s1", dims, cut, euler=2, opts={"smooth": 1})
    add("whole_volume", [9, 8, 7], np.ones((7, 8, 9), np.uint8), euler=2, convex=True)
    # other label types, several labels per volume; the label asked for is an ellipsoid with label noise around it
    dims = [30, 26, 22]
    i, j, k = voxel_grid(dims)
    inner = ((i - 14.2) / 9) ** 2 + ((j - 12.1) / 7) ** 2 + ((k - 10.3) / 6) ** 2 <= 1
    for dtype, values, wanted in [("int16", [0, 3, -2, 7], 7), ("uint16", [0, 1000, 5, 40000], 40000), ("int32", [0, 17, 2, 70000], 70000), ("float32", [0.0, 2.0, 5.0, 3.0], 3.0)]:
        multi = rng.choice(values[:3], size=(22, 26, 30)).astype(dtype)
        multi[inner] = values[3]
        add(f"labels_{dtype}", dims, multi, label_id=wanted, dtype=dtype, euler=None)
    return cases


def make_field_cases():
    """Fields for check c (direct mcMarchingCubes vs skimage on the same field and level), numpy shape (NZ, NY, NX)."""
    fields = {}
    dims = [44, 36, 30]
    i, j, k = voxel_grid(dims)
    bumps = np.zeros(i.shape)
    for centre, width in [((14.3, 17.2, 13.9), 6.0), ((27.1, 18.4, 15.6), 5.5), ((21.2, 12.6, 18.3), 4.5)]:
        bumps += np.exp(-((i - centre[0]) ** 2 + (j - centre[1]) ** 2 + (k - centre[2]) ** 2) / (2 * width**2))
    fields["bumps"] = (dims, bumps.astype(np.float32), 0.5)
    dims = [40, 38, 22]
    i, j, k = voxel_grid(dims)
    ring = np.sqrt((i - 19.4) ** 2 + (j - 18.7) ** 2)
    fields["torus"] = (dims, (25.0 - ((ring - 11.5) ** 2 + (k - 10.6) ** 2)).astype(np.float32), 0.0)
    dims = [40, 30, 22]
    i, j, k = voxel_grid(dims)
    fields["ellipsoid"] = (dims, (1 - ((i - 19.6) / 15) ** 2 - ((j - 14.2) / 10) ** 2 - ((k - 10.9) / 7) ** 2).astype(np.float32), 0.0)
    return fields


def anisotropic_case():
    """A sphere of radius 16 mm in a volume of 0.8 x 1.0 x 2.0 mm voxels (an ellipsoid in voxel indices).
    Returns (dims, labels, M) with M the 4x4 voxel-to-world matrix."""
    voxel_mm = np.array([0.8, 1.0, 2.0])
    dims = [48, 40, 22]
    M = np.eye(4)
    M[:3, :3] = np.diag(voxel_mm)
    M[:3, 3] = [-19.0, -20.5, -21.3]
    i, j, k = voxel_grid(dims)
    world = [M[a, a] * index + M[a, 3] for a, index in enumerate([i, j, k])]
    labels = ((world[0] - 0.2) ** 2 + (world[1] + 0.3) ** 2 + (world[2] - 0.1) ** 2 <= 16.0**2).astype(np.uint8)
    return dims, labels, M


def make_calls(rng):
    """All page-1 calls and the data the checks need."""
    calls = [{"id": "table", "op": "table"}]
    label_cases = make_label_cases(rng)
    for case_id, case in label_cases.items():
        calls.append({"id": case_id, "op": "label", "dims": case["dims"], "labels": encode(case["labels"], case["dtype"]), "labelId": case["label_id"], "opts": case["opts"], "wantField": case["want_field"]})
    dims, labels, M = anisotropic_case()
    calls.append({"id": "anisotropic", "op": "label", "dims": dims, "labels": encode(labels, "uint8"), "labelId": 1, "opts": {}, "wantField": False})
    field_cases = make_field_cases()
    for case_id, (field_dims, field, level) in field_cases.items():
        calls.append({"id": f"field_{case_id}", "op": "field", "dims": field_dims, "field": encode(field, "float32"), "level": level})
    # f. masks at steps 2 and 3 for the ellipsoid and the blobs, the triangle limit on a radius-20 sphere
    for case_id in ["ellipsoid_s0", "blobs_s0"]:
        case = label_cases[case_id]
        calls.append({"id": f"masks_{case_id}", "op": "masks", "dims": case["dims"], "labels": encode(case["labels"], "uint8"), "labelId": 1, "steps": [2, 3]})
    sphere_dims, sphere = sphere_labels(20)
    calls.append({"id": "limit_sphere20", "op": "limit", "dims": sphere_dims, "labels": encode(sphere, "uint8"), "labelId": 1})
    # h. timing: generated in the page (too large to pass as text)
    for sigma in [0, 1]:
        calls.append({"id": f"time_sphere80_s{sigma}", "op": "time", "generate": "sphere", "dims": [192, 192, 192], "radius": 80, "opts": {"smooth": sigma}, "repeats": 3})
        calls.append({"id": f"time_blobs256_s{sigma}", "op": "time", "generate": "blobs", "dims": [256, 256, 256], "count": 100, "seed": 5, "opts": {"smooth": sigma}, "repeats": 3})
    data = {"labels": label_cases, "fields": field_cases, "anisotropic": (dims, labels, M), "sphere20": (sphere_dims, sphere)}
    return calls, data


def make_worker_calls(data):
    """Page-2 calls: small labels (mesh also sent back for a Python recount), a coarsened case, a large sphere."""
    sphere_dims, sphere = data["sphere20"]
    noise_case = data["labels"]["noise_s0.6"]
    return [
        {"id": "sphere20_s1", "dims": sphere_dims, "labels": encode(sphere, "uint8"), "smooth": 1, "maxTriangles": None, "sendMesh": True},
        {"id": "noise_s0.6_limit", "dims": noise_case["dims"], "labels": encode(noise_case["labels"], "uint8"), "smooth": 0.6, "maxTriangles": 2000, "sendMesh": True},
        {"id": "sphere80_s0", "generate": "sphere", "dims": [192, 192, 192], "radius": 80, "smooth": 0, "maxTriangles": None, "sendMesh": False},
        {"id": "sphere80_s1", "generate": "sphere", "dims": [192, 192, 192], "radius": 80, "smooth": 1, "maxTriangles": None, "sendMesh": False},
    ]


# ============================================================ the checks
def label_mesh(js, case_id):
    """(positions, faces, normals, stats) of a label case, or None when the page threw."""
    result = js[case_id]
    if "thrown" in result:
        report(False, f"{case_id}: the page threw: {result['thrown']}")
        return None
    positions, faces, normals = js_mesh(result["mesh"])
    return positions, faces, normals, result["stats"]


# Cube corners and edges in Bourke's numbering, as in 30_mcubes.js (MC_CORNERS, MC_EDGES): corner offsets
# (x, y, z) and the two corners of each edge.
CUBE_CORNERS = np.array([(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)], dtype=np.float64)
CUBE_EDGES = [(0, 1), (1, 2), (3, 2), (0, 3), (4, 5), (5, 6), (7, 6), (4, 7), (0, 4), (1, 5), (2, 6), (3, 7)]
EDGE_MIDPOINTS = np.array([(CUBE_CORNERS[a] + CUBE_CORNERS[b]) / 2 for a, b in CUBE_EDGES])


def facing_cosines(cube_case, triangles):
    """Cosines between each triangle's normal and its loop's outward direction, for one cube case.
    triangles: list of (edge, edge, edge), vertices at the edge midpoints. The triangles are grouped into loops
    (connected through shared vertices); a loop's outward direction is the sum over its edges of the vector from
    the inside corner to the outside corner."""
    group_of = list(range(len(triangles)))

    def root(t):
        while group_of[t] != t:
            t = group_of[t]
        return t

    for t in range(len(triangles)):
        for s in range(t):
            if set(triangles[t]) & set(triangles[s]):
                group_of[root(t)] = root(s)
    cosines = []
    for t, triangle in enumerate(triangles):
        loop_edges = {edge for s, other in enumerate(triangles) if root(s) == root(t) for edge in other}
        outward = np.zeros(3)
        for edge in loop_edges:
            lower, upper = CUBE_EDGES[edge]
            outward += (CUBE_CORNERS[upper] - CUBE_CORNERS[lower]) * (1 if (cube_case >> lower) & 1 else -1)
        a, b, c = EDGE_MIDPOINTS[list(triangle)]
        normal = np.cross(b - a, c - a)
        cosines.append(float(normal @ outward / (np.linalg.norm(normal) * np.linalg.norm(outward))))
    return cosines


def skimage_case_triangles(cube_case):
    """skimage's Lorensen triangles of one case, as edge numbers: the case as a 2x2x2 array (shape (z, y, x)),
    its vertices (k, j, i) reversed to (x, y, z) and matched to the edge midpoints. The axis reversal is a mirror,
    which turns skimage's clockwise triangles counter-clockwise, like the JS ones."""
    cube = np.zeros((2, 2, 2), dtype=np.float32)
    for corner, (x, y, z) in enumerate(CUBE_CORNERS.astype(int)):
        if (cube_case >> corner) & 1:
            cube[z, y, x] = 1.0
    verts, faces, _, _ = marching_cubes(cube, level=0.5, method="lorensen")
    edge_of_vertex = [int(np.argmin(np.linalg.norm(EDGE_MIDPOINTS - vertex, axis=1))) for vertex in verts[:, ::-1]]
    return [tuple(edge_of_vertex[v] for v in face) for face in faces]


def check_table(js):
    table = js["table"]
    histogram = {length: count for length, count in enumerate(table["loopHistogram"]) if count}
    js_cosines = []
    sk_cosines = []
    edges_ok = True
    for cube_case in range(256):
        count = table["counts"][cube_case]
        flat = table["triangles"][cube_case * 16 : cube_case * 16 + 3 * count]
        triangles = [tuple(flat[3 * t : 3 * t + 3]) for t in range(count)]
        crossed = {e for e, (lower, upper) in enumerate(CUBE_EDGES) if ((cube_case >> lower) & 1) != ((cube_case >> upper) & 1)}
        used = {edge for triangle in triangles for edge in triangle}
        edges_ok = edges_ok and used == crossed and all(value == -1 for value in table["triangles"][cube_case * 16 + 3 * count : cube_case * 16 + 16])
        if 0 < cube_case < 255:
            js_cosines += facing_cosines(cube_case, triangles)
            sk_cosines += facing_cosines(cube_case, skimage_case_triangles(cube_case))
    report(
        edges_ok and max(table["counts"]) <= 5 and table["counts"][0] == 0 and table["counts"][255] == 0 and min(js_cosines) > 0,
        f"table: built in the page; each case uses exactly its crossed edges {edges_ok}; loops in the 256 cases by length {histogram}; "
        f"at most {max(table['counts'])} triangles per cube; all {len(js_cosines)} triangles face their loop's outward direction, smallest cosine "
        f"{min(js_cosines):.3f} (skimage's Lorensen table: {len(sk_cosines)} triangles, smallest cosine {min(sk_cosines):.3f})",
    )


def check_closed(js, data):
    print("== a. closed, consistently oriented, one fan per vertex, Euler number (recounted in Python)")
    cases = dict(data["labels"])
    cases["anisotropic"] = dict(euler=2, triangles=None)
    for case_id, case in cases.items():
        mesh = label_mesh(js, case_id)
        if mesh is None:
            continue
        positions, faces, _, stats = mesh
        edges = edge_report(faces, len(positions))
        fans = vertex_fans_ok(faces)
        js_agrees = stats["closed"] == edges["every_edge_two"] and stats["oriented"] == edges["oriented"] and stats["eulerCharacteristic"] == edges["euler"]
        euler_ok = case["euler"] is None or edges["euler"] == case["euler"]
        triangles_ok = case["triangles"] is None or len(faces) == case["triangles"]
        expected = "" if case["euler"] is None else f" (expected {case['euler']})"
        report(
            edges["every_edge_two"] and edges["oriented"] and edges["degenerate"] == 0 and fans and js_agrees and euler_ok and triangles_ok,
            f"a. {case_id:24s} {len(faces):6d} triangles: every edge in 2 triangles {edges['every_edge_two']}, oriented {edges['oriented']}, "
            f"one fan per vertex {fans}, Euler {edges['euler']}{expected}; JS stats agree {js_agrees}",
        )


def check_volume(js, data):
    print("== b. enclosed volume vs voxel count (spheres; limit 2 % for radius 10 and 20 without smoothing)")
    # Without smoothing the 0.5 surface of a voxelised sphere runs through the voxel faces' edge midpoints: it
    # cuts the convex voxel corners and fills the concave ones about equally, so the error shrinks fast with the
    # radius. With smoothing the 0.5 level of a blurred ball lies about sigma^2 / R inside the ball (its
    # curvature), so the volume drops by about 3 sigma^2 / R^2: 0.75 % for R = 20, sigma = 1, but 3 % for R = 10
    # and 12 % for R = 5. Those are reported, not judged; e. judges R = 20 with sigma 0.5 and 1.
    for radius in [5, 10, 20]:
        for sigma in [0, 0.5, 1]:
            stats = js[f"sphere{radius}_s{sigma}"]["stats"]
            error = (stats["volumeVoxels"] - stats["labelVoxels"]) / stats["labelVoxels"]
            text = f"b. sphere radius {radius:2d}, sigma {sigma}: volume {stats['volumeVoxels']:.1f} for {stats['labelVoxels']} voxels, error {100 * error:+.3f} %"
            if sigma == 0 and radius >= 10:
                report(abs(error) < 0.02, text + " (limit 2 %)")
            elif sigma == 0:
                print(f"     {text} (reported; the 2 % limit is for radius >= 10: at radius 5 the cut corners outweigh the filled ones)")
            else:
                print(f"     {text} (reported; the smoothing alone should give about {-300 * sigma**2 / radius**2:+.2f} %)")


def compare_with_skimage(field, level, positions, faces, origin, step, method):
    """skimage.measure.marching_cubes on `field` (numpy shape (NZ, NY, NX)) vs the JS mesh (positions in
    origin + step * (i, j, k)). Returns the numbers of check c."""
    verts, sk_faces, _, _ = marching_cubes(field, level=level, method=method)
    # skimage gives (axis 0, axis 1, axis 2) = (k, j, i); the JS mesh is (x, y, z) = (i, j, k)
    verts_ijk = verts[:, ::-1].astype(np.float64)
    sk_positions = np.asarray(origin, dtype=np.float64) + step * verts_ijk
    # a vertex on a grid edge has (at least) two whole-number coordinates; Lewiner's extra ones lie inside cubes
    on_edge = (np.abs(verts_ijk - np.round(verts_ijk)) < 1e-5).sum(axis=1) >= 2
    js_to_sk = float(cKDTree(sk_positions).query(positions)[0].max())
    sk_to_js = float(cKDTree(positions).query(sk_positions[on_edge])[0].max())
    sk_area, sk_volume = area_and_volume(sk_positions, sk_faces.astype(np.int64))
    js_area, js_volume = area_and_volume(positions, faces)
    sk_edges = edge_report(sk_faces.astype(np.int64), len(verts))
    js_edges = edge_report(faces, len(positions))
    # the same comparison without reversing the axes (only meaningful as a guard on an asymmetric field)
    unreversed = np.asarray(origin, dtype=np.float64) + step * verts.astype(np.float64)
    unreversed_distance = float(cKDTree(unreversed).query(positions)[0].max())
    return {
        "js_to_sk": js_to_sk,
        "sk_to_js": sk_to_js,
        "sk_vertices": len(verts),
        "interior": int((~on_edge).sum()),
        "js_vertices": len(positions),
        "js_triangles": len(faces),
        "sk_triangles": len(sk_faces),
        "js_euler": js_edges["euler"],
        "sk_euler": sk_edges["euler"],
        # signed: (JS - skimage) / skimage. In its own (k, j, i) coordinates skimage's triangles are clockwise
        # seen from outside (signed volume < 0); reversing the axes to (i, j, k) is a mirror, which makes them
        # counter-clockwise, so sk_volume is positive here, like the JS volume.
        "js_area": js_area,
        "sk_area": sk_area,
        "area": (js_area - sk_area) / sk_area,
        "volume": (js_volume - sk_volume) / sk_volume,
        "sk_closed": sk_edges["every_edge_two"],
        "unreversed": unreversed_distance,
    }


def check_skimage(js, data):
    print("== c. vertices, area and volume vs skimage.measure.marching_cubes (same field, same level)")
    # numpy layout of the test volumes: flat C-order index (k*NY + j)*NX + i is array[k, j, i]
    dims = [7, 5, 3]
    probe = np.arange(3 * 5 * 7).reshape(3, 5, 7)
    mapping_ok = all(probe.ravel()[(k * dims[1] + j) * dims[0] + i] == probe[k, j, i] for i, j, k in [(6, 0, 0), (0, 4, 0), (0, 0, 2), (3, 2, 1)])
    report(mapping_ok, "c. numpy layout: array[k, j, i] is flat element (k*NY + j)*NX + i of the JS arrays (i fastest)")
    # What is judged, per field:
    #   "shape"    smooth fields: vertex sets, area and volume within 0.5 %;
    #   "volume"   binary sphere and ellipsoid: vertex sets and volume within 0.5 %; the area is reported. On a
    #              binary field the pieces of surface in a cube are bent polygons of 4-7 vertices; 30_mcubes.js
    #              cuts each into the triangles of least area (rule c of its table), skimage uses its fixed table,
    #              so with the same vertices the JS area is smaller (about 0.7 % here) and closer to the true one;
    #   "vertices" binary blobs and noise: vertex sets only; area and volume are reported (with ~1 voxel per
    #              piece of surface, the triangulation choice changes the volume by several %).
    # Against Lorensen also the triangle count and the Euler number must be equal on every field: a polygon of
    # n vertices always gives n - 2 triangles, so equal counts and Euler numbers with equal vertices mean the same
    # pieces of surface and the same topology (both keep the inside corners of an ambiguous face apart).
    # Lewiner resolves ambiguous cubes differently (on binary noise it joins pieces, adds vertices inside cubes and
    # leaves edges in 4 triangles: "skimage closed False"), so there only the vertices on grid edges are judged.
    comparisons = []
    for case_id, (field_dims, field, level) in data["fields"].items():
        result = js[f"field_{case_id}"]
        positions = decode(result["positions"], "float32").astype(np.float64).reshape(-1, 3)
        faces = decode(result["indices"], "uint32").astype(np.int64).reshape(-1, 3)
        comparisons.append((f"field {case_id}", field, level, positions, faces, [0, 0, 0], 1, "shape", None))
    judged = {"sphere10_s0": "volume", "sphere10_s1": "shape", "ellipsoid_s0": "volume", "blobs_s0.5": "shape", "blobs_s0": "vertices", "noise_0_0.3": "vertices", "noise_0_0.5": "vertices", "noise_0_0.7": "vertices"}
    for case_id, judge in judged.items():
        result = js[case_id]
        extracted = result["extracted"]
        w, h, d = extracted["dims"]
        field = decode(result["field"], "float32").reshape(d, h, w)
        positions, faces, _ = js_mesh(result["mesh"])
        true_area = 4 * np.pi * 10.0**2 if case_id.startswith("sphere10") else None
        comparisons.append((case_id, field, 0.5, positions, faces, extracted["origin"], extracted["step"], judge, true_area))
    for name, field, level, positions, faces, origin, step, judge, true_area in comparisons:
        for method in ["lorensen", "lewiner"]:
            c = compare_with_skimage(field, level, positions, faces, origin, step, method)
            vertices_ok = c["js_to_sk"] < 1e-4 and c["sk_to_js"] < 1e-4 and c["sk_vertices"] - c["interior"] == c["js_vertices"]
            topology_ok = method != "lorensen" or (c["js_triangles"] == c["sk_triangles"] and c["js_euler"] == c["sk_euler"])
            area_ok = judge != "shape" or abs(c["area"]) < 0.005
            volume_ok = judge == "vertices" or abs(c["volume"]) < 0.005
            text = (
                f"c. {name:15s} {method:8s}: vertices JS->skimage {c['js_to_sk']:.1e}, skimage->JS {c['sk_to_js']:.1e} voxel "
                f"({c['js_vertices']} JS, {c['sk_vertices']} skimage, {c['interior']} of them inside cubes); triangles {c['js_triangles']} / {c['sk_triangles']}, "
                f"Euler {c['js_euler']} / {c['sk_euler']}; JS - skimage: area {100 * c['area']:+.3f} %, volume {100 * c['volume']:+.3f} %; skimage closed {c['sk_closed']}"
            )
            if true_area is not None:
                text += f"; vs the true sphere area {true_area:.1f}: JS {100 * (c['js_area'] / true_area - 1):+.2f} %, skimage {100 * (c['sk_area'] / true_area - 1):+.2f} %"
            judged_text = {"shape": "vertices, area and volume judged", "volume": "vertices and volume judged, area reported", "vertices": "vertices judged, area and volume reported"}[judge]
            if method == "lorensen":
                judged_text += ", triangles and Euler judged"
            report(vertices_ok and topology_ok and area_ok and volume_ok, f"{text} ({judged_text}; limits 1e-4 voxel, 0.5 %)")
    # The axis mapping: on the asymmetric "bumps" field (44 x 36 x 30) the vertices agree only with the reversal.
    field_dims, field, level = data["fields"]["bumps"]
    result = js["field_bumps"]
    positions = decode(result["positions"], "float32").astype(np.float64).reshape(-1, 3)
    faces = decode(result["indices"], "uint32").astype(np.int64).reshape(-1, 3)
    c = compare_with_skimage(field, level, positions, faces, [0, 0, 0], 1, "lorensen")
    report(
        c["js_to_sk"] < 1e-4 and c["unreversed"] > 1,
        f"c. axis mapping: skimage vertex (a0, a1, a2) = JS (x, y, z) = (a2, a1, a0): with that reversal {c['js_to_sk']:.1e} voxel, "
        f"taken unreversed as (x, y, z) = (a0, a1, a2) {c['unreversed']:.1f} voxel",
    )


def check_orientation(js, data):
    print("== d. outward orientation and normals")
    cases = dict(data["labels"])
    positive = []
    for case_id in list(cases) + ["anisotropic"]:
        stats = js[case_id].get("stats")
        if stats:
            positive.append((case_id, stats["volumeVoxels"]))
    negatives = [case_id for case_id, volume in positive if not volume > 0]
    report(not negatives and len(positive) == len(cases) + 1, f"d. signed volume > 0 for all {len(positive)} labels (negative: {negatives or 'none'})")
    for case_id, case in cases.items():
        if not case["convex"]:
            continue
        positions, faces, normals, _ = label_mesh(js, case_id)
        outward = np.einsum("ij,ij->i", normals, positions - positions.mean(axis=0))
        lengths = np.linalg.norm(positions - positions.mean(axis=0), axis=1)
        smallest = float((outward / lengths).min())
        recomputed_angle = largest_angle(normals, area_weighted_normals(positions, faces))
        report(
            smallest > 0 and recomputed_angle < 1e-4,
            f"d. {case_id:14s}: every vertex normal points away from the centroid (smallest cosine {smallest:.3f}); "
            f"JS normals = area-weighted normals recomputed here within {recomputed_angle:.1e} rad",
        )
    # anisotropic voxels: world = M * voxel; normals from world positions = normalise(M^-T * voxel normal)
    dims, labels, M = data["anisotropic"]
    positions, faces, normals, stats = label_mesh(js, "anisotropic")
    world = positions @ M[:3, :3].T + M[:3, 3]
    world_normals = area_weighted_normals(world, faces)
    mapped = normals @ np.linalg.inv(M[:3, :3])  # row vector n^T * M^-1 = (M^-T n)^T
    mapped /= np.linalg.norm(mapped, axis=1, keepdims=True)
    angle = largest_angle(world_normals, mapped)
    voxel_mm3 = abs(np.linalg.det(M[:3, :3]))
    _, world_volume = area_and_volume(world, faces)
    volume_error = (world_volume - stats["labelVoxels"] * voxel_mm3) / (stats["labelVoxels"] * voxel_mm3)
    extent = world.min(axis=0), world.max(axis=0)
    centre_mm = np.array([0.2, -0.3, 0.1])
    # the box of the surface: the sphere +-16 mm, within one voxel (the surface passes between voxel centres)
    box_ok = all(abs(extent[0][a] - (centre_mm[a] - 16)) <= M[a, a] and abs(extent[1][a] - (centre_mm[a] + 16)) <= M[a, a] for a in range(3))
    report(
        angle < 1e-4 and abs(volume_error) < 0.02 and box_ok,
        f"d. anisotropic 0.8 x 1.0 x 2.0 mm voxels: world normals = M^-T voxel normals within {angle:.1e} rad; world volume {world_volume:.0f} mm3 "
        f"vs voxels x voxel volume {stats['labelVoxels'] * voxel_mm3:.0f} mm3 ({100 * volume_error:+.2f} %); world box {np.round(extent[0], 2).tolist()} to {np.round(extent[1], 2).tolist()} mm",
    )


def check_smoothing(js, data):
    print("== e. smoothing: field vs scipy.ndimage.gaussian_filter, volume of a radius-20 sphere")
    for case_id in ["sphere10_s0.5", "sphere10_s1", "blobs_s0.5"]:
        result = js[case_id]
        extracted = result["extracted"]
        w, h, d = extracted["dims"]
        sigma = data["labels"][case_id]["opts"]["smooth"]
        mask = decode(result["mask"], "uint8").reshape(d, h, w).astype(np.float64)
        field = decode(result["field"], "float32").reshape(d, h, w)
        reference = gaussian_filter(mask, sigma, mode="constant", cval=0.0, radius=int(np.ceil(3 * sigma)))
        difference = float(np.abs(field - reference).max())
        report(difference < 1e-6, f"e. {case_id:14s}: mcSmoothMask - gaussian_filter (radius ceil(3 sigma) = {int(np.ceil(3 * sigma))}) at most {difference:.1e} (limit 1e-6)")
    for sigma in [0.5, 1]:
        stats = js[f"sphere20_s{sigma}"]["stats"]
        error = (stats["volumeVoxels"] - stats["labelVoxels"]) / stats["labelVoxels"]
        report(abs(error) < 0.02 and stats["closed"], f"e. sphere radius 20, sigma {sigma}: volume error {100 * error:+.3f} % (limit 2 %; expected about {-300 * sigma**2 / 400:+.2f} %), closed {stats['closed']}")


def check_coarsening(js, data):
    print("== f. coarsening (step > 1) and the triangle limit")
    for case_id in ["ellipsoid_s0", "blobs_s0"]:
        labels = data["labels"][case_id]["labels"]
        result = js[f"masks_{case_id}"]
        for step in [2, 3]:
            for rule in ["majority", "any"]:
                expected, expected_origin = expected_mask(labels, 1, step, 1, rule)
                direct = result[f"{rule}{step}"]["direct"]
                coarsened = result[f"{rule}{step}"]["coarsened"]
                same = []
                for name, got in [("mcExtractMask", direct), ("mcCoarsenMask", coarsened)]:
                    w, h, d = got["dims"]
                    mask = decode(got["mask"], "uint8").reshape(d, h, w)
                    same.append(mask.shape == expected.shape and np.array_equal(mask, expected) and np.allclose(got["origin"], expected_origin) and got["step"] == step)
                report(all(same), f"f. {case_id:12s} step {step} {rule:8s}: mcExtractMask = numpy blocks {same[0]}, mcCoarsenMask(step-1 mask) = numpy blocks {same[1]}, origin {direct['origin']}")
    limit = js["limit_sphere20"]
    stats = limit["stats"]
    positions, faces, _ = js_mesh(limit["mesh"])
    edges = edge_report(faces, len(positions))
    # the label's box (full-volume voxels) and the box the surface should have: half a voxel outside the
    # outermost voxel centres, within one step (blocks of the last row may stick out, majority may drop some)
    sphere_dims, sphere = data["sphere20"]
    k_where, j_where, i_where = np.nonzero(sphere)
    label_low = np.array([i_where.min(), j_where.min(), k_where.min()]) - 0.5
    label_high = np.array([i_where.max(), j_where.max(), k_where.max()]) + 0.5
    box_low, box_high = positions.min(axis=0), positions.max(axis=0)
    step = stats["step"]
    box_ok = bool(np.all(np.abs(box_low - label_low) <= step) and np.all(np.abs(box_high - label_high) <= step))
    volume_error = (stats["volumeVoxels"] - stats["labelVoxels"]) / stats["labelVoxels"]
    report(
        step == 2 and stats["triangleCount"] <= limit["limit"] and edges["oriented"] and edges["euler"] == 2 and box_ok,
        f"f. sphere radius 20, maxTriangles {limit['limit']} (half of {limit['firstStats']['triangleCount']}): step {step}, {stats['triangleCount']} triangles, "
        f"closed and oriented {edges['oriented']}, Euler {edges['euler']}; box {box_low.round(2).tolist()} to {box_high.round(2).tolist()} vs label "
        f"{label_low.tolist()} to {label_high.tolist()} (within one step: {box_ok}); volume error {100 * volume_error:+.2f} % (reported); attempts {stats['attempts']}",
    )
    impossible = limit["impossibleStats"]
    report(
        impossible["step"] == 16 and impossible["overLimit"] is True and impossible["closed"],
        f"f. maxTriangles 1: stops at step {impossible['step']} with overLimit {impossible['overLimit']}, {impossible['triangleCount']} triangles, closed {impossible['closed']}",
    )


def check_worker(worker_results):
    print("== g. the worker (mcWorkerSource in a real Worker in Chrome) vs the direct call")
    if "pageError" in worker_results or "workerError" in worker_results:
        report(False, f"g. worker page error: {worker_results.get('pageError') or worker_results.get('workerError')}")
        return
    for case_id in ["sphere20_s1", "noise_s0.6_limit", "sphere80_s0", "sphere80_s1"]:
        r = worker_results[case_id]
        identical = r["ok"] and r["samePositions"] and r["sameNormals"] and r["sameIndices"] and r["sameStats"]
        extra = ""
        recount_ok = True
        if r["mesh"]:
            positions, faces, _ = js_mesh(r["mesh"])
            edges = edge_report(faces, len(positions))
            recount_ok = edges["oriented"]
            extra = f"; closed and oriented (recounted) {edges['oriented']}"
        report(
            identical and r["detached"] and r["id"] == case_id and r["types"] == ["Float32Array", "Float32Array", "Uint32Array"] and recount_ok,
            f"g. {case_id:16s}: identical positions / normals / indices / stats {identical}, mask buffer transferred {r['detached']}, step {r['step']}, "
            f"{r['triangles']} triangles; worker {r['workerMs']:.0f} ms, round trip {r['roundTripMs']:.0f} ms, direct {r['directMs']:.0f} ms{extra}",
        )
    bad = worker_results["bad"]
    report(bad["ok"] is False and bad["id"] == "bad" and "Uint8Array" in str(bad["error"]), f"g. bad request (no mask): ok {bad['ok']}, error \"{bad['error']}\"")


def check_timing(js):
    print("== h. time in Chrome (median of 3 runs)")
    # Limits, about 5-10x what a Linux workstation measured (Chrome, 2026-11-12: extract 47-88 ms, worker part 94-364 ms), so
    # that a slower PC or an iPad passes while a slow algorithm (per-voxel allocations, a search per vertex
    # instead of the slab caches: typically 10-100x slower) fails:
    #   extract < 500 ms: mcExtractMask runs on the page's main thread (it scans the whole label volume for the
    #     label's box, 16.7 M voxels for 256^3), so the page freezes that long; half a second is noticeable
    #     once, acceptable;
    #   worker part (smoothing, marching, normals, stats) < 3000 ms: it runs in the worker, the page stays
    #     usable and only the mesh comes later.
    for case_id in ["time_sphere80_s0", "time_sphere80_s1", "time_blobs256_s0", "time_blobs256_s1"]:
        runs = js[case_id].get("runs")
        if not runs:
            report(False, f"h. {case_id}: {js[case_id]}")
            continue
        median = lambda key: float(np.median([run[key] for run in runs]))  # noqa: E731
        worker_part = median("ms") - median("msExtract")
        first = runs[0]
        error = (first["volumeVoxels"] - first["labelVoxels"]) / first["labelVoxels"]
        report(
            median("msExtract") < 500 and worker_part < 3000 and first["closed"] and first["oriented"],
            f"h. {case_id:18s}: {first['labelVoxels']} voxels, {first['triangleCount']} triangles, closed {first['closed']}, volume error {100 * error:+.3f} %; "
            f"extract {median('msExtract'):.0f} ms (limit 500), smooth {median('msSmooth'):.0f}, march {median('msMarch'):.0f}, normals {median('msNormals'):.0f}, "
            f"stats {median('msStats'):.0f}, worker part {worker_part:.0f} ms (limit 3000); first run {first['ms']:.0f} ms in total",
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Check 30_mcubes.js (marching cubes of label masks) against scikit-image and SciPy in headless Chrome.")
    parser.add_argument("--seed", type=int, default=2026, help="seed of the random noise and blobs (default 2026)")
    parser.add_argument("--chrome", default=DEFAULT_CHROME, help="Chrome that runs the JavaScript (default: DP_CHROME from env.sh, else the Windows Chrome seen from WSL, else google-chrome)")
    parser.add_argument("--module", default=None, help="path of 30_mcubes.js (default: js/30_mcubes.js, else stagec_modules/30_mcubes.js next to this script)")
    args = parser.parse_args()

    module_path = args.module
    if module_path is None:
        existing = [path for path in MODULE_CANDIDATES if os.path.exists(path)]
        if not existing:
            sys.exit(f"30_mcubes.js not found in {MODULE_CANDIDATES}; give it with --module")
        module_path = existing[0]
    if not os.path.exists(module_path):
        sys.exit(f"{module_path} does not exist")
    if not args.chrome or not os.path.exists(args.chrome):
        sys.exit(f"Chrome not found at '{args.chrome}'; give it with --chrome (or source env.sh)")
    print(f"module {module_path}; platform {PLATFORM}; Chrome {args.chrome}; pages in {PAGE_DIR}")

    rng = np.random.default_rng(args.seed)
    calls, data = make_calls(rng)
    js = run_js_in_chrome(calls, args.chrome, module_path)
    for call_id, result in js.items():
        if isinstance(result, dict) and "thrown" in result:
            print(f"JavaScript error in call {call_id}: {result['thrown']}")
    worker_results = run_worker_page(make_worker_calls(data), args.chrome, module_path)

    check_table(js)
    check_closed(js, data)
    check_volume(js, data)
    check_skimage(js, data)
    check_orientation(js, data)
    check_smoothing(js, data)
    check_coarsening(js, data)
    check_worker(worker_results)
    check_timing(js)

    failed = CHECK_LINES.count(False)
    print(f"cli_mcubes: {len(CHECK_LINES)} checks, {failed} failed")
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
