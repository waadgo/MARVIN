"""Numbers for check_xfm.sh: matrices written by DisplayPad vs lta_convert, resampled images vs FreeSurfer / MINC / ANTs."""
import json
import re

import nibabel as nib
import numpy as np

O, C, D = "testout/xfm", "testout/cli", "testdata"
M = np.array(json.load(open(f"{O}/M.json")))


def nums(path):
    return [float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?", open(path).read())]


def xfm(path):
    t = open(path).read()
    v = [float(x) for x in re.findall(r"[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?", t.split("Linear_Transform =")[1].split(";")[0])]
    return np.vstack([np.array(v).reshape(3, 4), [0, 0, 0, 1]])


def itk(path):
    t = open(path).read()
    p = [float(x) for x in re.search(r"Parameters:(.*)", t).group(1).split()]
    f = [float(x) for x in re.search(r"FixedParameters:(.*)", t).group(1).split()]
    A = np.array(p[:9]).reshape(3, 3)
    c = np.array(f)
    tr = np.array(p[9:12]) + c - A @ c
    Mi = np.eye(4)
    Mi[:3, :3], Mi[:3, 3] = A, tr
    LPS = np.diag([-1, -1, 1, 1])
    return np.linalg.inv(LPS @ Mi @ LPS)  # ref->mov (LPS) to mov->ref (RAS)


def load(path):
    """Image in the closest canonical (RAS) voxel order, so MINC (z,y,x) and NIfTI (x,y,z) compare directly."""
    return nib.as_closest_canonical(nib.load(path))


def fsl(path):
    return np.array(nums(path)).reshape(4, 4)


print("== matrices (max abs difference)")
print(f"ours .xfm vs M            {np.abs(xfm(f'{O}/mov_nii_gz_to_ref_nii_gz.xfm') - M).max():.2e}")
print(f"lta_convert .xfm vs M     {np.abs(xfm(f'{C}/lta2mni.xfm') - M).max():.2e}   (lta_convert read our .lta)")
print(f"ours ITK vs M             {np.abs(itk(f'{O}/mov_nii_gz_to_ref_nii_gz.txt') - M).max():.2e}")
print(f"lta_convert ITK vs M      {np.abs(itk(f'{C}/lta2itk.txt') - M).max():.2e}")
print(f"ours FSL vs lta_convert   {np.abs(fsl(f'{O}/mov_nii_gz_to_ref_nii_gz.mat') - fsl(f'{C}/lta2fsl.mat')).max():.2e}")
print(f"FSL from .xfm (FS) vs ours {np.abs(fsl(f'{D}/fs_mov_to_ref.mat') - fsl(f'{O}/mov_nii_gz_to_ref_nii_gz.mat')).max():.2e}")

print("== resampled intensities (mov on the ref grid), inside the brain and away from the edges")
dp = load(f"{O}/mov_in_ref_dp.nii.gz")
a = dp.get_fdata()
ref = load(f"{D}/ref.nii.gz")
print(f"DisplayPad header = ref header: dims {dp.shape == ref.shape}, affine max diff {np.abs(dp.affine - ref.affine).max():.2e}")
dpm = load(f"{O}/mov_in_ref_dp.mnc")
print(f"DisplayPad .mnc vs .nii.gz: affine diff {np.abs(dpm.affine - dp.affine).max():.2e}, data max diff {np.abs(np.asarray(dpm.dataobj, dtype=float) - a).max():.3g}")
rng = float(np.percentile(a[a > 0], 99) - np.percentile(a[a > 0], 1))
for name, path in [("FreeSurfer mri_vol2vol", f"{C}/fs_mov_in_ref.nii.gz"), ("MINC mincresample", f"{C}/minc_mov_in_ref.mnc"), ("ANTs antsApplyTransforms", f"{C}/ants_mov_in_ref.nii.gz")]:
    try:
        im = load(path)
        b = np.asarray(im.dataobj, dtype=float)
        if b.shape != a.shape:
            print(f"{name}: shape {b.shape} != {a.shape}")
            continue
        aff = np.abs(im.affine - dp.affine).max()
        m = (a > 50) & (b > 50)
        from scipy import ndimage

        m = ndimage.binary_erosion(m, iterations=2)
        d = np.abs(a - b)[m]
        print(f"{name:26s} affine diff {aff:.1e} | voxels {m.sum():7d} | median |diff| {np.median(d):8.4f} | 99th pct {np.percentile(d, 99):8.4f} | max {d.max():8.3f} | intensity range {rng:.0f} | corr {np.corrcoef(a[m], b[m])[0, 1]:.6f}")
    except Exception as e:
        print(f"{name}: {e}")

print("== resampled labels (nearest neighbour)")
la = np.asarray(load(f"{O}/mov_labels_in_ref_dp.nii.gz").dataobj).astype(int)
lam = np.asarray(load(f"{O}/mov_labels_in_ref_dp.mnc").dataobj).round().astype(int)
print(f"DisplayPad .mnc vs .nii.gz labels identical: {np.array_equal(la, lam)}")
for name, path in [("FreeSurfer", f"{C}/fs_labels_in_ref.nii.gz"), ("MINC", f"{C}/minc_labels_in_ref.mnc"), ("ANTs", f"{C}/ants_labels_in_ref.nii.gz")]:
    try:
        lb = np.asarray(load(path).dataobj, dtype=float).round().astype(int)
        m = (la > 0) | (lb > 0)
        agree = (la[m] == lb[m]).mean()
        ids = sorted(set(np.unique(la)) | set(np.unique(lb)))
        print(f"{name:10s} labelled voxels agree {agree * 100:.3f} % ({(la[m] != lb[m]).sum()} of {m.sum()} differ) ids {ids}")
    except Exception as e:
        print(f"{name}: {e}")
