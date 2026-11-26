#!/usr/bin/env python3
"""v5.0d (stage D) test data for the launcher's page side (WP3) and the thin-plate splines (WP5).

Usage (from src/, with the Python that has numpy and nibabel; DP_PYTHON of env.sh):
    "$DP_PYTHON" mkdata50d.py                      # writes into testdata/ (refuses to replace files)
    "$DP_PYTHON" mkdata50d.py --dry-run            # lists what it would write, writes nothing
    "$DP_PYTHON" mkdata50d.py --overwrite          # replaces files that exist
    "$DP_PYTHON" mkdata50d.py --out DIR --minc-bin /path/to/minc/bin

Outputs (synthetic only: smooth blobs defined in world millimetres, no real scan):
  launcher/a b#c&d+e%f.txt   one line of text. Suite v50d part 4 (#v50d=launcher) asks the launcher for this
                             path: a space, #, &, + and % must reach it whole (encodeURIComponent).
  tps_target.nii.gz          target: 1.5 mm, RAS, 72 x 80 x 64 voxels centred on world (0, 0, 0), float32
  tps_moving.nii.gz          moving: 1.5 mm, RAS, 76 x 84 x 68 voxels centred on (1.2, -0.9, 0.6), float32.
                             It shows the object BENT by a known smooth map g (moving world -> target world):
                                 moving(q) = object(g(q)),  g(q) = q + d(q)
                                 d(q) = ( 4 cos(pi y / 40) + 1.5,
                                          3 sin(pi z / 30) cos(pi x / 50) - 1,
                                          3 cos(pi x / 36) + 0.5 )        (all in mm)
                             so the true map target world -> moving world is g^-1 (what a thin-plate spline
                             fitted from landmarks approximates; a 12-number fit cannot follow the cosines).
                             The bend was chosen (Nov 14 2026) so that the two kinds of fit are told apart
                             clearly: with the 33 landmarks below, a thin-plate spline misses the true g^-1 by
                             0.51 mm on average at the 40 check points, the best 12-number fit by 3.03 mm
                             (numpy, U(r) = r). A first bend with longer waves (5 sin(pi y/70) + 2, ...) and
                             15 landmarks gave 0.48 against 0.62 mm: too close for a check.
  tps_target.mnc, tps_moving.mnc   the same voxels as MINC (nii2mnc -float), for the mincresample check
                             (check_tps.py) and for the browser suite, which opens the .mnc files so that both
                             sides read the same world coordinates.
  tps_landmarks.json         {"target", "moving", "bend", "landmarks": [{"name", "target": [x,y,z],
                             "moving": [x,y,z]}], "checks": [{"target", "moving"}]}: 33 landmarks (the 7 blob
                             centres, and the 26 points of a 3 x 3 x 3 box grid at x = -24, 0, 24, y = -28, 0, 28,
                             z = -18, 0, 18 without its centre, which is a blob centre already) and 40 check
                             points between them, each with its target world position t and its true moving
                             world position g^-1(t) (fixed-point iteration m = t - d(m), converged to 1e-12 mm:
                             the largest stretch of d, the spectral norm of its Jacobian, is 0.32 at most (measured), so it contracts).
The object, the bend and the landmarks are fixed numbers (the check points come from numpy's generator with seed
50), so the files are the same at every run.

Requires numpy, nibabel; nii2mnc from minc-toolkit for the .mnc files (--minc-bin, default $DP_MINC_BIN; without
it the .mnc files are skipped with a message and the status is 1).
"""
import argparse
import gzip
import json
import os
import shutil
import subprocess
import sys

import numpy as np
import nibabel as nib

# the launcher's test file: its name holds a space, #, &, + and % (each needs %XX in an address)
LAUNCHER_NAME = "a b#c&d+e%f.txt"
LAUNCHER_TEXT = "DisplayPad launcher test: a b#c&d+e%f\n"

# smooth blobs: centre (mm), radii (mm), value; soft edges (logistic slope 6), no fine texture, so that two
# trilinear resamplings at nearly the same positions give nearly the same values
BLOBS = [
    ((0, 0, 0), (38, 44, 34), 300),
    ((-14, 10, 6), (10, 14, 9), 350),
    ((15, -8, -4), (8, 11, 12), 500),
    ((2, 22, -10), (6, 5, 7), -150),
    ((-6, -20, 12), (4, 6, 5), 450),
    ((0, 0, 0), (5, 5, 5), 250),
    ((20, 20, 10), (5, 5, 5), 400),
    ((-22, -10, -12), (6, 4, 5), 380),
]
BEND_TEXT = "g(q) = q + d(q), d = (4 cos(pi y/40) + 1.5, 3 sin(pi z/30) cos(pi x/50) - 1, 3 cos(pi x/36) + 0.5) mm; moving(q) = object(g(q))"


def obj(x, y, z):
    """The object's value at world points (arrays of mm): background 20 plus the soft blobs."""
    v = np.full(np.shape(x), 20.0)
    for (cx, cy, cz), (rx, ry, rz), val in BLOBS:
        d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2
        with np.errstate(over="ignore"):
            v = v + val / (1 + np.exp((d - 1) * 6))
    return v


def bend(q):
    """d(q) of the docstring for points q (array ... x 3, mm); returns the same shape."""
    x, y, z = q[..., 0], q[..., 1], q[..., 2]
    dx = 4 * np.cos(np.pi * y / 40) + 1.5
    dy = 3 * np.sin(np.pi * z / 30) * np.cos(np.pi * x / 50) - 1
    dz = 3 * np.cos(np.pi * x / 36) + 0.5
    return np.stack([dx, dy, dz], axis=-1)


def g_inverse(t):
    """g^-1(t) for target points t (array n x 3): the moving point m with m + d(m) = t."""
    m = np.array(t, dtype=float)
    for _ in range(200):
        m_next = t - bend(m)
        step = np.max(np.abs(m_next - m))
        m = m_next
        if step < 1e-13:
            break
    residual = np.max(np.abs(m + bend(m) - t))
    assert residual < 1e-9, f"fixed-point iteration did not converge ({residual} mm)"
    return m


def grid(step, shape, centre):
    """An RAS affine with voxel size `step` (mm) whose voxel centres are centred on `centre` (world mm)."""
    A = np.diag([step, step, step, 1.0])
    A[:3, 3] = np.array(centre, dtype=float) - step * (np.array(shape) - 1) / 2
    return A


def world_of_voxels(shape, A):
    """World coordinates (mm) of every voxel centre of the grid (shape, A): array shape + (3,)."""
    ii, jj, kk = np.meshgrid(*[np.arange(n) for n in shape], indexing="ij")
    vox = np.stack([ii, jj, kk, np.ones_like(ii)], axis=-1).astype(float)
    return (vox @ A.T)[..., :3]


def planned_outputs(out):
    names = [os.path.join("launcher", LAUNCHER_NAME), "tps_target.nii.gz", "tps_moving.nii.gz", "tps_target.mnc", "tps_moving.mnc", "tps_landmarks.json"]
    return [os.path.join(out, n) for n in names]


def save_nifti(path, data, A):
    img = nib.Nifti1Image(data.astype(np.float32), A)
    img.set_sform(A, 1)
    img.set_qform(A, 1)
    nib.save(img, path)
    print(f"wrote {path} {data.shape} {nib.aff2axcodes(A)}")


def to_minc(nii_gz, mnc, minc_bin):
    """nii2mnc -float of a .nii.gz (unpacked beside it first, then removed), then ident and history made neutral
    (no user, machine or folder). Returns True when written."""
    tool = os.path.join(minc_bin, "nii2mnc") if minc_bin else shutil.which("nii2mnc")
    if not tool or not os.path.exists(tool):
        print(f"SKIP {mnc}: nii2mnc not found (give --minc-bin)")
        return False
    nii = nii_gz[:-3]
    with gzip.open(nii_gz, "rb") as fi, open(nii, "wb") as fo:
        shutil.copyfileobj(fi, fo)
    try:
        subprocess.run([tool, "-quiet", "-clobber", "-float", nii, mnc], check=True)
    finally:
        os.remove(nii)
    # MARVIN 1.0 (public copy): nii2mnc writes two header attributes that name the computer that made the file:
    #   ":ident"   = "user:host:time:process:1" (who and where), and
    #   ":history" = the date and the full command line, with the absolute paths of the tool, nii and mnc.
    # The public test data must carry neither, so both are rewritten right after the conversion (the same
    # rewrite that was applied by hand to the shipped testdata/*.mnc on 2026-11-16).
    # minc_modify_header is the minc-toolkit tool that edits header attributes in place (MINC 1 and MINC 2);
    # "-sinsert :name=value" sets a global attribute to a text value. The voxel values are not touched.
    # It is looked up in the same folder as nii2mnc (same minc-toolkit), else on the PATH.
    # DEBUG CHECK: `mincheader tps_target.mnc | grep -E "ident|history"` should show an empty ident and the
    # history line "nii2mnc -float tps_target.nii tps_target.mnc" (file names only, no folders, no user).
    modify_tool = os.path.join(os.path.dirname(tool), "minc_modify_header")
    if not os.path.exists(modify_tool):
        modify_tool = shutil.which("minc_modify_header")
    if not modify_tool:
        print(f"WARNING {mnc}: minc_modify_header not found, so its header keeps the user, machine and paths")
    else:
        # The history keeps the command, with bare file names only (os.path.basename drops the folders).
        neutral_history = f"nii2mnc -float {os.path.basename(nii)} {os.path.basename(mnc)}\n"
        subprocess.run([modify_tool, "-sinsert", ":ident=", "-sinsert", f":history={neutral_history}", mnc], check=True)
    print(f"wrote {mnc}")
    return True


def main():
    parser = argparse.ArgumentParser(description="v5.0d test data: the launcher's encoding file and a bent pair for thin-plate splines (synthetic).")
    parser.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "testdata"), help="output folder (default: testdata/ beside this script)")
    parser.add_argument("--minc-bin", default=os.environ.get("DP_MINC_BIN", ""), help="folder of nii2mnc (default $DP_MINC_BIN, else the PATH)")
    parser.add_argument("--dry-run", action="store_true", help="list the files that would be written, write nothing")
    parser.add_argument("--overwrite", action="store_true", help="replace files that exist (else the script stops before writing)")
    args = parser.parse_args()
    if not os.path.isdir(args.out):
        sys.exit(f"mkdata50d.py: output folder {args.out} does not exist")
    outputs = planned_outputs(args.out)
    existing = [p for p in outputs if os.path.exists(p)]
    if args.dry_run:
        for p in outputs:
            print(f"would write {p}{' (exists: needs --overwrite)' if p in existing else ''}")
        return 0
    if existing and not args.overwrite:
        sys.exit("mkdata50d.py: these files exist (give --overwrite to replace them):\n  " + "\n  ".join(existing))

    # ---- WP3: the launcher's file with an awkward name
    os.makedirs(os.path.join(args.out, "launcher"), exist_ok=True)
    with open(os.path.join(args.out, "launcher", LAUNCHER_NAME), "w", encoding="utf-8", newline="\n") as f:
        f.write(LAUNCHER_TEXT)
    print(f"wrote {os.path.join(args.out, 'launcher', LAUNCHER_NAME)}")

    # ---- WP5: the target (the object itself) and the bent moving volume
    shape_t, A_t = (72, 80, 64), grid(1.5, (72, 80, 64), (0, 0, 0))
    shape_m, A_m = (76, 84, 68), grid(1.5, (76, 84, 68), (1.2, -0.9, 0.6))
    w_t = world_of_voxels(shape_t, A_t)
    target = obj(w_t[..., 0], w_t[..., 1], w_t[..., 2])
    w_m = world_of_voxels(shape_m, A_m)
    bent = w_m + bend(w_m)  # g(q) for every moving voxel centre q
    moving = obj(bent[..., 0], bent[..., 1], bent[..., 2])
    save_nifti(os.path.join(args.out, "tps_target.nii.gz"), target, A_t)
    save_nifti(os.path.join(args.out, "tps_moving.nii.gz"), moving, A_m)
    made_t = to_minc(os.path.join(args.out, "tps_target.nii.gz"), os.path.join(args.out, "tps_target.mnc"), args.minc_bin)
    made_m = to_minc(os.path.join(args.out, "tps_moving.nii.gz"), os.path.join(args.out, "tps_moving.mnc"), args.minc_bin)

    # ---- landmarks: the blob centres (the big blob's centre once) and a 3 x 3 x 3 grid of a box
    #      without its centre (0, 0, 0), which is the big blob's centre already: two landmarks at the
    #      same target place would make the spline's system singular
    centres = []
    for (c, _r, _v) in BLOBS:
        if list(c) not in centres:
            centres.append(list(c))
    box = [[x, y, z] for x in (-24, 0, 24) for y in (-28, 0, 28) for z in (-18, 0, 18) if (x, y, z) != (0, 0, 0)]
    targets = np.array(centres + box, dtype=float)
    assert len(targets) == 33 and len({tuple(t) for t in targets.tolist()}) == 33, "33 different landmarks expected"
    movings = g_inverse(targets)
    rng = np.random.default_rng(50)
    check_t = rng.uniform([-26, -30, -20], [26, 30, 20], size=(40, 3))
    check_m = g_inverse(check_t)
    doc = {
        "target": "tps_target.mnc",
        "moving": "tps_moving.mnc",
        "bend": BEND_TEXT,
        "landmarks": [{"name": f"B{n + 1}", "target": [round(float(v), 12) for v in targets[n]], "moving": [round(float(v), 12) for v in movings[n]]} for n in range(len(targets))],
        "checks": [{"target": [round(float(v), 12) for v in check_t[n]], "moving": [round(float(v), 12) for v in check_m[n]]} for n in range(len(check_t))],
    }
    with open(os.path.join(args.out, "tps_landmarks.json"), "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=1)
    print(f"wrote {os.path.join(args.out, 'tps_landmarks.json')}: {len(targets)} landmarks, {len(check_t)} check points")
    return 0 if (made_t and made_m) else 1


if __name__ == "__main__":
    sys.exit(main())
