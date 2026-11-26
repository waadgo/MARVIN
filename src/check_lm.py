#!/usr/bin/env python3
"""Command-line check of DisplayPad's landmark-fit maths (js/22_lm_math.js) against SciPy and minc-toolkit.

The JavaScript really runs: there is no node on this PC, so the script writes a small page with the test
inputs next to copies of js/11_xfm_math.js and js/22_lm_math.js in the temp folder (the Windows one on WSL),
opens it in a headless Chrome with its own profile (--chrome-profile, default "lm_check_profile") and reads
the results back from the page (--dump-dom).

Checks from before stage D (one PASS / FAIL line each; rigid, sim7, scale9 and affine):
  a. exact recovery: a known transform of each family applied to 8 random landmarks is found again
     (largest matrix element difference and largest landmark error below 1e-6);
  b. landmarks with 1 mm noise: the same fit as an independent SciPy least_squares (rigid, sim7, scale9)
     or numpy.linalg.lstsq (affine) solution, within 1e-6 mm on the landmarks and 1e-6 mm² in the cost;
  c. leave-one-out errors equal a brute-force Python recomputation within 1e-6 mm;
  d. impossible inputs give ok: false with the right reason (too few, on one line, in one plane, ...);
  e. tagtoxfm -lsq6 / -lsq7 / -lsq12 on a .tag file written by lmWriteTag give the same transform as lmFit
     (1e-3 mm); -lsq9 is the S·R family and, polished to its minimum, equals lmFit (its own search stops
     0.001-0.07 mm short); the direction (moving -> target) is tested, not assumed;
  f. lmParseTag reads that file back exactly, reads what MINC itself writes, a Volumes = 1 file and a file
     with weights / ids / no labels, and refuses files that are not tag files;
  g. mincresample -transformation fit.xfm -like target.mnc moving.mnc puts a bright blob drawn at each
     moving landmark onto the target landmark (centroid within 0.5 voxel);
  plus the time of one fit of 50 landmarks (below 5 ms).

Checks of stage D (the 10-number type lsq10 and thin-plate splines; their own random numbers, so the data of
the checks above are the same as before stage D):
  h. lsq10, T(x) = Rx(φ)·S·R·x + t: a known φ = 12° is found again (1e-6 mm) with its numbers; a φ = 0
     transform gives the scale9 fit; with 1 mm noise the fit equals SciPy's and its leave-one-out equals a
     brute-force recomputation (1e-6 mm); on three .tag files tagtoxfm -lsq10 (run beside -lsq9) has a sum
     of squares not smaller than the app's (1e-9 relative), the app's 3×3 part M has (M·Mᵀ)[0][1] and
     (M·Mᵀ)[0][2] zero (1e-9 relative: the mark of Rx(φ)·S·R), and the app's search started from
     tagtoxfm's matrix ends at the app's own matrix (1e-6); impossible inputs, the menu texts of
     lmKindProblem / lmKindNote, and the minimums tagtoxfm itself asks for;
  i. thin-plate splines (f = target world → moving world): on three .tag files (5, 12 and 40 pairs)
     tagtoxfm -tps writes the same Points and Displacements as lmFitTps, number by number (1e-6 relative;
     the fallback, f at 1,000 random points to 1e-6 mm, is only used when the solvers differ more, and
     the line says which one was used); f passes through every landmark (1e-9 mm); the app's fast
     evaluator equals tagtoxfm's spline at 1,000 random points; lmParseTpsXfm(lmWriteTpsXfm(...)) and
     lmParseTpsXfm on tagtoxfm's file; leave-one-out vs a NumPy recomputation; mincresample with the
     app's spline .xfm moves moving blobs onto the target landmarks (0.5 voxel); refusals (4 pairs, target
     landmarks in one plane, two target landmarks at one place, files that are not 3-D splines with
     Invert_Flag = True);
  plus one line with the time of one lsq10 fit of 50 landmarks and of one spline fit of 50 landmarks with
  256×256 evaluations.

Inputs:  js/11_xfm_math.js and js/22_lm_math.js (next to this script); all landmarks are made here from
         seeded random numbers (--seed).
Outputs: scratch files in testout/lm/ (tag, xfm and MINC files, replaced on every run; --work-dir) and the
         generated page in <DP_TMP>/lm_check/ (on WSL: below the Windows temp folder %TEMP%),
         or in <DP_TMP>/<profile>_page/ for another --chrome-profile. Printed: one line per check, the last
         line exactly "cli_lm: <n> checks, <f> failed". Exit code 0 only when nothing failed.
Conventions: world millimetres, RAS. A transform T maps moving-volume world mm to target world mm
         (the app's convention, js/11_xfm_math.js). The 9-parameter family is T(x) = S·R·x + t with the
         scales along the target axes (the family of tagtoxfm -lsq9, see js/22_lm_math.js); lsq10 adds a
         turn Rx(φ) after the scales (tagtoxfm -lsq10). A thin-plate spline f maps the other way, target
         world → moving world, as tagtoxfm stores it (Invert_Flag = True).
Concurrency: two runs at the same time need different --chrome-profile names (and --work-dir folders):
         each run only stops Chromes of its own profile, and keeps its page in its own folder.
Dependencies: FreeSurfer's fspython or another Python with numpy, scipy and nibabel, MINC 1.9.18 tools
         (tagtoxfm, transform_tags, rawtominc, mincresample), Chrome (Windows Chrome reachable from WSL, or
         google-chrome on Linux; env.sh finds it).
Example:
  /usr/local/freesurfer/8.1.0/bin/fspython check_lm.py
  ./check_lm.sh --seed 7            (the same, with MINC on PATH; other random landmarks)
  cd src && . ./env.sh && "$DP_PYTHON" check_lm.py --work-dir /tmp/lm_mine --chrome-profile lm_check_profile_mine
"""
import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
import types

import nibabel as nib
import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation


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
DEFAULT_WORK_DIR = os.path.join(SCRIPT_DIR, "testout", "lm")
# Platform: env.sh (sourced by check_lm.sh and run_all_offline.sh) sets DP_PLATFORM, DP_CHROME, DP_TMP,
# DP_TMP_CHROME and DP_MINC_BIN. Without them (script started by hand): the WSL platform, the MINC tools on
# the PATH and the Windows temp folder (windows_temp_folders, below).
PLATFORM = os.environ.get("DP_PLATFORM", "wsl")
DEFAULT_CHROME = os.environ.get("DP_CHROME", "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe")
# The minc-toolkit folder: DP_MINC_BIN (set by env.sh), else the folder of mincinfo on the PATH, else
# /usr/local/bin (where the programs are then simply not found, and the checks say so).
DEFAULT_MINC_BIN = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")
# The page lives in a temp folder that Chrome can open as a file:// URL (the Windows temp folder on WSL).
if "DP_TMP" in os.environ and "DP_TMP_CHROME" in os.environ:
    TMP_SHELL = os.environ["DP_TMP"]
    TMP_CHROME = os.environ["DP_TMP_CHROME"]
else:
    TMP_SHELL, TMP_CHROME = windows_temp_folders()
# Own profile name; the app's test Chromes use dp_test_profile* and are never touched here.
# configure_chrome_profile (below) sets the four names from --chrome-profile; these are the defaults.
DEFAULT_CHROME_PROFILE = "lm_check_profile"
CHROME_PROFILE_NAME = DEFAULT_CHROME_PROFILE
PAGE_DIR_WSL = os.path.join(TMP_SHELL, "lm_check")
if PLATFORM == "wsl":
    PAGE_URL = "file:///" + TMP_CHROME.replace("\\", "/") + "/lm_check/page.html"
    CHROME_PROFILE = TMP_CHROME + "\\lm_check_profile"
else:
    PAGE_URL = "file://" + os.path.join(TMP_CHROME, "lm_check", "page.html")
    CHROME_PROFILE = os.path.join(TMP_CHROME, "lm_check_profile")
KINDS = ["rigid", "sim7", "scale9", "affine"]
MINC_OPTION = {"rigid": "-lsq6", "sim7": "-lsq7", "scale9": "-lsq9", "lsq10": "-lsq10", "affine": "-lsq12"}
# Stage D: the six types of MNI register in its menu order (internal keys of js/22_lm_math.js) and the table
# LM_KIND_INFO must equal (register's own words, the tagtoxfm option, the number of numbers, the menu texts).
KIND_ORDER = ["rigid", "sim7", "scale9", "lsq10", "affine", "tps"]
EXPECTED_KIND_INFO = {
    "rigid": {"order": 1, "registerName": "3 Rot'ns & 3 Transl'ns", "flag": "-lsq6", "numbers": 6, "label": "6 · 3 rotations, 3 translations", "detail": "rigid · tagtoxfm -lsq6 · register's default"},
    "sim7": {"order": 2, "registerName": "3 Rot'ns & 3 Transl'ns & 1 Scale", "flag": "-lsq7", "numbers": 7, "label": "7 · 3 rotations, 3 translations, 1 scale", "detail": "tagtoxfm -lsq7"},
    "scale9": {"order": 3, "registerName": "3 Rot'ns & 3 Transl'ns & 3 Scales", "flag": "-lsq9", "numbers": 9, "label": "9 · 3 rotations, 3 translations, 3 scales", "detail": "tagtoxfm -lsq9"},
    "lsq10": {"order": 4, "registerName": "3 Rot'ns & 3 Transl'ns & 3 Scales & X shear", "flag": "-lsq10", "numbers": 10, "label": "10 · 3 rotations, 3 translations, 3 scales, X shear", "detail": "tagtoxfm -lsq10"},
    "affine": {"order": 5, "registerName": "Full Affine 12 Parameter", "flag": "-lsq12", "numbers": 12, "label": "12 · full affine", "detail": "tagtoxfm -lsq12"},
    "tps": {"order": 6, "registerName": "Thin Plate Splines (Non-linear)", "flag": "-tps", "numbers": None, "label": "Thin-plate spline (non-linear)", "detail": "tagtoxfm -tps"},
}

# Runs inside the page: each call names one operation of js/22_lm_math.js; the results go into <pre id="out">.
RUNNER_JS = r"""
(function () {
  function runOne(c) {
    if (c.op === "fit") return lmFit(c.P, c.Q, c.kind);
    if (c.op === "loo") return lmLeaveOneOut(c.P, c.Q, c.kind);
    if (c.op === "constants") {
      const minimum = {};
      for (const kind of LM_KIND_ORDER) minimum[kind] = lmMinPoints(kind);
      return { kinds: LM_KINDS, minimum, targetVolume: LM_TAG_TARGET_VOLUME, info: LM_KIND_INFO, order: LM_KIND_ORDER };
    }
    // ---- stage D ----
    // lsq10 started from a given 4×4 matrix (tagtoxfm's answer): only φ of the start is used
    if (c.op === "fitStart") return lmFitLsq10(c.P, c.Q, c.start);
    // the menu: why a type is greyed (null when it can be fitted) and the note for 3 pairs
    if (c.op === "kindProblem") return { problem: lmKindProblem(c.P, c.Q, c.kind, c.names), note: lmKindNote(c.kind, c.P.length) };
    // a spline fit alone (for the refusals); note the order: target first
    if (c.op === "tps") return lmFitTps(c.target, c.moving);
    // a spline through the pairs as a .tag file stores them, its .xfm text read back, its values at the
    // landmarks and at probe points (both ways of evaluating it) and its leave-one-out distances
    if (c.op === "tpsTag") {
      const text = lmWriteTag(lmTagFromPairs(c.moving, c.target, null));
      const pairs = lmPairsFromTag(lmParseTag(text));
      const tps = lmFitTps(pairs.target, pairs.moving);
      if (!tps.ok) return { text, pairs, tps };
      const evaluate = lmTpsMakeEvaluator(tps);
      const out = new Float64Array(3);
      const evaluator = (p) => Array.from(evaluate(p[0], p[1], p[2], out));
      const xfm = lmWriteTpsXfm(tps, c.comment);
      const parsed = lmParseTpsXfm(xfm);
      return {
        text, pairs, tps, xfm, parsed,
        rewritten: parsed.ok ? lmWriteTpsXfm(parsed, c.comment) : null,
        atLandmarksApply: pairs.target.map((p) => lmTpsApply(tps, p)),
        atLandmarksEvaluator: pairs.target.map(evaluator),
        atProbesEvaluator: c.probes.map(evaluator),
        loo: lmLeaveOneOut(pairs.moving, pairs.target, "tps"),
        looDirect: lmTpsLeaveOneOut(pairs.target, pairs.moving),
      };
    }
    if (c.op === "parseTps") return lmParseTpsXfm(c.text);
    if (c.op === "timeStageD") {
      // ms of one lsq10 fit, and of one spline fit + the 256×256 evaluations of one slice (median of runs)
      const lsq10 = [], tps = [];
      let total = 0;
      for (let r = 0; r < c.runs; r++) {
        let t0 = performance.now();
        lmFit(c.P, c.Q, "lsq10");
        lsq10.push(performance.now() - t0);
        t0 = performance.now();
        const evaluate = lmTpsMakeEvaluator(lmFitTps(c.Q, c.P));
        const out = new Float64Array(3);
        for (let i = 0; i < 256; i++) for (let j = 0; j < 256; j++) total += evaluate(c.corner[0] + i * c.step, c.corner[1] + j * c.step, c.corner[2], out)[0];
        tps.push(performance.now() - t0);
      }
      lsq10.sort((a, b) => a - b);
      tps.sort((a, b) => a - b);
      // total is returned so that the evaluations cannot be skipped as unused
      return { lsq10: lsq10[Math.floor(lsq10.length / 2)], tps: tps[Math.floor(tps.length / 2)], finite: Number.isFinite(total) };
    }
    if (c.op === "tagFile") {
      const tag = lmTagFromPairs(c.moving, c.target, c.labels);
      const text = lmWriteTag(tag);
      const parsed = lmParseTag(text);
      const pairs = lmPairsFromTag(parsed);
      const fits = {}, swapped = {};
      for (const kind of c.kinds) {
        fits[kind] = lmFit(pairs.moving, pairs.target, kind);
        swapped[kind] = lmFit(pairs.target, pairs.moving, kind);
      }
      return { text, parsed, pairs, fits, swapped, rewritten: lmWriteTag(parsed) };
    }
    if (c.op === "parse") return lmParseTag(c.text);
    if (c.op === "parseWrite") {
      const parsed = lmParseTag(c.text);
      return { parsed, rewritten: lmWriteTag(parsed) };
    }
    if (c.op === "pairs") return lmPairsFromTag(lmParseTag(c.text));
    if (c.op === "fitXfm") {
      const fit = lmFit(c.P, c.Q, c.kind);
      return { fit, xfm: fit.ok ? writeXfmText(fit.T, "landmark fit made by check_lm.py") : null };
    }
    if (c.op === "time") {
      // ms per fit: average over a batch, median and slowest of the batches
      const perFit = [];
      for (let s = 0; s < c.batches; s++) {
        const t0 = performance.now();
        for (let r = 0; r < c.batchSize; r++) lmFit(c.P, c.Q, c.kind);
        perFit.push((performance.now() - t0) / c.batchSize);
      }
      perFit.sort((a, b) => a - b);
      return { median: perFit[Math.floor(perFit.length / 2)], slowest: perFit[perFit.length - 1] };
    }
    throw new Error("unknown op " + c.op);
  }
  const out = {};
  for (const call of window.lmCheckCalls) {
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
<html><head><meta charset="utf-8"><title>lm check</title></head>
<body><pre id="err"></pre><pre id="out">not run</pre>
<script>window.onerror = function (m, s, l) { document.getElementById("err").textContent += m + " (" + s + ":" + l + ")\\n"; };</script>
<script src="11_xfm_math.js"></script>
<script src="22_lm_math.js"></script>
<script src="calls.js"></script>
<script src="runner.js"></script>
</body></html>
"""

CHECK_LINES = []


def report(passed, text):
    """Print one PASS / FAIL line and remember the outcome."""
    CHECK_LINES.append(bool(passed))
    print(("PASS " if passed else "FAIL ") + text, flush=True)


# ============================================================ running the JavaScript
def configure_chrome_profile(name):
    """Use the Chrome profile folder <DP_TMP>/<name> for this run (option --chrome-profile).

    Sets the globals CHROME_PROFILE_NAME, CHROME_PROFILE (the folder as Chrome sees it), PAGE_DIR_WSL and
    PAGE_URL (the check page). The default name "lm_check_profile" keeps the page in <DP_TMP>/lm_check/ as
    before; any other name gets its own page folder <DP_TMP>/<name>_page/, so that two runs at the same time
    (for example run_all_offline.sh and a run with --chrome-profile lm_check_profile_builder) never write
    over each other's page. Raises ValueError for a name that is not letters, digits, "_" and "-" only
    (the name is put into a file path and into the pkill pattern of stop_check_chromes).
    """
    global CHROME_PROFILE_NAME, CHROME_PROFILE, PAGE_DIR_WSL, PAGE_URL
    # [A-Za-z0-9_-]+ = one or more letters, digits, "_" or "-"; fullmatch: the whole name, nothing else
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name):
        raise ValueError(f"--chrome-profile {name!r}: use letters, digits, _ and - only")
    page_folder = "lm_check" if name == DEFAULT_CHROME_PROFILE else name + "_page"
    CHROME_PROFILE_NAME = name
    PAGE_DIR_WSL = os.path.join(TMP_SHELL, page_folder)
    if PLATFORM == "wsl":
        PAGE_URL = "file:///" + TMP_CHROME.replace("\\", "/") + "/" + page_folder + "/page.html"
        CHROME_PROFILE = TMP_CHROME + "\\" + name
    else:
        PAGE_URL = "file://" + os.path.join(TMP_CHROME, page_folder, "page.html")
        CHROME_PROFILE = os.path.join(TMP_CHROME, name)


def stop_check_chromes():
    """Stop only the Chrome processes started with this run's profile (never the app's test Chromes)."""
    # WSL: PowerShell's -like is a substring match here, so with the default name it would also stop the
    # Chromes of a longer profile name such as lm_check_profile_builder (not tested on WSL; kept as it was)
    command = (
        "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | "
        f"Where-Object {{ $_.CommandLine -like '*{CHROME_PROFILE_NAME}*' }} | "
        "ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
    )
    if PLATFORM == "wsl":
        subprocess.run(["powershell.exe", "-NoProfile", "-Command", command], capture_output=True, timeout=60)
    else:
        # Linux: only this user's processes (-u) whose command line (-f) names exactly this profile folder.
        # Pattern (extended regular expression): "user-data-dir=", then [^ ]* = the folder path (no spaces),
        # "/" + the name, then ( |$) = a space or the end of the command line, so that lm_check_profile
        # does not also match lm_check_profile_builder.
        pattern = "user-data-dir=[^ ]*/" + CHROME_PROFILE_NAME + "( |$)"
        subprocess.run(["pkill", "-u", os.environ.get("USER", ""), "-f", "--", pattern], capture_output=True, timeout=60)


def run_js_in_chrome(calls, chrome_path):
    """Run the calls in a headless Chrome page that loads js/11_xfm_math.js and js/22_lm_math.js.

    calls: list of {"id", "op", ...} (see RUNNER_JS). Returns {id: result} as JSON values.
    """
    os.makedirs(PAGE_DIR_WSL, exist_ok=True)
    for name in ["11_xfm_math.js", "22_lm_math.js"]:
        shutil.copyfile(os.path.join(SCRIPT_DIR, "js", name), os.path.join(PAGE_DIR_WSL, name))
    with open(os.path.join(PAGE_DIR_WSL, "calls.js"), "w", encoding="utf-8") as f:
        f.write("window.lmCheckCalls = " + json.dumps(calls) + ";\n")
    with open(os.path.join(PAGE_DIR_WSL, "runner.js"), "w", encoding="utf-8") as f:
        f.write(RUNNER_JS)
    with open(os.path.join(PAGE_DIR_WSL, "page.html"), "w", encoding="utf-8") as f:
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
        finished = subprocess.run(command, capture_output=True, text=True, timeout=180)
    except subprocess.TimeoutExpired:
        stop_check_chromes()
        raise RuntimeError("Chrome did not finish the check page within 180 s")
    page_errors = re.search(r'<pre id="err">(.*?)</pre>', finished.stdout, re.S)
    if page_errors and page_errors.group(1).strip():
        print("JavaScript errors on the check page:\n" + html.unescape(page_errors.group(1)))
    found = re.search(r'<pre id="out">(.*?)</pre>', finished.stdout, re.S)
    if not found or found.group(1) == "not run":
        raise RuntimeError(f"The check page produced no results (Chrome exit code {finished.returncode}); stderr: {finished.stderr[-500:]}")
    return json.loads(html.unescape(found.group(1)))


# ============================================================ transforms and reference fits (Python)
def apply_transform(T, points):
    """T (4×4) applied to points (n×3), column-vector convention."""
    points = np.asarray(points, dtype=float)
    return points @ T[:3, :3].T + T[:3, 3]


def matrix_from_parameters(kind, params):
    """4×4 T of family `kind` from params = shift t (3, mm), rotation vector (3, rad), then the scales
    (lsq10: then φ, rad)."""
    R = Rotation.from_rotvec(params[3:6]).as_matrix()
    if kind == "rigid":
        L = R
    elif kind == "sim7":
        L = params[6] * R
    elif kind == "lsq10":
        # lsq10: scale9, then a turn by φ about the x axis (the tagtoxfm -lsq10 family Rx(φ)·S·R)
        L = Rotation.from_euler("x", params[9]).as_matrix() @ np.diag(params[6:9]) @ R
    else:
        # scale9: the scales act after the rotation, along the target axes (the tagtoxfm -lsq9 family)
        L = np.diag(params[6:9]) @ R
    T = np.eye(4)
    T[:3, :3] = L
    T[:3, 3] = params[0:3]
    return T


def random_parameters(kind, rng):
    """Random parameters: rotation up to 30° about a random axis, shift up to 40 mm, scales 0.8-1.25."""
    axis = rng.normal(size=3)
    axis /= np.linalg.norm(axis)
    rotation_vector = axis * np.radians(rng.uniform(5, 30))
    direction = rng.normal(size=3)
    shift_mm = direction / np.linalg.norm(direction) * rng.uniform(5, 40)
    if kind == "rigid":
        return np.r_[shift_mm, rotation_vector]
    if kind == "sim7":
        return np.r_[shift_mm, rotation_vector, rng.uniform(0.8, 1.25)]
    if kind == "lsq10":
        # φ between 5° and 40° either way (only stage D cases use it, so older cases draw the same numbers)
        return np.r_[shift_mm, rotation_vector, rng.uniform(0.8, 1.25, 3), np.radians(rng.choice([-1, 1]) * rng.uniform(5, 40))]
    return np.r_[shift_mm, rotation_vector, rng.uniform(0.8, 1.25, 3)]


def random_transform(kind, rng):
    """(T, params) of a random transform of family `kind`; params is None for affine."""
    if kind != "affine":
        params = random_parameters(kind, rng)
        return matrix_from_parameters(kind, params), params
    # affine: rotation · scales · rotation (includes shear), plus a shift
    first = matrix_from_parameters("rigid", random_parameters("rigid", rng))
    second = matrix_from_parameters("scale9", random_parameters("scale9", rng))
    return second @ first, None


def reference_fit(kind, P, Q, start_params):
    """Independent least-squares fit: SciPy least_squares on the family's parameters (start_params),
    or numpy.linalg.lstsq on [x y z 1] for affine. Returns the 4×4 T."""
    P = np.asarray(P, dtype=float)
    Q = np.asarray(Q, dtype=float)
    if kind == "affine":
        design = np.c_[P, np.ones(len(P))]
        coefficients = np.linalg.lstsq(design, Q, rcond=None)[0]
        T = np.eye(4)
        T[:3, :] = coefficients.T
        return T

    def residuals(params):
        return (apply_transform(matrix_from_parameters(kind, params), P) - Q).ravel()

    # 3-point differences ("trf"; method "lm" always uses 2-point ones, which stop about 1e-7 mm short)
    result = least_squares(residuals, start_params, method="trf", jac="3-point", xtol=1e-15, ftol=1e-15, gtol=1e-15, max_nfev=100000)
    return matrix_from_parameters(kind, result.x)


def fit_cost(T, P, Q):
    """Sum over landmarks of |T·p − q|² (mm²), the quantity every fit makes smallest."""
    return float(((apply_transform(T, P) - np.asarray(Q)) ** 2).sum())


def largest_point_difference(T1, T2, P):
    """Largest distance (mm) between T1·p and T2·p over the points."""
    return float(np.linalg.norm(apply_transform(T1, P) - apply_transform(T2, P), axis=1).max())


def scale9_parameters_from_matrix(T):
    """Parameters [t, rotation vector, sx, sy, sz] of a T = S·R + t (rows of the 3×3 part have norms s)."""
    L = T[:3, :3]
    scales = np.sqrt(np.diag(L @ L.T))
    R = np.diag(1 / scales) @ L
    return np.r_[T[:3, 3], Rotation.from_matrix(R).as_rotvec(), scales]


def relative_off_diagonal(M):
    """Largest off-diagonal element of a 3×3 matrix relative to its largest diagonal element."""
    diagonal = np.diag(np.diag(M))
    return float(np.abs(M - diagonal).max() / np.abs(diagonal).max())


def js_matrix(fit):
    return np.array(fit["T"], dtype=float)


def matrix_from_shown_parameters(params):
    """4×4 T rebuilt in Python from the numbers lmFit shows (params of an lsq10 fit: angles in degrees,
    R = Rz·Ry·Rx, T(x) = Rx(shearX)·diag(sx, sy, sz)·R·x + [tx, ty, tz]); an independent reading of what
    the numbers mean."""
    def turn(axis, degrees):
        return Rotation.from_euler(axis, degrees, degrees=True).as_matrix()

    R = turn("z", params["rz"]) @ turn("y", params["ry"]) @ turn("x", params["rx"])
    T = np.eye(4)
    T[:3, :3] = turn("x", params.get("shearX", 0.0)) @ np.diag([params["sx"], params["sy"], params["sz"]]) @ R
    T[:3, 3] = [params["tx"], params["ty"], params["tz"]]
    return T


def gram_first_row_off_diagonal(T):
    """(|(M·Mᵀ)[0][1]|, |(M·Mᵀ)[0][2]|) relative to the largest |element| of M·Mᵀ, M = the 3×3 part of T.
    Both are 0 for every M = Rx(φ)·S·R (M·Mᵀ = Rx(φ)·S²·Rx(φ)ᵀ, whose first row is [sx², 0, 0])."""
    M = T[:3, :3]
    gram = M @ M.T
    largest = np.abs(gram).max()
    return float(abs(gram[0, 1]) / largest), float(abs(gram[0, 2]) / largest)


# ============================================================ thin-plate splines (Python, independent of the app)
# f(x) = Σ_i w_i·|x − p_i| + a0 + A·x maps the TARGET world to the MOVING world; p_i = target landmarks,
# f(p_i) = moving landmarks. weights: (n + 4) × 3 array, rows 0 … n−1 = w_i, row n = a0, rows n+1 … n+3 =
# the coefficients of x, y, z (libminc's order of "Displacements"; see js/22_lm_math.js).
def tps_solve(target, moving):
    """Weights of the spline through (target[i] → moving[i]): numpy.linalg.solve of the (n + 4)² system."""
    target = np.asarray(target, dtype=float)
    moving = np.asarray(moving, dtype=float)
    n = len(target)
    system = np.zeros((n + 4, n + 4))
    system[:n, :n] = np.linalg.norm(target[:, None, :] - target[None, :, :], axis=-1)
    system[:n, n] = 1
    system[n, :n] = 1
    system[:n, n + 1 :] = target
    system[n + 1 :, :n] = target.T
    right_side = np.zeros((n + 4, 3))
    right_side[:n] = moving
    return np.linalg.solve(system, right_side)


def tps_apply(points, weights, X):
    """f at the rows of X (m × 3, target world mm) → m × 3 moving world mm."""
    points = np.asarray(points, dtype=float)
    weights = np.asarray(weights, dtype=float)
    X = np.asarray(X, dtype=float)
    n = len(points)
    distances = np.linalg.norm(X[:, None, :] - points[None, :, :], axis=-1)
    return weights[n] + X @ weights[n + 1 :] + distances @ weights[:n]


def relative_difference(a, b):
    """Largest |a − b| relative to the largest |b| (0 when both are 0)."""
    a = np.asarray(a, dtype=float)
    b = np.asarray(b, dtype=float)
    largest = np.abs(b).max()
    return float(np.abs(a - b).max() / largest) if largest > 0 else float(np.abs(a - b).max())


# ============================================================ MINC files
def read_xfm(path):
    """4×4 matrix of a linear MINC .xfm."""
    text = open(path).read()
    numbers = [float(v) for v in text.split("Linear_Transform =")[1].split(";")[0].split()]
    return np.vstack([np.array(numbers).reshape(3, 4), [0, 0, 0, 1]])


def read_tps_xfm(path):
    """(points n × 3, weights (n + 4) × 3) of a thin-plate spline .xfm written by tagtoxfm -tps.
    Stops when the file is not one 3-D spline with Invert_Flag = True (what the checks assume)."""
    text = open(path).read()
    # "%" starts a comment up to the end of the line; [^\n]* = every character up to the line break
    body = re.sub(r"%[^\n]*", "", text)
    for needed in ["Transform_Type = Thin_Plate_Spline_Transform;", "Invert_Flag = True;", "Number_Dimensions = 3;"]:
        if needed not in body:
            raise RuntimeError(f"{path}: no '{needed}'")
    points = np.array([float(v) for v in body.split("Points =")[1].split(";")[0].split()]).reshape(-1, 3)
    weights = np.array([float(v) for v in body.split("Displacements =")[1].split(";")[0].split()]).reshape(-1, 3)
    if len(weights) != len(points) + 4:
        raise RuntimeError(f"{path}: {len(points)} points but {len(weights)} rows of Displacements")
    return points, weights


def run_tool(command, work_dir):
    """Run one MINC tool; stop with its output when it fails."""
    finished = subprocess.run(command, capture_output=True, text=True, cwd=work_dir)
    if finished.returncode != 0:
        raise RuntimeError(f"{' '.join(command)} failed:\n{finished.stdout}\n{finished.stderr}")
    return finished


def minc_grid_affine(steps, starts, direction_cosines):
    """Voxel (i, j, k: x, y, z index) → world mm of a MINC grid: world = D · (start + index · step),
    D = the three direction cosines as columns."""
    D = np.array(direction_cosines, dtype=float).T
    A = np.eye(4)
    A[:3, :3] = D @ np.diag(steps)
    A[:3, 3] = D @ np.asarray(starts, dtype=float)
    return A


def write_minc_volume(path, data_xyz, steps, starts, direction_cosines, work_dir):
    """Write a float MINC volume with rawtominc. data_xyz is indexed [i, j, k] = [x, y, z]."""
    raw_path = path + ".raw"
    # rawtominc reads z slowest, x fastest
    np.ascontiguousarray(np.transpose(data_xyz, (2, 1, 0)), dtype="<f4").tofile(raw_path)
    nx, ny, nz = data_xyz.shape
    command = ["rawtominc", "-clobber", "-float", "-input", raw_path]
    for axis, step, start, cosines in zip("xyz", steps, starts, direction_cosines):
        command += [f"-{axis}step", repr(step), f"-{axis}start", repr(start), f"-{axis}dircos"] + [repr(v) for v in cosines]
    command += [path, str(nz), str(ny), str(nx)]
    run_tool(command, work_dir)
    os.remove(raw_path)


def blob_volume(affine, shape, centres_mm, sigma_mm):
    """Sum of Gaussian blobs (peak 1000) at the given world positions, sampled on a voxel grid."""
    i, j, k = np.meshgrid(*[np.arange(n) for n in shape], indexing="ij")
    world = np.stack([i, j, k, np.ones_like(i)], axis=-1) @ affine.T
    data = np.zeros(shape)
    for centre in centres_mm:
        distance2 = ((world[..., :3] - centre) ** 2).sum(axis=-1)
        data += 1000 * np.exp(-distance2 / (2 * sigma_mm**2))
    return data


def blob_centroids_in_voxels(image, expected_mm, radius_voxels):
    """Intensity centroid (voxel indices of the image array) of the blob near each expected world point,
    and the expected point in the same voxel indices."""
    data = np.asarray(image.dataobj, dtype=float)
    to_voxel = np.linalg.inv(image.affine)
    centroids, expected_voxels = [], []
    for point in expected_mm:
        expected_voxel = to_voxel[:3, :3] @ point + to_voxel[:3, 3]
        centre = np.round(expected_voxel).astype(int)
        box = tuple(slice(max(c - radius_voxels, 0), c + radius_voxels + 1) for c in centre)
        weights = data[box]
        grids = np.meshgrid(*[np.arange(s.start, s.start + n) for s, n in zip(box, weights.shape)], indexing="ij")
        centroids.append([float((g * weights).sum() / weights.sum()) for g in grids])
        expected_voxels.append(expected_voxel)
    return np.array(centroids), np.array(expected_voxels)


# ============================================================ test data
def random_points(rng, n):
    """n landmarks spread over a brain-sized box (±60 mm)."""
    return rng.uniform(-60, 60, (n, 3))


def make_cases(rng):
    """All inputs of the checks. Returns (calls for the page, data the checks need)."""
    calls, data = [], {}

    calls.append({"id": "constants", "op": "constants"})

    # a. exact recovery
    for kind in KINDS:
        T_true, _ = random_transform(kind, rng)
        P = random_points(rng, 8)
        Q = apply_transform(T_true, P)
        data[f"exact_{kind}"] = (T_true, P, Q)
        calls.append({"id": f"exact_{kind}", "op": "fit", "P": P.tolist(), "Q": Q.tolist(), "kind": kind})

    # b. noisy landmarks (σ = 1 mm), and c. leave-one-out on another noisy set
    for kind in KINDS:
        for name, n in [("noisy", 10), ("loo", 8)]:
            T_true, params = random_transform(kind, rng)
            P = random_points(rng, n)
            Q = apply_transform(T_true, P) + rng.normal(0, 1, (n, 3))
            data[f"{name}_{kind}"] = (T_true, params, P, Q)
            op = "fit" if name == "noisy" else "loo"
            calls.append({"id": f"{name}_{kind}", "op": op, "P": P.tolist(), "Q": Q.tolist(), "kind": kind})
    for kind, n in [("rigid", 3), ("affine", 4)]:
        P = random_points(rng, n)
        calls.append({"id": f"loo_minimum_{kind}", "op": "loo", "P": P.tolist(), "Q": (P + 5).tolist(), "kind": kind})

    # d. impossible inputs: (id, kind, P, Q, words the reason must contain)
    line = [[0, 0, 0], [10, 20, 30], [25, 50, 75], [-7, -14, -21], [40, 80, 120]]
    oblique_plane = [[0, 0, 0], [30, 0, 10], [0, 30, 20], [30, 30, 30], [15, 5, 10]]  # z = (x + 2y) / 3
    general = random_points(rng, 6).tolist()
    T_rotation = matrix_from_parameters("rigid", np.r_[5, -3, 2, 0.2, -0.1, 0.3])
    flat_target = [[0, 0, 5], [40, 0, 5], [0, 40, 5], [40, 40, 5], [15, 25, 5]]  # target plane z = 5
    moving_for_flat_target = apply_transform(np.linalg.inv(T_rotation), flat_target).tolist()
    near_line = [[0, 0, 0], [50, 0, 0], [100, 0.01, 0]]
    degenerate = [
        ("too_few_rigid", "rigid", general[:2], general[:2], "at least 3 landmarks"),
        ("too_few_scale9", "scale9", general[:3], general[:3], "at least 4 landmarks"),
        ("too_few_affine", "affine", general[:3], general[:3], "at least 4 landmarks"),
        ("line_rigid", "rigid", line[:3], general[:3], "lie on one line"),
        ("line_sim7", "sim7", line[:3], general[:3], "lie on one line"),
        ("line_scale9", "scale9", line[:4], general[:4], "lie on one line"),
        ("line_affine", "affine", line, general[:5], "lie on one line"),
        ("plane_affine", "affine", oblique_plane[:4], general[:4], "lie in one plane"),
        ("target_line_rigid", "rigid", general[:3], line[:3], "target landmarks lie on one line"),
        ("same_place_rigid", "rigid", [[12.5, -3, 40]] * 3, general[:3], "all at the same place"),
        ("lengths_differ", "rigid", general[:4], general[:3], "same number of landmarks"),
        ("flat_target_scale9", "scale9", moving_for_flat_target, flat_target, "do not fix the three scales"),
        ("flat_target_affine", "affine", general[:4], flat_target[:4], "squashes the volume flat"),
    ]
    data["degenerate"] = degenerate
    for case_id, kind, P, Q, _ in degenerate:
        calls.append({"id": case_id, "op": "fit", "P": P, "Q": Q, "kind": kind})
    # cases that must still work: almost on a line (0.01 mm off over 100 mm), scale9 on an oblique plane
    calls.append({"id": "near_line_rigid", "op": "fit", "P": near_line, "Q": apply_transform(T_rotation, near_line).tolist(), "kind": "rigid"})
    T_scale9, _ = random_transform("scale9", rng)
    data["oblique_scale9"] = (T_scale9, oblique_plane[:4])
    calls.append({"id": "oblique_scale9", "op": "fit", "P": oblique_plane[:4], "Q": apply_transform(T_scale9, oblique_plane[:4]).tolist(), "kind": "scale9"})

    # e. / f. a tag file of 10 noisy pairs, and a pure-shift probe for the direction
    T_true, _ = random_transform("affine", rng)
    P = random_points(rng, 10)
    Q = apply_transform(T_true, P) + rng.normal(0, 1, (10, 3))
    labels = ["anterior commissure", "posterior commissure", 'left "pole"', "right pole", "L5", "L6", "L7", "back\\slash", "L9", ""]
    data["tag"] = (P, Q, labels)
    calls.append({"id": "tag", "op": "tagFile", "moving": P.tolist(), "target": Q.tolist(), "labels": labels, "kinds": KINDS})
    shift_mm = np.array([10.0, -20.0, 30.0])
    probe_moving = random_points(rng, 5)
    data["probe"] = (probe_moving, shift_mm)
    calls.append({"id": "probe", "op": "tagFile", "moving": probe_moving.tolist(), "target": (probe_moving + shift_mm).tolist(), "labels": None, "kinds": ["rigid"]})

    # f. hand-written tag files
    volume1_text = (
        "MNI Tag Point File\r\n"
        "% a comment before Volumes\r\n"
        "Volumes = 1;\r\n"
        "%second comment\r\n"
        "\r\n"
        'Points = 1.5 -2.25 3 "first on the Points line"\r\n'
        ' 1e1 2.5E-1 -.5 0.75 3 4 "with weight and ids"\r\n'
        " +4 5. 6 1.0 1 \"old DisplayPad: weight and structure id only\"\r\n"
        "% a comment inside the list\r\n"
        ' 7 8 9 "escaped \\"quotes\\" and a back\\\\slash"\r\n'
        " 10 11 12 unquoted\r\n"
        " -1 -2 -3;\r\n"
    )
    volume1_expected = {
        "volumes": 1,
        "comment": "a comment before Volumes\nsecond comment\na comment inside the list",
        "points": [
            {"a": [1.5, -2.25, 3], "b": None, "weight": None, "structureId": None, "patientId": None, "label": "first on the Points line"},
            {"a": [10, 0.25, -0.5], "b": None, "weight": 0.75, "structureId": 3, "patientId": 4, "label": "with weight and ids"},
            {"a": [4, 5, 6], "b": None, "weight": 1.0, "structureId": 1, "patientId": None, "label": "old DisplayPad: weight and structure id only"},
            {"a": [7, 8, 9], "b": None, "weight": None, "structureId": None, "patientId": None, "label": 'escaped "quotes" and a back\\slash'},
            {"a": [10, 11, 12], "b": None, "weight": None, "structureId": None, "patientId": None, "label": "unquoted"},
            {"a": [-1, -2, -3], "b": None, "weight": None, "structureId": None, "patientId": None, "label": None},
        ],
    }
    volume2_text = (
        "MNI Tag Point File\nVolumes = 2;\n\nPoints =\n"
        " 1 2 3 4 5 6 0.5 7 8\n"
        " -1.25 0 2 3 4 5 1 -1 -1\n"
        " 9 8 7 6 5 4\n"
        ";\n"
    )
    volume2_expected = {
        "volumes": 2,
        "comment": "",
        "points": [
            {"a": [1, 2, 3], "b": [4, 5, 6], "weight": 0.5, "structureId": 7, "patientId": 8, "label": None},
            {"a": [-1.25, 0, 2], "b": [3, 4, 5], "weight": 1, "structureId": -1, "patientId": -1, "label": None},
            {"a": [9, 8, 7], "b": [6, 5, 4], "weight": None, "structureId": None, "patientId": None, "label": None},
        ],
    }
    data["volume1"] = volume1_expected
    data["volume2"] = volume2_expected
    calls.append({"id": "volume1", "op": "parse", "text": volume1_text})
    calls.append({"id": "volume2", "op": "parse", "text": volume2_text})
    calls.append({"id": "empty", "op": "parseWrite", "text": "MNI Tag Point File\nVolumes = 2;\n\nPoints =;\n"})
    calls.append({"id": "not_tag", "op": "parse", "text": "MNI Transform File\nTransform_Type = Linear;\nLinear_Transform =\n 1 0 0 0\n 0 1 0 0\n 0 0 1 0;\n"})
    calls.append({"id": "cut_short", "op": "parse", "text": "MNI Tag Point File\nVolumes = 2;\nPoints =\n 1 2 3 4 5 6\n 7 8 9 10 11 12"})
    calls.append({"id": "bad_line", "op": "parse", "text": "MNI Tag Point File\nVolumes = 2;\nPoints =\n 1 2 3 4 5 6\n 7 8 9 \"only one position\";\n"})
    calls.append({"id": "one_volume_pairs", "op": "pairs", "text": "MNI Tag Point File\nVolumes = 1;\nPoints =\n 1 2 3\n 4 5 6;\n"})

    # g. landmarks for the mincresample test: blobs 31 mm or more apart, inside both grids
    blob_moving = np.array([[22, 0, 0], [-22, 0, 0], [0, 22, 0], [0, -22, 0], [0, 0, 22], [0, 0, -22]], dtype=float)
    T_rigid = matrix_from_parameters("rigid", np.r_[6, -8, 5, np.radians(np.array([10, -12, 15]))])
    # affine with shear: an explicit 3×3 part and a shift
    T_affine = np.eye(4)
    T_affine[:3, :3] = [[1.10, 0.12, -0.05], [-0.08, 0.92, 0.10], [0.06, -0.04, 1.05]]
    T_affine[:3, 3] = [-4, 6, -3]
    data["resample"] = {"moving": blob_moving, "rigid": T_rigid, "affine": T_affine}
    for kind, T in [("rigid", T_rigid), ("affine", T_affine)]:
        calls.append({"id": f"resample_{kind}", "op": "fitXfm", "P": blob_moving.tolist(), "Q": apply_transform(T, blob_moving).tolist(), "kind": kind})

    # timing: 50 noisy landmarks per kind
    for kind in KINDS:
        T_true, _ = random_transform(kind, rng)
        P = random_points(rng, 50)
        Q = apply_transform(T_true, P) + rng.normal(0, 1, (50, 3))
        calls.append({"id": f"time_{kind}", "op": "time", "P": P.tolist(), "Q": Q.tolist(), "kind": kind, "batches": 15, "batchSize": 20})
    return calls, data


def smooth_warp(points, rng):
    """A smooth non-linear map of the points (for the spline checks): a random scale9 transform plus a
    sine-shaped displacement of up to 4 mm along each axis."""
    T, _ = random_transform("scale9", rng)
    phases = rng.uniform(0, 2 * np.pi, 3)
    displacement_mm = 4 * np.sin(points[:, [1, 2, 0]] / 20 + phases)
    return apply_transform(T, points) + displacement_mm


def make_stage_d_cases(rng):
    """Inputs of the stage D checks (h: lsq10, i: thin-plate splines, the timing line). rng is a generator
    of its own (main makes it from [seed, 10]), so that make_cases draws the same numbers as before stage D.
    Returns (calls for the page, data the checks need)."""
    calls, data = [], {}
    names = {"moving": "rB.mnc", "target": "rA.mnc"}

    # h. a known lsq10 with φ = 12° (sy and sz far apart, so that φ is well defined); R = Rz·Ry·Rx of
    # 8°, −11°, 17° (SciPy's extrinsic "xyz" angles give exactly that product)
    rotation_vector = Rotation.from_euler("xyz", [8, -11, 17], degrees=True).as_rotvec()
    params_12 = np.r_[4, -7, 9, rotation_vector, 1.12, 0.88, 1.05, np.radians(12)]
    T_12 = matrix_from_parameters("lsq10", params_12)
    P = random_points(rng, 8)
    data["lsq10_phi12"] = (T_12, P, {"rx": 8, "ry": -11, "rz": 17, "tx": 4, "ty": -7, "tz": 9, "sx": 1.12, "sy": 0.88, "sz": 1.05, "shearX": 12})
    calls.append({"id": "lsq10_phi12", "op": "fit", "P": P.tolist(), "Q": apply_transform(T_12, P).tolist(), "kind": "lsq10"})

    # h. φ = 0 by construction (a scale9 transform): the lsq10 fit must be the scale9 fit
    T_9, _ = random_transform("scale9", rng)
    P = random_points(rng, 8)
    data["lsq10_phi0"] = (T_9, P)
    for kind in ["lsq10", "scale9"]:
        calls.append({"id": f"phi0_{kind}", "op": "fit", "P": P.tolist(), "Q": apply_transform(T_9, P).tolist(), "kind": kind})

    # h. 1 mm noise: 10 landmarks against SciPy, 8 landmarks for the leave-one-out
    for name, n in [("noisy", 10), ("loo", 8)]:
        T_true, params = random_transform("lsq10", rng)
        P = random_points(rng, n)
        Q = apply_transform(T_true, P) + rng.normal(0, 1, (n, 3))
        data[f"lsq10_{name}"] = (T_true, params, P, Q)
        calls.append({"id": f"lsq10_{name}", "op": "fit" if name == "noisy" else "loo", "P": P.tolist(), "Q": Q.tolist(), "kind": "lsq10"})

    # h. three .tag files for tagtoxfm -lsq9 and -lsq10: 12 pairs with 1 mm noise, φ of the truth 10°, −25°, 40°
    for index, phi_degrees in enumerate([10, -25, 40]):
        params = random_parameters("lsq10", rng)
        params[9] = np.radians(phi_degrees)
        T_true = matrix_from_parameters("lsq10", params)
        P = random_points(rng, 12)
        Q = apply_transform(T_true, P) + rng.normal(0, 1, (12, 3))
        data[f"lsq10_tag{index}"] = phi_degrees
        calls.append({"id": f"lsq10_tag{index}", "op": "tagFile", "moving": P.tolist(), "target": Q.tolist(), "labels": None, "kinds": ["scale9", "lsq10"]})

    # h. impossible inputs: (id, kind, P, Q, words the reason must contain)
    general = random_points(rng, 6).tolist()
    line = [[0, 0, 0], [10, 20, 30], [25, 50, 75], [-7, -14, -21]]
    oblique_plane = [[0, 0, 0], [30, 0, 10], [0, 30, 20], [30, 30, 30]]  # z = (x + 2y) / 3
    T_scale9, _ = random_transform("scale9", rng)
    plane_target = apply_transform(T_scale9, oblique_plane).tolist()
    refusals = [
        ("lsq10_too_few", "lsq10", general[:3], general[:3], "at least 4 landmarks"),
        ("lsq10_line", "lsq10", line, general[:4], "lie on one line"),
        ("lsq10_plane", "lsq10", oblique_plane, plane_target, "lie in one plane"),
        ("tps_through_lmfit", "tps", general[:5], general[:5], "lmFitTps"),
    ]
    data["lsq10_refusals"] = refusals
    for case_id, kind, P, Q, _ in refusals:
        calls.append({"id": case_id, "op": "fit", "P": P, "Q": Q, "kind": kind})

    # h. the menu: (id, kind, P, Q, expected {problem, note}); file names rB.mnc (moving) and rA.mnc (target)
    flat_target = [[0, 0, 5], [40, 0, 5], [0, 40, 5], [40, 40, 5], [15, 25, 5]]  # target plane z = 5
    general_target = apply_transform(T_scale9, general).tolist()
    duplicate_target = [general_target[0], general_target[1], general_target[2], general_target[3], general_target[1]]
    menu = [
        ("menu_rigid_3", "rigid", general[:3], general_target[:3], {"problem": None, "note": "register and tagtoxfm need 4"}),
        ("menu_sim7_4", "sim7", general[:4], general_target[:4], {"problem": None, "note": None}),
        ("menu_lsq10_3", "lsq10", general[:3], general_target[:3], {"problem": {"code": "too_few", "text": "needs 4 pairs, you have 3", "need": 4, "have": 3}, "note": None}),
        ("menu_lsq10_6", "lsq10", general, general_target, {"problem": None, "note": None}),
        (
            "menu_lsq10_plane",
            "lsq10",
            oblique_plane,
            plane_target,
            {"problem": {"code": "plane", "text": "the landmarks of rB.mnc lie in one plane (for example a single slice): only 6, 7 and 9 can be determined"}, "note": None},
        ),
        ("menu_tps_4", "tps", general[:4], general_target[:4], {"problem": {"code": "too_few", "text": "needs 5 pairs, you have 4", "need": 5, "have": 4}, "note": None}),
        ("menu_tps_5", "tps", general[:5], general_target[:5], {"problem": None, "note": None}),
        (
            "menu_tps_flat_target",
            "tps",
            general[:5],
            flat_target,
            {"problem": {"code": "target_plane", "text": "the landmarks of rA.mnc lie in one plane (for example a single slice): a thin-plate spline needs them spread in 3D"}, "note": None},
        ),
        (
            "menu_tps_duplicate",
            "tps",
            general[:5],
            duplicate_target,
            {"problem": {"code": "duplicate", "text": "two landmarks of rA.mnc are at the same place (pairs 2 and 5)", "pairs": [1, 4]}, "note": None},
        ),
    ]
    data["menu"] = menu
    for case_id, kind, P, Q, _ in menu:
        calls.append({"id": case_id, "op": "kindProblem", "P": P, "Q": Q, "kind": kind, "names": names})
    # h. .tag files with 3, 4 and 5 pairs for the minimums tagtoxfm itself asks for
    for n in [3, 4, 5]:
        calls.append({"id": f"minimum_tag{n}", "op": "tagFile", "moving": general[:n], "target": general_target[:n], "labels": None, "kinds": []})

    # i. three spline sets (5 = the minimum, 12 and 40 pairs): target landmarks spread over ±60 mm, moving
    # landmarks a smooth non-linear map of them, and 1,000 random probe points over ±70 mm
    for index, n in enumerate([5, 12, 40]):
        target = random_points(rng, n)
        moving = smooth_warp(target, rng)
        probes = rng.uniform(-70, 70, (1000, 3))
        data[f"tps_set{index}"] = (target, moving, probes)
        calls.append({"id": f"tps_set{index}", "op": "tpsTag", "moving": moving.tolist(), "target": target.tolist(), "probes": probes.tolist(), "comment": [f"thin-plate spline made by check_lm.py, set {index + 1}"]})

    # i. the mincresample blobs: the moving blobs of check g (31 mm or more apart) and target landmarks that a
    # mild rigid motion plus 0.75 mm of independent noise per landmark makes (so the spline is not linear).
    # The noise is kept small because the bend of the spline also moves a blob's centroid a little: with
    # 1.5 mm (seed 7) an exact resample through f puts one centroid 0.53 voxel from its landmark.
    blob_moving = np.array([[22, 0, 0], [-22, 0, 0], [0, 22, 0], [0, -22, 0], [0, 0, 22], [0, 0, -22]], dtype=float)
    T_mild = matrix_from_parameters("rigid", np.r_[3, -4, 2, np.radians(np.array([6, -5, 8]))])
    blob_target = apply_transform(T_mild, blob_moving) + rng.normal(0, 0.75, (6, 3))
    data["tps_blobs"] = (blob_moving, blob_target)
    calls.append({"id": "tps_blobs", "op": "tpsTag", "moving": blob_moving.tolist(), "target": blob_target.tolist(), "probes": [], "comment": ["thin-plate spline made by check_lm.py (blob test)"]})

    # i. impossible splines: (id, target, moving, words the reason must contain); 4 pairs, target landmarks in
    # one plane, two target landmarks at one place (pairs 2 and 5)
    shifted = (np.array(general) + 3).tolist()
    tps_refusals = [
        ("tps_four", general[:4], shifted[:4], "needs at least 5 landmarks"),
        ("tps_coplanar", flat_target, shifted[:5], "target landmarks lie in one plane"),
        ("tps_duplicate", general[:4] + [general[1]], shifted[:5], "two target landmarks are at the same place (pairs 2 and 5)"),
    ]
    data["tps_refusals"] = tps_refusals
    for case_id, target, moving, _ in tps_refusals:
        calls.append({"id": case_id, "op": "tps", "target": target, "moving": moving})

    # i. .xfm files lmParseTpsXfm must refuse, and the valid hand-made file they are made from
    valid_rows = ["MNI Transform File", "% hand-made spline", "", "Transform_Type = Thin_Plate_Spline_Transform;", "Invert_Flag = True;", "Number_Dimensions = 3;", "Points ="]
    valid_rows += [" 0 0 0", " 10 0 0", " 0 10 0", " 0 0 10", " 10 10 10;", "Displacements ="]
    valid_rows += [" 0.01 0 0", " 0 0.02 0", " 0 0 0.03", " -0.01 -0.02 0", " 0 0 -0.03", " 1 2 3", " 1 0 0", " 0 1 0", " 0 0 1;"]
    valid_text = "\n".join(valid_rows) + "\n"
    parse_cases = [
        ("parse_valid", valid_text, None),
        ("parse_linear", "MNI Transform File\nTransform_Type = Linear;\nLinear_Transform =\n 1 0 0 0\n 0 1 0 0\n 0 0 1 0;\n", "not a thin-plate spline"),
        ("parse_invert_false", valid_text.replace("Invert_Flag = True;", "Invert_Flag = False;"), "Invert_Flag = True"),
        ("parse_no_invert_flag", valid_text.replace("Invert_Flag = True;\n", ""), "Invert_Flag = True"),
        ("parse_two_dimensions", valid_text.replace("Number_Dimensions = 3;", "Number_Dimensions = 2;"), "Number_Dimensions = 2"),
        ("parse_row_missing", valid_text.replace(" 0 0 1;", ";"), "Displacements needs 27 numbers"),
    ]
    data["parse_cases"] = parse_cases
    for case_id, text, _ in parse_cases:
        calls.append({"id": case_id, "op": "parseTps", "text": text})

    # timing: one lsq10 fit of 50 noisy landmarks; one spline fit of the same 50 pairs plus 256×256
    # evaluations on an axial plane of 0.5 mm pixels (−64 … +63.5 mm), median of 7 runs
    T_true, _ = random_transform("lsq10", rng)
    P = random_points(rng, 50)
    Q = apply_transform(T_true, P) + rng.normal(0, 1, (50, 3))
    calls.append({"id": "time_stage_d", "op": "timeStageD", "P": P.tolist(), "Q": Q.tolist(), "runs": 7, "corner": [-64, -64, 0], "step": 0.5})
    return calls, data


# ============================================================ the checks
def check_constants(js):
    result = js["constants"]
    # stage D: lsq10 joins the matrix types; tps has a minimum (decision D5: 3, 3, 4, 4, 4, 5) but no LM_KINDS entry
    expected_kinds = {"rigid": 6, "sim7": 7, "scale9": 9, "lsq10": 10, "affine": 12}
    expected_minimum = {"rigid": 3, "sim7": 3, "scale9": 4, "lsq10": 4, "affine": 4, "tps": 5}
    report(
        result.get("kinds") == expected_kinds and result.get("minimum") == expected_minimum and result.get("targetVolume") == 1,
        f"constants: LM_KINDS {result.get('kinds')}, lmMinPoints {result.get('minimum')}, LM_TAG_TARGET_VOLUME {result.get('targetVolume')}",
    )
    info = result.get("info") or {}
    differing = [kind for kind in KIND_ORDER if info.get(kind) != EXPECTED_KIND_INFO[kind]] + [kind for kind in info if kind not in EXPECTED_KIND_INFO]
    report(
        not differing and result.get("order") == KIND_ORDER,
        f"constants: LM_KIND_INFO holds register's six types with their words, tagtoxfm options and numbers (differing: {differing or 'none'}); LM_KIND_ORDER {result.get('order')}",
    )


def check_exact_recovery(js, data):
    print("== a. exact recovery (8 landmarks, no noise)")
    for kind in KINDS:
        T_true, P, Q = data[f"exact_{kind}"]
        fit = js[f"exact_{kind}"]
        if not fit.get("ok"):
            report(False, f"a. exact {kind}: fit failed: {fit}")
            continue
        matrix_difference = float(np.abs(js_matrix(fit) - T_true).max())
        largest_error = max(fit["errors"])
        report(matrix_difference < 1e-6 and largest_error < 1e-6, f"a. exact {kind:6s}: T max element difference {matrix_difference:.1e}, largest landmark error {largest_error:.1e} mm (limit 1e-6)")


def check_noisy_against_scipy(js, data):
    print("== b. 10 landmarks with 1 mm noise vs SciPy / NumPy least squares")
    for kind in KINDS:
        T_true, params, P, Q = data[f"noisy_{kind}"]
        fit = js[f"noisy_{kind}"]
        if not fit.get("ok"):
            report(False, f"b. noisy {kind}: fit failed: {fit}")
            continue
        T_js = js_matrix(fit)
        T_ref = reference_fit(kind, P, Q, params)
        point_difference = largest_point_difference(T_js, T_ref, P)
        cost_js, cost_ref = fit_cost(T_js, P, Q), fit_cost(T_ref, P, Q)
        proper = np.linalg.det(T_js[:3, :3]) > 0
        report(
            point_difference <= 1e-6 and abs(cost_js - cost_ref) <= 1e-6 and proper,
            f"b. noisy {kind:6s}: T·p vs {'lstsq' if kind == 'affine' else 'least_squares'} {point_difference:.1e} mm, cost {cost_js:.9f} vs {cost_ref:.9f} mm², det {np.linalg.det(T_js[:3, :3]):.4f}",
        )
        # errors and rms reported by lmFit belong to its own T
        errors = np.linalg.norm(apply_transform(T_js, P) - Q, axis=1)
        rms = float(np.sqrt((errors**2).mean()))
        error_difference = float(np.abs(errors - np.array(fit["errors"])).max())
        report(error_difference < 1e-9 and abs(rms - fit["rms"]) < 1e-9, f"b. noisy {kind:6s}: errors and rms match T (largest difference {error_difference:.1e} mm, rms {fit['rms']:.4f} mm)")


def check_leave_one_out(js, data):
    print("== c. leave-one-out vs brute force (8 noisy landmarks)")
    for kind in KINDS:
        T_true, params, P, Q = data[f"loo_{kind}"]
        loo_js = js[f"loo_{kind}"]
        loo_python = []
        for i in range(len(P)):
            keep = [k for k in range(len(P)) if k != i]
            T_without = reference_fit(kind, P[keep], Q[keep], params)
            loo_python.append(float(np.linalg.norm(apply_transform(T_without, P[i : i + 1])[0] - Q[i])))
        if not isinstance(loo_js, list) or any(v is None for v in loo_js):
            report(False, f"c. leave-one-out {kind}: JS gave {loo_js}")
            continue
        difference = float(np.abs(np.array(loo_js) - np.array(loo_python)).max())
        report(difference <= 1e-6, f"c. leave-one-out {kind:6s}: largest difference {difference:.1e} mm (errors {min(loo_js):.2f} to {max(loo_js):.2f} mm)")
    minimum_results = [js["loo_minimum_rigid"], js["loo_minimum_affine"]]
    report(all(r == [None] * len(r) for r in minimum_results), f"c. leave-one-out with the minimum count (3 rigid, 4 affine) is null for every landmark: {minimum_results}")


def check_degenerate(js, data):
    print("== d. impossible inputs")
    for case_id, kind, P, Q, words in data["degenerate"]:
        result = js[case_id]
        report(result.get("ok") is False and words in str(result.get("reason")), f"d. {case_id} ({kind}, {len(P)} points): {result.get('reason') if not result.get('ok') else 'unexpectedly fitted'}")
    near_line = js["near_line_rigid"]
    report(near_line.get("ok") is True and max(near_line["errors"]) < 1e-6, f"d. near_line_rigid (0.01 mm off a 100 mm line) is still fitted: ok {near_line.get('ok')}, largest error {max(near_line.get('errors') or [float('nan')]):.1e} mm")
    T_scale9, P = data["oblique_scale9"]
    oblique = js["oblique_scale9"]
    difference = float(np.abs(js_matrix(oblique) - T_scale9).max()) if oblique.get("ok") else float("nan")
    report(oblique.get("ok") is True and difference < 1e-6, f"d. oblique_scale9 (4 landmarks in an oblique plane fix all 9 numbers): ok {oblique.get('ok')}, T max element difference {difference:.1e}")


def check_tagtoxfm(js, data, work_dir):
    """e. tagtoxfm on the file written by lmWriteTag; returns the path of that file."""
    print("== e. tagtoxfm on the .tag file written by lmWriteTag (10 pairs, 1 mm noise)")
    tag = js["tag"]
    tag_path = os.path.join(work_dir, "noisy_pairs.tag")
    with open(tag_path, "w", newline="") as f:
        f.write(tag["text"])
    P = np.array(tag["pairs"]["moving"])
    Q = np.array(tag["pairs"]["target"])
    minc_matrices = {}
    for kind in KINDS:
        xfm_path = os.path.join(work_dir, f"tagtoxfm_{kind}.xfm")
        run_tool(["tagtoxfm", "-clobber", MINC_OPTION[kind], tag_path, xfm_path], work_dir)
        minc_matrices[kind] = read_xfm(xfm_path)
    for kind in ["rigid", "sim7", "affine"]:
        T_js = js_matrix(tag["fits"][kind])
        difference = largest_point_difference(minc_matrices[kind], T_js, P)
        report(difference <= 1e-3, f"e. tagtoxfm {MINC_OPTION[kind]:6s} = lmFit {kind:6s}: T·p differ by {difference:.1e} mm (limit 1e-3), costs {fit_cost(minc_matrices[kind], P, Q):.6f} / {fit_cost(T_js, P, Q):.6f} mm²")

    # -lsq9: the family (3×3 part M = S·R has M·Mᵀ diagonal; M = R·S would have Mᵀ·M diagonal)
    M = minc_matrices["scale9"][:3, :3]
    report(
        relative_off_diagonal(M @ M.T) < 1e-9 and relative_off_diagonal(M.T @ M) > 1e-3,
        f"e. tagtoxfm -lsq9 family is T = S·R + t (scales along the target axes): off-diagonal of M·Mᵀ {relative_off_diagonal(M @ M.T):.1e}, of Mᵀ·M {relative_off_diagonal(M.T @ M):.1e}",
    )
    # tagtoxfm -lsq9 is an iterative search that stops 0.001 to 0.07 mm (seeds 1-8), sometimes millimetres,
    # short of the minimum, so its raw answer is shown, not judged. Judged: polishing tagtoxfm's answer
    # within the same family (SciPy from tagtoxfm's own parameters) reaches lmFit's T, and lmFit's
    # sum of squares is not larger than tagtoxfm's.
    T_js9 = js_matrix(tag["fits"]["scale9"])
    T_polished = reference_fit("scale9", P, Q, scale9_parameters_from_matrix(minc_matrices["scale9"]))
    raw_difference = largest_point_difference(minc_matrices["scale9"], T_js9, P)
    polished_difference = largest_point_difference(T_polished, T_js9, P)
    cost_minc, cost_js = fit_cost(minc_matrices["scale9"], P, Q), fit_cost(T_js9, P, Q)
    report(
        polished_difference <= 1e-6 and cost_js <= cost_minc + 1e-9,
        f"e. tagtoxfm -lsq9  = lmFit scale9: T·p differ by {polished_difference:.1e} mm after polishing tagtoxfm's answer (limit 1e-6), "
        f"{raw_difference:.1e} mm as tagtoxfm wrote it (its search stops early); costs tagtoxfm {cost_minc:.6f} >= lmFit {cost_js:.6f} mm²",
    )

    # direction: tagtoxfm's .xfm equals lmFit(moving, target), not lmFit(target, moving)
    minc_minimum = {"rigid": minc_matrices["rigid"], "sim7": minc_matrices["sim7"], "scale9": T_polished, "affine": minc_matrices["affine"]}
    same = max(largest_point_difference(minc_minimum[k], js_matrix(tag["fits"][k]), P) for k in KINDS)
    swapped = min(largest_point_difference(minc_minimum[k], js_matrix(tag["swapped"][k]), P) for k in KINDS)
    report(
        same <= 1e-3 and swapped > 1.0,
        f"e. direction: tagtoxfm's .xfm = lmFit(moving, target) within {same:.1e} mm for all 4 kinds (-lsq9 polished); lmFit(target, moving) differs by at least {swapped:.1f} mm",
    )
    probe_moving, shift_mm = data["probe"]
    probe_path = os.path.join(work_dir, "shift_probe.tag")
    with open(probe_path, "w", newline="") as f:
        f.write(js["probe"]["text"])
    run_tool(["tagtoxfm", "-clobber", "-lsq6", probe_path, os.path.join(work_dir, "shift_probe.xfm")], work_dir)
    T_probe = read_xfm(os.path.join(work_dir, "shift_probe.xfm"))
    probe_js = js_matrix(js["probe"]["fits"]["rigid"])
    report(
        np.abs(T_probe[:3, 3] - shift_mm).max() < 1e-6 and np.abs(T_probe[:3, :3] - np.eye(3)).max() < 1e-9 and np.abs(probe_js - T_probe).max() < 1e-6,
        f"e. direction probe: target = moving + {shift_mm.tolist()} mm, volume 1 = target; tagtoxfm -lsq6 shift {np.round(T_probe[:3, 3], 9).tolist()} mm, lmFit shift {np.round(probe_js[:3, 3], 9).tolist()} mm",
    )
    return tag_path


def check_tag_files(js, data, tag_path, work_dir, chrome_path):
    print("== f. reading and writing .tag files")
    tag = js["tag"]
    P, Q, labels = data["tag"]
    parsed = tag["parsed"]
    printed = lambda points: [[float("%.15g" % v) for v in p] for p in points]  # noqa: E731  (MINC's %.15g)
    sanitized = [label.replace('"', "'").replace("\\", "/") for label in labels]
    exact_moving = [pt["b"] for pt in parsed["points"]] == printed(P)
    exact_target = [pt["a"] for pt in parsed["points"]] == printed(Q)
    exact_labels = [pt["label"] for pt in parsed["points"]] == sanitized
    no_extras = all(pt["weight"] is None and pt["structureId"] is None and pt["patientId"] is None for pt in parsed["points"])
    report(
        parsed["volumes"] == 2 and exact_moving and exact_target and exact_labels and no_extras and tag["rewritten"] == tag["text"],
        f"f. lmParseTag reads lmWriteTag's file back exactly (volume 1 = target {exact_target}, volume 2 = moving {exact_moving}, labels {exact_labels}, "
        f"written again identical {tag['rewritten'] == tag['text']}; \" becomes ' and \\ becomes / in labels)",
    )

    # MINC reads the file (transform_tags with an identity transform) and writes it its own way
    identity_path = os.path.join(work_dir, "identity.xfm")
    with open(identity_path, "w") as f:
        f.write("MNI Transform File\n\nTransform_Type = Linear;\nLinear_Transform =\n 1 0 0 0\n 0 1 0 0\n 0 0 1 0;\n")
    minc_tag_path = os.path.join(work_dir, "noisy_pairs_rewritten_by_minc.tag")
    run_tool(["transform_tags", tag_path, identity_path, minc_tag_path], work_dir)
    minc_text = open(minc_tag_path, newline="").read()
    second = run_js_in_chrome([{"id": "minc_written", "op": "parse", "text": minc_text}], chrome_path)["minc_written"]
    if "thrown" in second:
        report(False, f"f. lmParseTag on the file MINC wrote: {second['thrown']}")
    else:
        same_points = [(pt["a"], pt["b"], pt["label"]) for pt in second["points"]] == [(pt["a"], pt["b"], pt["label"]) for pt in parsed["points"]]
        minc_defaults = all(pt["weight"] == 0 and pt["structureId"] == -1 and pt["patientId"] == -1 for pt in second["points"])
        report(same_points and minc_defaults, f"f. MINC transform_tags reads lmWriteTag's file and lmParseTag reads MINC's copy: same numbers and labels {same_points}, MINC's weight 0 / ids -1 {minc_defaults}")

    for case_id, description in [("volume1", "Volumes = 1, CRLF, comments, escaped quotes, unquoted label, old 2-number extras"), ("volume2", "Volumes = 2 with weights / ids, no labels")]:
        result = js[case_id]
        report(result == data[case_id], f"f. lmParseTag {description}: {'as expected' if result == data[case_id] else json.dumps(result)[:400]}")
    empty = js["empty"]
    report("thrown" not in empty and empty["parsed"]["points"] == [] and empty["rewritten"] == "MNI Tag Point File\nVolumes = 2;\n\nPoints =;\n", f"f. empty point list read and written as MINC does (\"Points =;\"): {json.dumps(empty)[:200]}")
    for case_id, words in [("not_tag", "not an MNI tag file"), ("cut_short", "cut short"), ("bad_line", "line 5"), ("one_volume_pairs", "needs two")]:
        result = js[case_id]
        report(words in str(result.get("thrown")), f"f. {case_id} refused: {result.get('thrown', 'NOT refused: ' + json.dumps(result)[:200])}")


def check_mincresample(js, data, work_dir):
    print("== g. mincresample with the fitted .xfm moves the moving blobs onto the target landmarks")
    blob_moving = data["resample"]["moving"]
    sigma_mm = 2.5
    # moving grid: anisotropic voxels, oblique axes; target grid: 1.5 mm, axis-aligned
    moving_steps = [1.2, 1.5, 1.8]
    moving_shape = (60, 48, 40)
    rotation = Rotation.from_euler("xyz", [8, 0, 12], degrees=True).as_matrix()
    moving_cosines = [rotation[:, 0].tolist(), rotation[:, 1].tolist(), rotation[:, 2].tolist()]
    moving_starts = [-(n - 1) * s / 2 for n, s in zip(moving_shape, moving_steps)]
    target_steps = [1.5, 1.5, 1.5]
    target_shape = (64, 64, 64)
    target_starts = [-(n - 1) * s / 2 for n, s in zip(target_shape, target_steps)]
    target_cosines = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    moving_affine = minc_grid_affine(moving_steps, moving_starts, moving_cosines)
    moving_path = os.path.join(work_dir, "blobs_moving.mnc")
    target_path = os.path.join(work_dir, "blobs_target.mnc")
    write_minc_volume(moving_path, blob_volume(moving_affine, moving_shape, blob_moving, sigma_mm), moving_steps, moving_starts, moving_cosines, work_dir)
    write_minc_volume(target_path, np.zeros(target_shape), target_steps, target_starts, target_cosines, work_dir)
    # the blobs must sit where they were drawn: nibabel's reading of the MINC file agrees with our grid formula
    moving_image = nib.load(moving_path)
    drawn_centroids, drawn_expected = blob_centroids_in_voxels(moving_image, blob_moving, 5)
    if np.abs(drawn_centroids - drawn_expected).max() > 0.05:
        raise RuntimeError(f"blobs_moving.mnc: blobs are not where they were drawn ({np.abs(drawn_centroids - drawn_expected).max():.3f} voxel)")

    for kind in ["rigid", "affine"]:
        result = js[f"resample_{kind}"]
        if not result["fit"].get("ok"):
            report(False, f"g. mincresample {kind}: fit failed {result['fit']}")
            continue
        T_true = data["resample"][kind]
        target_landmarks = apply_transform(T_true, blob_moving)
        xfm_path = os.path.join(work_dir, f"fit_{kind}.xfm")
        with open(xfm_path, "w") as f:
            f.write(result["xfm"])
        resampled_path = os.path.join(work_dir, f"blobs_moving_on_target_{kind}.mnc")
        run_tool(["mincresample", "-clobber", "-quiet", "-trilinear", "-transformation", xfm_path, "-like", target_path, moving_path, resampled_path], work_dir)
        resampled = nib.load(resampled_path)
        centroids, expected = blob_centroids_in_voxels(resampled, target_landmarks, 5)
        miss = float(np.abs(centroids - expected).max())
        motion_voxels = float(np.linalg.norm(target_landmarks - blob_moving, axis=1).max() / target_steps[0])
        report(miss < 0.5, f"g. mincresample {kind:6s}: blob centroids within {miss:.3f} voxel of the target landmarks (limit 0.5; the fit moves landmarks up to {motion_voxels:.1f} voxels)")


def check_timing(js):
    print("== time of one fit of 50 landmarks in Chrome")
    for kind in KINDS:
        result = js[f"time_{kind}"]
        report(result.get("median", 99) < 5, f"time {kind:6s}: {result.get('median', float('nan')):.3f} ms per fit (median of 15 batches of 20; slowest batch {result.get('slowest', float('nan')):.3f} ms; limit 5 ms)")


# ============================================================ stage D checks: h. lsq10
def check_lsq10_fits(js, data):
    print("== h. lsq10 = Rx(φ)·S·R·x + t: known transforms, 1 mm noise vs SciPy, leave-one-out")
    # a known φ = 12°: T and the shown numbers (taken from the fit itself) come back
    T_true, P, truth = data["lsq10_phi12"]
    fit = js["lsq10_phi12"]
    if not fit.get("ok"):
        report(False, f"h. exact lsq10 φ = 12°: fit failed: {fit}")
    else:
        matrix_difference = float(np.abs(js_matrix(fit) - T_true).max())
        largest_error = max(fit["errors"])
        params = fit["params"]
        number_difference = max(abs(params[key] - value) for key, value in truth.items())
        rebuilt_difference = float(np.abs(matrix_from_shown_parameters(params) - js_matrix(fit)).max())
        shown = ", ".join(f"{key} {params[key]:.9g}" for key in truth)
        report(
            matrix_difference < 1e-6 and largest_error < 1e-6 and number_difference < 1e-6 and rebuilt_difference < 1e-9,
            f"h. exact lsq10 φ = 12° (8 landmarks): T max element difference {matrix_difference:.1e}, largest landmark error {largest_error:.1e} mm (limit 1e-6); "
            f"shown numbers {shown} (largest difference to the truth {number_difference:.1e}); they rebuild T in Python to {rebuilt_difference:.1e}",
        )
    # φ = 0 by construction: the lsq10 fit is the scale9 fit and shows shearX 0
    T_9, P = data["lsq10_phi0"]
    fit10, fit9 = js["phi0_lsq10"], js["phi0_scale9"]
    if not (fit10.get("ok") and fit9.get("ok")):
        report(False, f"h. exact lsq10 φ = 0: a fit failed: lsq10 {fit10.get('reason')}, scale9 {fit9.get('reason')}")
    else:
        difference = largest_point_difference(js_matrix(fit10), js_matrix(fit9), P)
        truth_difference = float(np.abs(js_matrix(fit10) - T_9).max())
        report(
            difference <= 1e-6 and truth_difference < 1e-6 and abs(fit10["params"]["shearX"]) < 1e-9,
            f"h. exact lsq10 φ = 0 (a scale9 transform, 8 landmarks): T·p equal lmFit scale9 within {difference:.1e} mm (limit 1e-6), T max element difference to the truth {truth_difference:.1e}, shearX {fit10['params']['shearX']:.1e}°",
        )

    # 1 mm noise: the same minimum as SciPy's least_squares on the 10 numbers (started from the truth)
    T_true, params, P, Q = data["lsq10_noisy"]
    fit = js["lsq10_noisy"]
    if not fit.get("ok"):
        report(False, f"h. noisy lsq10: fit failed: {fit}")
    else:
        T_js = js_matrix(fit)
        T_ref = reference_fit("lsq10", P, Q, params)
        point_difference = largest_point_difference(T_js, T_ref, P)
        cost_js, cost_ref = fit_cost(T_js, P, Q), fit_cost(T_ref, P, Q)
        cost_scale9 = fit_cost(reference_fit("scale9", P, Q, params[:9]), P, Q)
        report(
            point_difference <= 1e-6 and abs(cost_js - cost_ref) <= 1e-6 and np.linalg.det(T_js[:3, :3]) > 0,
            f"h. noisy lsq10 (10 landmarks): T·p vs least_squares {point_difference:.1e} mm, cost {cost_js:.9f} vs {cost_ref:.9f} mm² (SciPy's scale9: {cost_scale9:.6f}), det {np.linalg.det(T_js[:3, :3]):.4f}",
        )
        errors = np.linalg.norm(apply_transform(T_js, P) - Q, axis=1)
        error_difference = float(np.abs(errors - np.array(fit["errors"])).max())
        report(error_difference < 1e-9 and abs(float(np.sqrt((errors**2).mean())) - fit["rms"]) < 1e-9, f"h. noisy lsq10: errors and rms match T (largest difference {error_difference:.1e} mm, rms {fit['rms']:.4f} mm)")

    # leave-one-out: each fit without landmark i redone with SciPy
    T_true, params, P, Q = data["lsq10_loo"]
    loo_js = js["lsq10_loo"]
    if not isinstance(loo_js, list) or any(v is None for v in loo_js):
        report(False, f"h. leave-one-out lsq10: JS gave {loo_js}")
    else:
        loo_python = []
        for i in range(len(P)):
            keep = [k for k in range(len(P)) if k != i]
            T_without = reference_fit("lsq10", P[keep], Q[keep], params)
            loo_python.append(float(np.linalg.norm(apply_transform(T_without, P[i : i + 1])[0] - Q[i])))
        difference = float(np.abs(np.array(loo_js) - np.array(loo_python)).max())
        report(difference <= 1e-6, f"h. leave-one-out lsq10 (8 landmarks): largest difference to SciPy {difference:.1e} mm (errors {min(loo_js):.2f} to {max(loo_js):.2f} mm)")


def check_lsq10_tagtoxfm(js, data, work_dir, chrome_path):
    """h. tagtoxfm -lsq10 beside -lsq9 on three .tag files written by lmWriteTag.

    tagtoxfm's search stops short of the minimum (as for -lsq9, check e), so its answer is not required to
    equal the app's. Judged: the app's sum of squares is not larger than tagtoxfm's; the app's matrix has the
    structure of the family; and the app's search, started from tagtoxfm's matrix, ends at the app's own
    matrix (one more Chrome run, as tagtoxfm's matrices exist only now)."""
    print("== h. tagtoxfm -lsq10 beside -lsq9 on .tag files written by lmWriteTag (12 pairs, 1 mm noise)")
    sets, start_calls = [], []
    for index in range(3):
        tag = js[f"lsq10_tag{index}"]
        tag_path = os.path.join(work_dir, f"lsq10_pairs_{index + 1}.tag")
        with open(tag_path, "w", newline="") as f:
            f.write(tag["text"])
        minc = {}
        for kind in ["scale9", "lsq10"]:
            xfm_path = os.path.join(work_dir, f"tagtoxfm_set{index + 1}_{kind}.xfm")
            run_tool(["tagtoxfm", "-clobber", MINC_OPTION[kind], tag_path, xfm_path], work_dir)
            minc[kind] = read_xfm(xfm_path)
        # the pairs as the .tag file holds them (15 digits), the numbers tagtoxfm read
        P = np.array(tag["pairs"]["moving"])
        Q = np.array(tag["pairs"]["target"])
        sets.append((index, tag, P, Q, minc))
        start_calls.append({"id": f"start{index}", "op": "fitStart", "P": P.tolist(), "Q": Q.tolist(), "start": minc["lsq10"].tolist()})
    started = run_js_in_chrome(start_calls, chrome_path)

    for index, tag, P, Q, minc in sets:
        name = f"h. set {index + 1} (truth φ = {data[f'lsq10_tag{index}']}°)"
        fit10, fit9 = tag["fits"]["lsq10"], tag["fits"]["scale9"]
        if not (fit10.get("ok") and fit9.get("ok")):
            report(False, f"{name}: a fit failed: lsq10 {fit10.get('reason')}, scale9 {fit9.get('reason')}")
            continue
        T10, T9 = js_matrix(fit10), js_matrix(fit9)
        cost_app10, cost_app9 = fit_cost(T10, P, Q), fit_cost(T9, P, Q)
        cost_minc10, cost_minc9 = fit_cost(minc["lsq10"], P, Q), fit_cost(minc["scale9"], P, Q)
        excess = (cost_app10 - cost_minc10) / cost_minc10
        report(
            cost_app10 <= cost_minc10 * (1 + 1e-9),
            f"{name}: sum of squares lmFit lsq10 {cost_app10:.6f} <= tagtoxfm -lsq10 {cost_minc10:.6f} mm² (relative excess {excess:.1e}, limit 1e-9); "
            f"beside -lsq9: tagtoxfm {cost_minc9:.6f}, lmFit scale9 {cost_app9:.6f} mm²",
        )
        app01, app02 = gram_first_row_off_diagonal(T10)
        minc01, minc02 = gram_first_row_off_diagonal(minc["lsq10"])
        report(
            max(app01, app02) <= 1e-9,
            f"{name}: lmFit lsq10's 3×3 part M has (M·Mᵀ)[0][1] {app01:.1e} and [0][2] {app02:.1e} relative (limit 1e-9; tagtoxfm -lsq10: {minc01:.1e}, {minc02:.1e}); shown φ {fit10['params']['shearX']:.4f}°",
        )
        restarted = started[f"start{index}"]
        if not restarted.get("ok"):
            report(False, f"{name}: lmFitLsq10 started from tagtoxfm's matrix failed: {restarted}")
            continue
        T_restarted = js_matrix(restarted)
        element_difference = float(np.abs(T_restarted - T10).max())
        point_difference = largest_point_difference(T_restarted, T10, P)
        report(
            element_difference <= 1e-6 and point_difference <= 1e-6,
            f"{name}: lmFitLsq10 started from tagtoxfm's -lsq10 matrix ends at the app's own matrix: max element difference {element_difference:.1e}, T·p {point_difference:.1e} mm (limit 1e-6); "
            f"tagtoxfm's matrix is {largest_point_difference(minc['lsq10'], T10, P):.1e} mm away",
        )


def check_lsq10_refusals(js, data, work_dir):
    print("== h. impossible inputs, the menu texts (lmKindProblem, lmKindNote) and tagtoxfm's own minimums")
    for case_id, kind, P, Q, words in data["lsq10_refusals"]:
        result = js[case_id]
        report(result.get("ok") is False and words in str(result.get("reason")), f"h. {case_id} ({kind}, {len(P)} points): {result.get('reason') if not result.get('ok') else 'unexpectedly fitted'}")
    for case_id, kind, P, Q, expected in data["menu"]:
        result = js[case_id]
        report(result == expected, f"h. {case_id}: lmKindProblem {json.dumps(result.get('problem'), ensure_ascii=False)}, lmKindNote {json.dumps(result.get('note'))}" + ("" if result == expected else f" (expected {json.dumps(expected, ensure_ascii=False)})"))
    # tagtoxfm refuses fewer than 4 pairs for every linear type (the reason of lmKindNote) and fewer than 5
    # for -tps (LM_MIN_POINTS.tps), and accepts 5 for -tps
    outcomes = {}
    for n, option in [(3, "-lsq6"), (4, "-tps"), (5, "-tps")]:
        tag_path = os.path.join(work_dir, f"minimum_{n}_pairs.tag")
        with open(tag_path, "w", newline="") as f:
            f.write(js[f"minimum_tag{n}"]["text"])
        finished = subprocess.run(["tagtoxfm", "-clobber", option, tag_path, os.path.join(work_dir, f"minimum_{n}_pairs{option}.xfm")], capture_output=True, text=True, cwd=work_dir)
        message = (finished.stdout + finished.stderr).strip().split(": ")[-1]
        outcomes[(n, option)] = (finished.returncode, message)
    refused3 = outcomes[(3, "-lsq6")][0] != 0 and "Need at least 4 points" in outcomes[(3, "-lsq6")][1]
    refused4 = outcomes[(4, "-tps")][0] != 0 and "Need at least 5 points" in outcomes[(4, "-tps")][1]
    accepted5 = outcomes[(5, "-tps")][0] == 0
    report(
        refused3 and refused4 and accepted5,
        f"h. tagtoxfm's own minimums: -lsq6 with 3 pairs '{outcomes[(3, '-lsq6')][1]}', -tps with 4 pairs '{outcomes[(4, '-tps')][1]}', -tps with 5 pairs exit code {outcomes[(5, '-tps')][0]}",
    )


# ============================================================ stage D checks: i. thin-plate splines
def check_tps_against_tagtoxfm(js, data, work_dir, chrome_path):
    """i. lmFitTps against tagtoxfm -tps on three .tag files, and the .xfm reading and writing.

    Which comparison is used: number by number. Both sides solve the same (n + 4)² system from the same
    numbers (the app fits the pairs it reads back from its own .tag file, the 15 digits tagtoxfm reads), and
    when this check was written (2026-11-13, MINC 1.9.18.2) a double-precision solve agreed with tagtoxfm's
    Points and Displacements to about 1e-13 relative, far inside the 1e-6 limit. The plan's fallback, f at
    1,000 random points within 1e-6 mm, is only used when the numbers differ by more than 1e-6 relative (the
    printed line then says so and why); f at the same 1,000 points is checked separately for the app's fast
    evaluator."""
    print("== i. thin-plate splines: lmFitTps vs tagtoxfm -tps on the .tag file written by lmWriteTag")
    printed = lambda values: [[float("%.15g" % v) for v in row] for row in values]  # noqa: E731  (MINC's %.15g)
    sets, parse_calls = [], []
    for index in range(3):
        result = js[f"tps_set{index}"]
        target, moving, probes = data[f"tps_set{index}"]
        tag_path = os.path.join(work_dir, f"tps_pairs_{index + 1}.tag")
        with open(tag_path, "w", newline="") as f:
            f.write(result["text"])
        minc_path = os.path.join(work_dir, f"tagtoxfm_tps_set{index + 1}.xfm")
        run_tool(["tagtoxfm", "-clobber", "-tps", tag_path, minc_path], work_dir)
        app_path = os.path.join(work_dir, f"app_tps_set{index + 1}.xfm")
        if result["tps"].get("ok"):
            with open(app_path, "w", newline="") as f:
                f.write(result["xfm"])
        sets.append((index, result, probes, minc_path))
        parse_calls.append({"id": f"minc_tps{index}", "op": "parseTps", "text": open(minc_path).read()})
    parsed_minc = run_js_in_chrome(parse_calls, chrome_path)

    for index, result, probes, minc_path in sets:
        tps = result["tps"]
        n = len(result["pairs"]["target"])
        name = f"i. set {index + 1} ({n} pairs)"
        if not tps.get("ok"):
            report(False, f"{name}: lmFitTps failed: {tps}")
            continue
        target = np.array(result["pairs"]["target"])
        moving = np.array(result["pairs"]["moving"])
        app_points, app_weights = np.array(tps["points"]), np.array(tps["weights"])
        minc_points, minc_weights = read_tps_xfm(minc_path)

        # tagtoxfm's numbers vs the app's: Points, then the three blocks of Displacements (kernel weights
        # w_i, a0, the 3×3 linear part), each relative to its own largest number
        point_relative = relative_difference(app_points, minc_points)
        block_relative = [
            relative_difference(app_weights[:n], minc_weights[:n]),
            relative_difference(app_weights[n], minc_weights[n]),
            relative_difference(app_weights[n + 1 :], minc_weights[n + 1 :]),
        ]
        numbers_agree = len(minc_points) == n and point_relative <= 1e-6 and max(block_relative) <= 1e-6
        f_difference = float(np.linalg.norm(tps_apply(app_points, app_weights, probes) - tps_apply(minc_points, minc_weights, probes), axis=1).max())
        if numbers_agree:
            how = "compared number by number (the solvers agree within 1e-6 relative)"
            passed = True
        else:
            how = "compared f at 1,000 random points instead (the numbers differ by more than 1e-6 relative)"
            passed = f_difference <= 1e-6
        report(
            passed,
            f"{name}: lmFitTps = tagtoxfm -tps, {how}: Points {point_relative:.1e}, Displacements w {block_relative[0]:.1e}, a0 {block_relative[1]:.1e}, "
            f"linear part {block_relative[2]:.1e} relative (limit 1e-6); f at 1,000 random points {f_difference:.1e} mm",
        )

        # f passes through every landmark: lmTpsApply, the fast evaluator, and the weights evaluated in Python
        through_apply = float(np.linalg.norm(np.array(result["atLandmarksApply"]) - moving, axis=1).max())
        through_evaluator = float(np.linalg.norm(np.array(result["atLandmarksEvaluator"]) - moving, axis=1).max())
        through_python = float(np.linalg.norm(tps_apply(app_points, app_weights, target) - moving, axis=1).max())
        report(
            max(through_apply, through_evaluator, through_python) <= 1e-9,
            f"{name}: f(target landmark) = moving landmark within {through_apply:.1e} mm (lmTpsApply), {through_evaluator:.1e} mm (lmTpsMakeEvaluator), {through_python:.1e} mm (weights in Python); limit 1e-9",
        )
        evaluator_difference = float(np.linalg.norm(np.array(result["atProbesEvaluator"]) - tps_apply(minc_points, minc_weights, probes), axis=1).max())
        report(evaluator_difference <= 1e-6, f"{name}: lmTpsMakeEvaluator at 1,000 random points = tagtoxfm's spline (evaluated in Python) within {evaluator_difference:.1e} mm (limit 1e-6)")

        # the app's own .xfm read back: the numbers as written (15 digits), and written again identically
        parsed = result["parsed"]
        round_trip = parsed.get("ok") is True and parsed["n"] == n and parsed["points"] == printed(tps["points"]) and parsed["weights"] == printed(tps["weights"])
        report(
            round_trip and result["rewritten"] == result["xfm"],
            f"{name}: lmParseTpsXfm(lmWriteTpsXfm(spline)) gives its numbers at 15 digits {round_trip}, written again identical {result['rewritten'] == result['xfm']}",
        )
        # tagtoxfm's .xfm read by the app: the same numbers as Python reads from it
        from_minc = parsed_minc[f"minc_tps{index}"]
        same_numbers = from_minc.get("ok") is True and from_minc["n"] == n and np.array_equal(np.array(from_minc["points"]), minc_points) and np.array_equal(np.array(from_minc["weights"]), minc_weights)
        report(same_numbers, f"{name}: lmParseTpsXfm reads tagtoxfm's file with the numbers Python reads from it: {same_numbers}" + ("" if from_minc.get("ok") else f" ({from_minc.get('reason')})"))

        # leave-one-out: the spline without pair i, at target landmark i, against moving landmark i (NumPy)
        loo_js, loo_direct = result["loo"], result["looDirect"]
        if n - 1 < 5:
            report(loo_js == [None] * n and loo_direct == loo_js, f"{name}: leave-one-out with the minimum count is null for every pair (4 pairs make no spline): {loo_js}")
            continue
        loo_python = []
        for i in range(n):
            keep = [k for k in range(n) if k != i]
            weights_without = tps_solve(target[keep], moving[keep])
            loo_python.append(float(np.linalg.norm(tps_apply(target[keep], weights_without, target[i : i + 1])[0] - moving[i])))
        if any(v is None for v in loo_js):
            report(False, f"{name}: leave-one-out gave {loo_js}")
            continue
        difference = float(np.abs(np.array(loo_js) - np.array(loo_python)).max())
        report(
            difference <= 1e-6 and loo_direct == loo_js,
            f"{name}: leave-one-out = NumPy recomputation within {difference:.1e} mm (limit 1e-6; distances {min(loo_js):.2f} to {max(loo_js):.2f} moving mm); lmLeaveOneOut(…, \"tps\") = lmTpsLeaveOneOut {loo_direct == loo_js}",
        )


def check_tps_mincresample(js, data, work_dir):
    print("== i. mincresample with the app's spline .xfm moves the moving blobs onto the target landmarks")
    blob_moving, blob_target = data["tps_blobs"]
    result = js["tps_blobs"]
    if not result["tps"].get("ok"):
        report(False, f"i. mincresample tps: lmFitTps failed {result['tps']}")
        return
    # the grids and blobs of check g (its files are rewritten here, with the same content)
    sigma_mm = 2.5
    moving_steps, moving_shape = [1.2, 1.5, 1.8], (60, 48, 40)
    rotation = Rotation.from_euler("xyz", [8, 0, 12], degrees=True).as_matrix()
    moving_cosines = [rotation[:, 0].tolist(), rotation[:, 1].tolist(), rotation[:, 2].tolist()]
    moving_starts = [-(n - 1) * s / 2 for n, s in zip(moving_shape, moving_steps)]
    target_steps, target_shape = [1.5, 1.5, 1.5], (64, 64, 64)
    target_starts = [-(n - 1) * s / 2 for n, s in zip(target_shape, target_steps)]
    target_cosines = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    moving_affine = minc_grid_affine(moving_steps, moving_starts, moving_cosines)
    moving_path = os.path.join(work_dir, "tps_blobs_moving.mnc")
    target_path = os.path.join(work_dir, "tps_blobs_target.mnc")
    write_minc_volume(moving_path, blob_volume(moving_affine, moving_shape, blob_moving, sigma_mm), moving_steps, moving_starts, moving_cosines, work_dir)
    write_minc_volume(target_path, np.zeros(target_shape), target_steps, target_starts, target_cosines, work_dir)

    xfm_path = os.path.join(work_dir, "app_tps.xfm")
    with open(xfm_path, "w", newline="") as f:
        f.write(result["xfm"])
    resampled_path = os.path.join(work_dir, "tps_blobs_moving_on_target.mnc")
    run_tool(["mincresample", "-clobber", "-quiet", "-trilinear", "-transformation", xfm_path, "-like", target_path, moving_path, resampled_path], work_dir)
    resampled = nib.load(resampled_path)
    centroids, expected = blob_centroids_in_voxels(resampled, blob_target, 5)
    miss = float(np.abs(centroids - expected).max())
    motion_voxels = float(np.linalg.norm(blob_target - blob_moving, axis=1).max() / target_steps[0])
    # how far a straight (affine) fit would leave the blobs: the part of the motion only the spline gives
    design = np.c_[blob_target, np.ones(len(blob_target))]
    affine_fit = design @ np.linalg.lstsq(design, blob_moving, rcond=None)[0]
    nonlinear_voxels = float(np.linalg.norm(affine_fit - blob_moving, axis=1).max() / target_steps[0])
    report(
        miss < 0.5,
        f"i. mincresample -transformation app_tps.xfm: blob centroids within {miss:.3f} voxel of the target landmarks (limit 0.5; landmarks move up to {motion_voxels:.1f} voxels, "
        f"of which up to {nonlinear_voxels:.1f} voxels an affine fit cannot give)",
    )

    # A sharper test of the direction: the same picture made in Python without mincresample, the blob formula
    # evaluated at f(x) for every target voxel centre x (f = the spline through the pairs, NumPy weights), has
    # its centroids where mincresample's are (only trilinear interpolation differs)
    voxel_indices = np.stack(np.meshgrid(*[np.arange(n) for n in resampled.shape], indexing="ij"), axis=-1).reshape(-1, 3)
    voxel_world = voxel_indices @ resampled.affine[:3, :3].T + resampled.affine[:3, 3]
    moving_world = tps_apply(blob_target, tps_solve(blob_target, blob_moving), voxel_world)
    exact_picture = np.zeros(len(moving_world))
    for centre in blob_moving:
        exact_picture += 1000 * np.exp(-((moving_world - centre) ** 2).sum(axis=-1) / (2 * sigma_mm**2))
    exact_image = types.SimpleNamespace(dataobj=exact_picture.reshape(resampled.shape), affine=resampled.affine)
    exact_centroids, _ = blob_centroids_in_voxels(exact_image, blob_target, 5)
    exact_difference = float(np.abs(centroids - exact_centroids).max())
    report(
        exact_difference < 0.1,
        f"i. mincresample's spline resample = the blobs evaluated at f(x) in Python: centroids within {exact_difference:.3f} voxel (limit 0.1; the exact picture's own centroids are "
        f"{float(np.abs(exact_centroids - expected).max()):.3f} voxel from the landmarks, the bend of the spline)",
    )


def check_tps_refusals(js, data):
    print("== i. impossible splines and .xfm files that are not 3-D splines with Invert_Flag = True")
    for case_id, target, moving, words in data["tps_refusals"]:
        result = js[case_id]
        report(result.get("ok") is False and words in str(result.get("reason")), f"i. {case_id} ({len(target)} pairs): {result.get('reason') if not result.get('ok') else 'unexpectedly fitted'}")
    for case_id, text, words in data["parse_cases"]:
        result = js[case_id]
        if words is None:
            report(result.get("ok") is True and result.get("n") == 5, f"i. {case_id}: a hand-made 5-point spline is read: ok {result.get('ok')}, n {result.get('n')}")
        else:
            report(result.get("ok") is False and words in str(result.get("reason")), f"i. {case_id} refused: {result.get('reason') if not result.get('ok') else 'NOT refused'}")


def check_stage_d_timing(js):
    print("== time of the stage D fits in Chrome")
    result = js["time_stage_d"]
    lsq10_ms, tps_ms = result.get("lsq10", float("nan")), result.get("tps", float("nan"))
    # limits: an lsq10 fit runs once per change of the landmarks (its leave-one-out once per landmark), and
    # one 256×256 slice through a spline of 50 landmarks should not take longer than a few frames
    report(
        lsq10_ms < 100 and tps_ms < 100 and result.get("finite") is True,
        f"time stage D: lsq10 fit of 50 landmarks {lsq10_ms:.2f} ms (limit 100); thin-plate spline fit of 50 landmarks + 256×256 evaluations {tps_ms:.2f} ms (limit 100); median of 7 runs",
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Check js/22_lm_math.js (landmark fits, .tag files) against SciPy and minc-toolkit.")
    parser.add_argument("--seed", type=int, default=2026, help="seed of the random landmarks and transforms (default 2026)")
    parser.add_argument("--work-dir", default=DEFAULT_WORK_DIR, help="scratch folder for tag, xfm and MINC files; replaced on every run (default testout/lm)")
    parser.add_argument("--chrome", default=DEFAULT_CHROME, help="Chrome that runs the JavaScript (default: DP_CHROME from env.sh, else the Windows Chrome seen from WSL)")
    parser.add_argument("--minc-bin", default=DEFAULT_MINC_BIN, help="folder of the MINC tools (tagtoxfm, transform_tags, rawtominc, mincresample)")
    parser.add_argument(
        "--chrome-profile",
        default=DEFAULT_CHROME_PROFILE,
        help=f"name of this run's Chrome profile folder in DP_TMP (letters, digits, _ and -; default {DEFAULT_CHROME_PROFILE}, as run_all_offline.sh uses it). "
        "Only Chromes of this profile are ever stopped; another name also gets its own page folder <name>_page, so give each run at the same time its own name",
    )
    args = parser.parse_args()
    try:
        configure_chrome_profile(args.chrome_profile)
    except ValueError as error:
        parser.error(str(error))

    os.environ["PATH"] = args.minc_bin + os.pathsep + os.environ["PATH"]
    for tool in ["tagtoxfm", "transform_tags", "rawtominc", "mincresample"]:
        if not shutil.which(tool):
            sys.exit(f"{tool} not found in {args.minc_bin}; give the MINC bin folder with --minc-bin")
    if not os.path.exists(args.chrome):
        sys.exit(f"Chrome not found at {args.chrome}; give it with --chrome")
    os.makedirs(args.work_dir, exist_ok=True)

    rng = np.random.default_rng(args.seed)
    calls, data = make_cases(rng)
    # stage D cases from a generator of their own ([seed, 10]), so that make_cases draws what it drew before
    stage_d_calls, stage_d_data = make_stage_d_cases(np.random.default_rng([args.seed, 10]))
    call_ids = [call["id"] for call in calls + stage_d_calls]
    assert len(call_ids) == len(set(call_ids)), "two calls share an id"
    assert not set(data) & set(stage_d_data), "stage D data would replace older data"
    calls += stage_d_calls
    data.update(stage_d_data)
    js = run_js_in_chrome(calls, args.chrome)
    failed_calls = [k for k, v in js.items() if isinstance(v, dict) and "thrown" in v and k not in ("not_tag", "cut_short", "bad_line", "one_volume_pairs")]
    if failed_calls:
        for k in failed_calls:
            print(f"JavaScript error in call {k}: {js[k]['thrown']}")

    check_constants(js)
    check_exact_recovery(js, data)
    check_noisy_against_scipy(js, data)
    check_leave_one_out(js, data)
    check_degenerate(js, data)
    tag_path = check_tagtoxfm(js, data, args.work_dir)
    check_tag_files(js, data, tag_path, args.work_dir, args.chrome)
    check_mincresample(js, data, args.work_dir)
    check_timing(js)
    # stage D
    check_lsq10_fits(js, data)
    check_lsq10_tagtoxfm(js, data, args.work_dir, args.chrome)
    check_lsq10_refusals(js, data, args.work_dir)
    check_tps_against_tagtoxfm(js, data, args.work_dir, args.chrome)
    check_tps_mincresample(js, data, args.work_dir)
    check_tps_refusals(js, data)
    check_stage_d_timing(js)

    failed = CHECK_LINES.count(False)
    print(f"cli_lm: {len(CHECK_LINES)} checks, {failed} failed")
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
