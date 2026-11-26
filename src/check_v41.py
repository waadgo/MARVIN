"""Checks of the files written by the v4.1 browser tests (run with fspython from build_v41/).

orient  the values the page shows at 300+ voxels = the file's voxel at the same world point
moved   Save moved volume: header / own grid / reference grid outputs against nibabel + scipy
        sampling of the source, against FreeSurfer mri_vol2vol with the .lta written beside
        them, and the non-RAS files (LIA reference, LAS scan) against the RAS ones
seg     a segmentation on an LIA reference is written in the LIA voxel order with its header
"""
import glob
import json
import os
import re
import shutil
import subprocess

import nibabel as nib
import numpy as np
from scipy import ndimage

D, O = "testdata", "testout/v41"
# FreeSurfer and minc-toolkit folders: set by env.sh; otherwise FREESURFER_HOME (or FreeSurfer's usual
# /usr/local/freesurfer) and the folder of mincinfo on the PATH (or /usr/local/bin).
FS = os.environ.get("DP_FREESURFER_HOME") or os.environ.get("FREESURFER_HOME") or "/usr/local/freesurfer"
MINC = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")
ENV = {**os.environ, "FREESURFER_HOME": FS, "FS_LICENSE": os.environ.get("FS_LICENSE", f"{FS}/license.txt")}
ok_all = True


def check(cond, what):
    global ok_all
    ok_all &= bool(cond)
    print(f"{'PASS' if cond else 'FAIL'} {what}")


def arr(img):
    return np.asanyarray(img.dataobj).astype(np.float64)


def sample(data, aff_from, aff_to, shape, order=1):
    """Value of data (voxel→world aff_from) at the voxel centres of a grid (aff_to, shape),
    and a mask of the points inside the sampled volume (coordinates within 0..n-1)."""
    ii = np.indices(shape).reshape(3, -1)
    q = (np.linalg.inv(aff_from) @ aff_to @ np.vstack([ii, np.ones(ii.shape[1])]))[:3]
    inside = np.all([(q[a] >= 0) & (q[a] <= data.shape[a] - 1) for a in range(3)], axis=0)
    v = ndimage.map_coordinates(data, q, order=order, mode="nearest")
    return v.reshape(shape), inside.reshape(shape)


def xfm_matrix(path):
    t = open(path).read()
    v = [float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?", t.split("Linear_Transform =")[1].split(";")[0])]
    return np.vstack([np.array(v).reshape(3, 4), [0, 0, 0, 1]])


def canon(img):
    return nib.as_closest_canonical(img)


# ---------------- orient ----------------
print("== orientation: values shown by the page vs the file (nibabel), by world position")
for jf in sorted(glob.glob(f"{O}/orient/*.json")):
    r = json.load(open(jf))
    img = nib.load(f"{D}/{r['name']}")
    data, A = arr(img), img.affine
    Ai = np.linalg.inv(A)
    worst_pos = worst_val = 0.0
    for p in r["probes"]:
        n = (Ai @ np.r_[p["w"], 1])[:3]
        worst_pos = max(worst_pos, np.abs(n - n.round()).max())
        idx = tuple(int(x) for x in n.round())
        worst_val = max(worst_val, abs(data[idx] - p["v"]))
    shape_note = f"file {tuple(r['nativeDims'])} vs nibabel {img.shape}"
    check(worst_pos < 1e-3 and worst_val < 0.02 and len(r["probes"]) > 200,
          f"{r['name']} ({r['code']}): {len(r['probes'])} shown voxels = file voxels at the same world point (position off by {worst_pos:.1e} voxel, value by {worst_val:.1e}); {shape_note}")

# ---------------- moved ----------------
print("== save moved volume")
sets = [("ras", "mov", "ref", "mov_labels"), ("lia", "mov_LAS", "ref_LIA", "mov_labels_LAS")]
outs = {}
for s, mv, rf, lb in sets:
    P = f"{O}/moved/{s}"
    src, ref, lab = nib.load(f"{D}/{mv}.nii.gz"), nib.load(f"{D}/{rf}.nii.gz"), nib.load(f"{D}/{lb}.nii.gz")
    sd, ld = arr(src), arr(lab)
    hdr_name = f"{mv}_moved_header"
    rec = json.load(open(f"{P}/{hdr_name}.json"))
    M = np.array(rec["transform_moving_to_reference_world"])
    print(f"-- {s}: {mv} moved relative to {rf}")
    # header only
    h = nib.load(f"{P}/{hdr_name}.nii.gz")
    hd = arr(h)
    check(h.shape == src.shape and np.array_equal(hd, sd), f"{hdr_name}: voxels identical to {mv}.nii.gz ({h.shape}, {nib.aff2axcodes(h.affine)} order kept)")
    check(np.abs(h.affine - M @ src.affine).max() < 1e-4, f"{hdr_name}: voxel→world = M · A({mv}) (diff {np.abs(h.affine - M @ src.affine).max():.1e})")
    check(rec["source"]["original_file_changed"] is False and rec["source"]["file"] == f"{mv}.nii.gz", f"{hdr_name}.json: source {rec['source']['file']}, original_file_changed false")
    xm = xfm_matrix(f"{P}/{hdr_name}.xfm")
    check(np.abs(xm - M).max() < 1e-6 and all(os.path.exists(f"{P}/{hdr_name}{e}") for e in [".lta", "_itk.txt", ".mat"]), f"{hdr_name}: .xfm holds M (diff {np.abs(xm - M).max():.1e}); .lta, _itk.txt, .mat beside it")
    # own grid
    o = nib.load(f"{P}/{mv}_moved.nii.gz")
    od = arr(o)
    want, inside = sample(hd, h.affine, src.affine, src.shape)
    integer = np.issubdtype(o.get_data_dtype(), np.integer)
    tol = 0.5 + 1e-3 if integer else 0.02
    dmax = np.abs(od - want)[inside].max()
    check(o.shape == src.shape and np.abs(o.affine - src.affine).max() < 1e-4 and dmax <= tol,
          f"{mv}_moved: own grid and header ({o.shape}, {nib.aff2axcodes(o.affine)}), values = source sampled at inv(M·A)·A·p (max diff {dmax:.3g}, {o.get_data_dtype()}, {inside.sum()} voxels)")
    # reference grid
    a = nib.load(f"{P}/{mv}_aligned_to_{rf}.nii.gz")
    ad = arr(a)
    want, inside = sample(hd, h.affine, ref.affine, ref.shape)
    tol = 0.5 + 1e-3 if np.issubdtype(a.get_data_dtype(), np.integer) else 0.02
    dmax = np.abs(ad - want)[inside].max()
    check(a.shape == ref.shape and np.abs(a.affine - ref.affine).max() < 1e-4 and dmax <= tol,
          f"{mv}_aligned_to_{rf}: grid and header of {rf} ({a.shape}, {nib.aff2axcodes(a.affine)}), values = source sampled on it (max diff {dmax:.3g}, {a.get_data_dtype()})")
    # FreeSurfer with the .lta written beside it
    fs_out = f"{P}/fs_{mv}_in_{rf}.nii.gz"
    r = subprocess.run([f"{FS}/bin/mri_vol2vol", "--mov", f"{D}/{mv}.nii.gz", "--targ", f"{D}/{rf}.nii.gz", "--lta", f"{P}/{mv}_aligned_to_{rf}.lta", "--o", fs_out, "--precision", "float"], capture_output=True, text=True, env=ENV)
    if r.returncode == 0:
        b = arr(nib.load(fs_out))
        m = ndimage.binary_erosion((ad > 50) & (b > 50), iterations=2)
        d = np.abs(ad - b)[m]
        lim = 0.6 if np.issubdtype(a.get_data_dtype(), np.integer) else 0.05
        check(np.percentile(d, 99) < lim, f"mri_vol2vol with {mv}_aligned_to_{rf}.lta gives the same image ({m.sum()} voxels, median {np.median(d):.4f}, 99th pct {np.percentile(d, 99):.4f}, max {d.max():.3f})")
    else:
        check(False, f"mri_vol2vol failed: {r.stderr[-300:]}")
    # labels
    lh = nib.load(f"{P}/{lb}_moved_header.nii.gz")
    check(lh.shape == lab.shape and np.array_equal(arr(lh), ld) and np.abs(lh.affine - M @ lab.affine).max() < 1e-4, f"{lb}_moved_header: labels identical, voxel→world = M · A")
    la = nib.load(f"{P}/{lb}_aligned_to_{rf}.nii.gz")
    lad = arr(la)
    want, inside = sample(ld, lh.affine, ref.affine, ref.shape, order=0)
    agree = (lad[inside] == want[inside]).mean()
    check(la.shape == ref.shape and agree > 0.999 and set(np.unique(lad)) <= set(np.unique(ld)), f"{lb}_aligned_to_{rf}: nearest-neighbour labels on {rf}'s grid agree with nibabel at {agree * 100:.3f} % of {inside.sum()} voxels, ids {sorted(np.unique(lad).astype(int).tolist())}")
    outs[s] = {"own": o, "ref": a, "lab": la}
    if s == "ras":
        mn = f"{P}/{mv}_moved.mnc"
        r = subprocess.run([f"{MINC}/mincinfo", mn], capture_output=True, text=True)
        x = canon(nib.load(mn))
        dd = np.abs(arr(x) - arr(canon(o))).max()
        check(r.returncode == 0 and np.abs(x.affine - canon(o).affine).max() < 1e-4 and dd < 0.02, f"{mv}_moved.mnc: mincinfo reads it; same image as the .nii.gz (max diff {dd:.3g})")
# the RAS and the LIA / LAS runs hold the same objects; ref_LIA's header is stored in float32
# after reorienting (2.7e-6 mm from ref's), so on its grid values may differ by a few thousandths
for k in ["own", "ref", "lab"]:
    a, b = canon(outs["ras"][k]), canon(outs["lia"][k])
    da = np.abs(a.affine - b.affine).max()
    diff = np.abs(arr(a) - arr(b))
    frac = (diff > 1e-6).mean()
    good = diff.max() < 0.01 if k == "ref" else diff.max() == 0
    check(a.shape == b.shape and da < 1e-3 and good, f"{k}: LIA/LAS output = RAS output after reorienting (affine diff {da:.1e}, {frac * 100:.2f} % of voxels differ, max {diff.max():.3g})")

# ---------------- seg ----------------
print("== segmentation on the LIA reference")
S = f"{O}/seg"
ref = nib.load(f"{D}/ref_LIA.nii.gz")
pr = json.load(open(f"{S}/probes.json"))["probes"]
for path in [f"{S}/export_labels.nii.gz", f"{S}/export_labels.mnc", f"{S}/folder/LIA_seg/LIA_seg.nii.gz"] + sorted(glob.glob(f"{S}/folder/LIA_seg/versions/*.labels.nii.gz"))[-1:]:
    img = nib.load(path)
    data = arr(img)
    Ai = np.linalg.inv(img.affine)
    bad = 0
    for p in pr:
        idx = tuple(int(x) for x in (Ai @ np.r_[p["w"], 1])[:3].round())
        bad += data[idx] != p["v"]
    n = int((data > 0).sum())
    name = path.split("/v41/")[1]
    if path.endswith(".mnc"):
        geo = f"MINC, world grid = ref_LIA ({np.abs(canon(img).affine - canon(ref).affine).max():.1e})"
        good_grid = np.abs(canon(img).affine - canon(ref).affine).max() < 1e-4
    else:
        geo = f"{img.shape} {''.join(nib.aff2axcodes(img.affine))}, affine diff {np.abs(img.affine - ref.affine).max():.1e}"
        good_grid = img.shape == ref.shape and np.abs(img.affine - ref.affine).max() < 1e-4
    check(good_grid and bad == 0 and n == 1560, f"{name}: {geo}; {len(pr) - bad}/{len(pr)} painted voxels at their world positions, {n} labelled (1560 painted)")
v = nib.load(f"{S}/export_volume.nii.gz")
dv = np.abs(arr(v) - arr(ref)).max()
check(v.shape == ref.shape and np.abs(v.affine - ref.affine).max() < 1e-4 and dv < 1e-2, f"export_volume.nii.gz: ref_LIA's voxel order and header {v.shape} {''.join(nib.aff2axcodes(v.affine))}, values = file (max diff {dv:.2g})")
r = subprocess.run([f"{FS}/bin/mri_info", "--orientation", f"{S}/folder/LIA_seg/LIA_seg.nii.gz"], capture_output=True, text=True, env=ENV)
check(r.returncode == 0 and r.stdout.strip().endswith("LIA"), f"mri_info --orientation LIA_seg.nii.gz: {r.stdout.strip()}")
pj = json.load(open(f"{S}/folder/LIA_seg/project.json"))
check(pj["reference"]["file"] == "ref_LIA.nii.gz", f"project.json: reference {pj['reference']['file']}")
print("ALL PASS" if ok_all else "SOME FAILED")
