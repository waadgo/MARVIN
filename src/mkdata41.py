"""v4.1 test volumes in other voxel orders (run with FreeSurfer's fspython).

Each copy holds the same object at the same world positions as its RAS twin:
nibabel's as_reoriented only swaps and reverses the stored axes and updates the
header. ref_obl is a new grid tilted 35 deg (the object is defined in world mm,
see mkdata.py), stored in an S-P-L-like voxel order.

ref_LIA.nii.gz        ref in FreeSurfer's conformed order (x→L, y→I, z→A)
ref_PSR.nii.gz        ref with x→P, y→S, z→R
mov_LAS.nii.gz        mov with x reversed (FSL radiological style)
mov_labels_LAS.nii.gz the label map on the LAS grid
ref_obl.nii.gz        oblique 35 deg about x and 20 deg about z, axes S, P, L
ref_PSR.mnc           MINC copy of ref_PSR (nii2mnc -float)
"""
import os
import shutil
import subprocess
import sys

import numpy as np
import nibabel as nib
from nibabel.orientations import axcodes2ornt, io_orientation, ornt_transform

out = sys.argv[1]
# The minc-toolkit folder: DP_MINC_BIN (set by env.sh), else the folder of mincinfo on the PATH, else
# /usr/local/bin (where the programs are then simply not found, and the checks say so).
MINC = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")


def reorient(name, codes, new):
    img = nib.load(f"{out}/{name}")
    t = ornt_transform(io_orientation(img.affine), axcodes2ornt(codes))
    r = img.as_reoriented(t)
    r = nib.Nifti1Image(np.asanyarray(r.dataobj), r.affine, header=r.header)
    r.set_sform(r.affine, 1)
    r.set_qform(r.affine, 1)
    nib.save(r, f"{out}/{new}")
    print(new, nib.aff2axcodes(r.affine), r.shape)


reorient("ref.nii.gz", ("L", "I", "A"), "ref_LIA.nii.gz")
reorient("ref.nii.gz", ("P", "S", "R"), "ref_PSR.nii.gz")
reorient("mov.nii.gz", ("L", "A", "S"), "mov_LAS.nii.gz")
reorient("mov_labels.nii.gz", ("L", "A", "S"), "mov_labels_LAS.nii.gz")

# the same object as mkdata.py (defined in world mm)
def rot(axis, deg):
    a = np.deg2rad(deg)
    c, s = np.cos(a), np.sin(a)
    R = np.eye(4)
    i, j = [(1, 2), (0, 2), (0, 1)][axis]
    R[i, i], R[i, j], R[j, i], R[j, j] = c, -s, s, c
    return R


def pattern(shape, A, freq=1.0):
    """Smooth, asymmetric structure defined in WORLD mm (so both volumes show the same object)."""
    ii, jj, kk = np.meshgrid(*[np.arange(n) for n in shape], indexing="ij")
    vox = np.stack([ii, jj, kk, np.ones_like(ii)], 0).reshape(4, -1)
    w = (A @ vox)[:3].reshape(3, *shape)
    x, y, z = w
    r = np.sqrt((x / 50) ** 2 + (y / 60) ** 2 + (z / 45) ** 2)
    v = np.where(r < 1, 600 + 300 * np.cos(x / 9.0 * freq) * np.sin(y / 13.0) + 2.0 * z, 0.0)
    v += np.where(np.sqrt((x - 15) ** 2 + (y + 10) ** 2 + (z - 5) ** 2) < 12, 800, 0)  # off-centre blob
    return v, w



# oblique grid: voxel axes 0,1,2 run along S, P, L (tilted), 72 x 100 x 90 at 1.1 mm
Bm = np.array([[0, 0, -1], [0, -1, 0], [1, 0, 0]], float)  # columns: world dirs of the voxel axes
A = np.eye(4)
A[:3, :3] = (rot(0, 35) @ rot(2, 20))[:3, :3] @ Bm @ np.diag([1.1, 1.1, 1.1])
dims = np.array([72, 100, 90])
A[:3, 3] = -(A[:3, :3] @ (dims - 1) / 2) + np.array([2, -3, 4])
v, _ = pattern(tuple(dims), A)
img = nib.Nifti1Image(v.astype(np.float32), A)
img.set_sform(A, 1)
img.set_qform(A, 1)
nib.save(img, f"{out}/ref_obl.nii.gz")
print("ref_obl.nii.gz", nib.aff2axcodes(A), img.shape)

subprocess.run(["gunzip", "-kf", f"{out}/ref_PSR.nii.gz"], check=True)
subprocess.run([f"{MINC}/nii2mnc", "-quiet", "-clobber", "-float", f"{out}/ref_PSR.nii", f"{out}/ref_PSR.mnc"], check=True)
subprocess.run(["rm", "-f", f"{out}/ref_PSR.nii"], check=True)
print("ref_PSR.mnc")
