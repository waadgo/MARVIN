#!/usr/bin/env python3
"""Command-line check of the page's thin-plate spline resampling (v5.0d, stage D, WP5) against mincresample.

The browser suite #v50d=tps (tests_v50d.js part 8, run_all_offline.sh line v50d_tps) opens mkdata50d.py's bent
pair, fits a thin-plate spline through its 33 landmarks, applies it as a warp, and uploads three files to
testout/tps/:
  app_tps.xfm             the page's "Save .xfm" of the spline (lmWriteTpsXfm, js/22_lm_math.js):
                          Transform_Type = Thin_Plate_Spline_Transform, Invert_Flag = True, no grid file
  app_resampled.nii.gz    the page's "Resample & save" of the warped moving volume onto the target's grid
                          (resampleSpec, js/13_volwrite.js: for every target voxel, the moving volume read at
                          f(target point), trilinear, 0 outside)
  app_affine.xfm          the best 12-number fit of the same landmarks (moving world -> target world)
This script resamples the same moving volume with MINC itself and compares:
  mincresample -trilinear -transformation app_tps.xfm -like tps_target.mnc tps_moving.mnc minc_tps.mnc
  mincresample -trilinear -transformation app_affine.xfm -like tps_target.mnc tps_moving.mnc minc_affine.mnc

Checks (one PASS / FAIL line each):
  1. app_tps.xfm is a 3-D thin-plate spline with Invert_Flag = True and refers to no grid file
     (no Displacement_Volume line), and mincresample accepts it (exit code 0);
  2. the page's output lies on the target grid: after nibabel's as_closest_canonical both images have the
     same shape and voxel -> world matrix as the target (1e-4 mm);
  3. both resamplings agree on which voxels lie outside the moving volume (0 in both outputs) for all but
     1 % of the voxels;
  4. inside both: Pearson correlation of the page's and MINC's voxels above 0.999 (plan WP5 step 5);
  5. inside both: mean absolute difference below 1 % of the intensity range of MINC's output (plan WP5 step 5);
     the line also gives the largest difference and its place (world mm);
  6. the spline brings the moving volume closer to the target than the 12-number fit does (mean absolute
     difference to the target, both resampled by mincresample): the known bend of mkdata50d.py is recovered.

Inputs:  testout/tps/app_tps.xfm, testout/tps/app_resampled.nii.gz, testout/tps/app_affine.xfm (--work-dir)
         and testdata/tps_target.mnc, testdata/tps_moving.mnc (--testdata; made by mkdata50d.py).
Outputs: testout/tps/minc_tps.mnc and testout/tps/minc_affine.mnc (replaced on every run). Printed: one line
         per check, the numbers, and as the last line exactly "cli_tps: <n> checks, <f> failed". Exit code 0
         only when nothing failed.
Skips:   when the page's files or the MINC tools are missing (the browser suite has not run, or no MINC), the
         script prints SKIP lines and "cli_tps: 0 checks, 0 failed (skipped: <why>)" and exits with 0, so that
         a machine without MINC does not show a failure that is not one. --require makes a skip an error
         (exit code 1).
Conventions: world millimetres, RAS (MINC and NIfTI world coordinates are the same here: the .mnc files were
         written by nii2mnc from the .nii.gz files). The spline f maps target world -> moving world; the file
         stores it with Invert_Flag = True, so for MINC it means moving -> target like a linear .xfm, and
         mincresample -like target uses f directly (no inverse is computed on either side).
Dependencies: Python with numpy and nibabel (h5py for MINC 2 files): DP_PYTHON of env.sh; minc-toolkit
         (mincresample) in --minc-bin (default $DP_MINC_BIN, else the PATH).
Example:
  cd src && . ./env.sh && "$DP_PYTHON" check_tps.py
  "$DP_PYTHON" check_tps.py --work-dir testout/tps --minc-bin /opt/minc/bin --require
"""
import argparse
import os
import re
import shutil
import subprocess
import sys

import nibabel as nib
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_WORK_DIR = os.path.join(SCRIPT_DIR, "testout", "tps")
DEFAULT_TESTDATA = os.path.join(SCRIPT_DIR, "testdata")

# the limits set for this check
MIN_CORRELATION = 0.999
MAX_MEAN_DIFF_FRACTION = 0.01
# voxels that one side calls outside and the other inside: a voxel whose point f(x) lies within half a
# voxel of the moving volume's edge can fall on either side (the page tests -0.5 .. n - 0.5 like its views)
MAX_OUTSIDE_MISMATCH_FRACTION = 0.01

RESULTS = []


def report(ok, text):
    """Prints one PASS / FAIL line and remembers the result for the summary line."""
    RESULTS.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'} {text}")


def find_tool(name, minc_bin):
    """The full path of a MINC tool: in minc_bin when given, else on the PATH; None when not found."""
    if minc_bin:
        path = os.path.join(minc_bin, name)
        return path if os.path.exists(path) else None
    return shutil.which(name)


def canonical(path):
    """The image at path as (data float64 array, 4 x 4 voxel -> world matrix), turned to the closest RAS
    voxel order (nibabel.as_closest_canonical: only flips and axis swaps, no resampling), so that two files
    of the same grid written in different voxel orders (MINC: z, y, x; NIfTI: x, y, z) can be compared
    voxel by voxel."""
    img = nib.as_closest_canonical(nib.load(path))
    return np.asarray(img.get_fdata(dtype=np.float64)), img.affine


def run_mincresample(tool, xfm, like, moving, out):
    """mincresample -trilinear -transformation xfm -like like moving out; returns (exit code, error text)."""
    cmd = [tool, "-quiet", "-clobber", "-trilinear", "-transformation", xfm, "-like", like, moving, out]
    done = subprocess.run(cmd, capture_output=True, text=True)
    return done.returncode, (done.stderr or done.stdout).strip()


def summary_and_exit(skip_reason=None, require=False):
    """Prints the last line ("cli_tps: <n> checks, <f> failed") and exits (0 only when nothing failed)."""
    failed = RESULTS.count(False)
    if skip_reason is not None:
        print(f"cli_tps: {len(RESULTS)} checks, {failed} failed (skipped: {skip_reason})")
        sys.exit(1 if require or failed else 0)
    print(f"cli_tps: {len(RESULTS)} checks, {failed} failed")
    sys.exit(0 if failed == 0 else 1)


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare the page's thin-plate spline resampling (testout/tps/, from the browser suite #v50d=tps) with mincresample.")
    parser.add_argument("--work-dir", default=DEFAULT_WORK_DIR, help="folder with the page's files; MINC's outputs are written here too (default testout/tps beside this script)")
    parser.add_argument("--testdata", default=DEFAULT_TESTDATA, help="folder with tps_target.mnc and tps_moving.mnc (default testdata/ beside this script; mkdata50d.py makes them)")
    parser.add_argument("--minc-bin", default=os.environ.get("DP_MINC_BIN", ""), help="folder of mincresample (default $DP_MINC_BIN, else the PATH)")
    parser.add_argument("--require", action="store_true", help="treat missing files or tools as a failure (exit code 1) instead of a skip")
    args = parser.parse_args()

    # ---- inputs: the page's three files, the two MINC volumes, mincresample
    app_xfm = os.path.join(args.work_dir, "app_tps.xfm")
    app_out = os.path.join(args.work_dir, "app_resampled.nii.gz")
    app_affine = os.path.join(args.work_dir, "app_affine.xfm")
    target_mnc = os.path.join(args.testdata, "tps_target.mnc")
    moving_mnc = os.path.join(args.testdata, "tps_moving.mnc")
    missing = [p for p in (app_xfm, app_out, app_affine, target_mnc, moving_mnc) if not os.path.exists(p)]
    if missing:
        for p in missing:
            print(f"SKIP missing {p}")
        print("SKIP (run the browser suite first: FRESH=x OFFLINE=1 ./runtest.sh v50d=tps 300; the .mnc files come from mkdata50d.py)")
        summary_and_exit(f"{len(missing)} input file(s) missing", args.require)
    tool = find_tool("mincresample", args.minc_bin)
    if not tool:
        print(f"SKIP mincresample not found ({'in ' + args.minc_bin if args.minc_bin else 'on the PATH'}; give --minc-bin)")
        summary_and_exit("mincresample not found", args.require)

    # ---- 1. the .xfm file: a 3-D spline, Invert_Flag = True, no grid; mincresample takes it
    with open(app_xfm, encoding="utf-8") as f:
        xfm_text = f.read()
    # the lines that are not comments (a comment line of an MNI transform file starts with %)
    body = "\n".join(line for line in xfm_text.splitlines() if not line.startswith("%"))
    is_spline = "Transform_Type = Thin_Plate_Spline_Transform;" in body
    inverted = re.search(r"Invert_Flag\s*=\s*True\s*;", body) is not None
    three_d = re.search(r"Number_Dimensions\s*=\s*3\s*;", body) is not None
    no_grid = "Displacement_Volume" not in body
    minc_tps = os.path.join(args.work_dir, "minc_tps.mnc")
    minc_affine = os.path.join(args.work_dir, "minc_affine.mnc")
    code_tps, err_tps = run_mincresample(tool, app_xfm, target_mnc, moving_mnc, minc_tps)
    code_aff, err_aff = run_mincresample(tool, app_affine, target_mnc, moving_mnc, minc_affine)
    report(
        is_spline and inverted and three_d and no_grid and code_tps == 0 and code_aff == 0,
        f"app_tps.xfm is a 3-D Thin_Plate_Spline_Transform (Invert_Flag = True: {inverted}), names no grid file ({no_grid}); mincresample exit codes {code_tps} (spline), {code_aff} (12-number fit){(': ' + (err_tps or err_aff)[:200]) if code_tps or code_aff else ''}",
    )
    if code_tps != 0 or code_aff != 0:
        summary_and_exit()

    # ---- 2. the grids: the page's output, MINC's output and the target, in RAS voxel order
    target, A_target = canonical(target_mnc)
    page, A_page = canonical(app_out)
    minc, A_minc = canonical(minc_tps)
    minc_aff, _ = canonical(minc_affine)
    same_shape = page.shape == target.shape == minc.shape == minc_aff.shape
    affine_gap = max(np.abs(A_page - A_target).max(), np.abs(A_minc - A_target).max())
    report(same_shape and affine_gap < 1e-4, f"the page's output is on the target grid: shapes page {page.shape}, MINC {minc.shape}, target {target.shape}; largest voxel -> world difference {affine_gap:.2e} mm (limit 1e-4)")
    if not same_shape:
        summary_and_exit()

    # ---- 3. outside the moving volume: 0 in both outputs (the page writes 0 for NaN, MINC fills with 0)
    page_inside = page != 0
    minc_inside = minc != 0
    mismatch = int(np.count_nonzero(page_inside != minc_inside))
    both = page_inside & minc_inside
    report(
        mismatch <= MAX_OUTSIDE_MISMATCH_FRACTION * page.size,
        f"both resamplings agree on the voxels outside the moving volume: {mismatch} of {page.size} voxels differ (limit {MAX_OUTSIDE_MISMATCH_FRACTION:.0%}); inside both: {int(both.sum())}",
    )

    # ---- 4. and 5. the voxels inside both: correlation and mean absolute difference
    a = page[both]
    b = minc[both]
    correlation = float(np.corrcoef(a, b)[0, 1])
    diff = np.abs(a - b)
    value_range = float(b.max() - b.min())
    mean_diff = float(diff.mean())
    # where the largest difference is, in world mm (to look at it in the page or in register)
    where_index = np.argwhere(both)[int(np.argmax(diff))]
    where_world = A_target @ np.append(where_index, 1.0)
    report(correlation > MIN_CORRELATION, f"the page's warped volume and mincresample's: correlation {correlation:.6f} over {a.size} voxels (limit {MIN_CORRELATION})")
    report(
        mean_diff < MAX_MEAN_DIFF_FRACTION * value_range,
        f"mean absolute difference {mean_diff:.2e} = {100 * mean_diff / value_range:.2e} % of MINC's range {value_range:.1f} (limit {100 * MAX_MEAN_DIFF_FRACTION:.0f} %); largest {float(diff.max()):.2e} at world ({where_world[0]:.1f}, {where_world[1]:.1f}, {where_world[2]:.1f}) mm",
    )

    # ---- 6. the spline against the 12-number fit, both by mincresample, measured against the target
    inside_both_fits = minc_inside & (minc_aff != 0)
    gap_spline = float(np.abs(minc[inside_both_fits] - target[inside_both_fits]).mean())
    gap_affine = float(np.abs(minc_aff[inside_both_fits] - target[inside_both_fits]).mean())
    gap_page = float(np.abs(page[inside_both_fits & page_inside] - target[inside_both_fits & page_inside]).mean())
    report(
        gap_spline < 0.5 * gap_affine,
        f"the known bend is recovered: mean |resampled moving - target| {gap_spline:.3f} with the spline (the page's own output: {gap_page:.3f}) against {gap_affine:.3f} with the 12-number fit (limit 0.5 x) over {int(inside_both_fits.sum())} voxels",
    )
    print(f"NUMBERS cli_tps: correlation {correlation:.8f}; mean abs diff {mean_diff:.2e} ({100 * mean_diff / value_range:.2e} % of range {value_range:.1f}); max abs diff {float(diff.max()):.2e}; outside mismatch {mismatch} voxels; vs target: spline {gap_spline:.3f}, page {gap_page:.3f}, 12-number fit {gap_affine:.3f}")
    summary_and_exit()


if __name__ == "__main__":
    main()
