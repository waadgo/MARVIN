"""Synthetic test volumes for the v4 tests (run with FreeSurfer's fspython).

ref.nii.gz      96x112x80 float32, 1.2 x 1.0 x 1.1 mm, rotated 10 deg about z
mov.nii.gz      80x80x64 int16, 1.5 mm isotropic, other origin + 5 deg about x
mov_labels.nii.gz  labels 0..5 and 1035 on the mov grid (uint16)
mov_labels.lut.txt  FreeSurfer-style colour table for them
big500.nii.gz   500^3 int16 (0.3 mm), sphere with smooth structure (only with --big)
"""
import sys
import numpy as np
import nibabel as nib

out = sys.argv[1]
rng = np.random.default_rng(7)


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


A_ref = rot(2, 10) @ np.diag([1.2, 1.0, 1.1, 1])
A_ref[:3, 3] = -(A_ref[:3, :3] @ (np.array([96, 112, 80]) - 1) / 2) + np.array([2, -3, 4])
v, _ = pattern((96, 112, 80), A_ref)
img = nib.Nifti1Image(v.astype(np.float32), A_ref)
img.set_sform(A_ref, 1)
img.set_qform(A_ref, 1)
nib.save(img, f"{out}/ref.nii.gz")

A_mov = rot(0, 5) @ np.diag([1.5, 1.5, 1.5, 1])
A_mov[:3, 3] = -(A_mov[:3, :3] @ (np.array([80, 80, 64]) - 1) / 2) + np.array([-6, 4, 1])
v2, w2 = pattern((80, 80, 64), A_mov, freq=1.0)
inside = v2 > 0  # the object (the scan itself has a background of 40)
v2 = v2 * 1.7 + 40 + rng.normal(0, 4, v2.shape) * inside
img2 = nib.Nifti1Image(np.clip(v2, -32768, 32767).astype(np.int16), A_mov)
img2.set_sform(A_mov, 1)
img2.set_qform(A_mov, 1)
nib.save(img2, f"{out}/mov.nii.gz")

x, y, z = w2
lab = np.zeros(v2.shape, np.uint16)
lab[inside & (x < 0)] = 1
lab[inside & (x >= 0)] = 2
lab[np.sqrt((x - 15) ** 2 + (y + 10) ** 2 + (z - 5) ** 2) < 12] = 3
lab[(np.abs(z) < 3) & inside] = 4
lab[(np.abs(y) < 3) & inside & (x > 20)] = 5
lab[(np.abs(x) < 4) & (np.abs(y) < 4) & (np.abs(z) < 4)] = 1035
img3 = nib.Nifti1Image(lab, A_mov)
img3.set_sform(A_mov, 1)
img3.set_qform(A_mov, 1)
nib.save(img3, f"{out}/mov_labels.nii.gz")
with open(f"{out}/mov_labels.lut.txt", "w") as f:
    f.write("#No. Label Name R G B A\n0 Unknown 0 0 0 0\n1 Left-Half 220 20 60 0\n2 Right-Half 30 144 255 0\n3 Blob 255 215 0 0\n")
    f.write("4 Axial-Band 50 205 50 0\n5 Coronal-Band 186 85 211 0\n1035 ctx-lh-insula 255 192 32 0\n")

if "--big" in sys.argv:
    n = 500
    A = np.diag([0.3, 0.3, 0.3, 1.0])
    A[:3, 3] = -0.3 * (n - 1) / 2
    big = np.zeros((n, n, n), np.int16)
    g = (np.arange(n) - (n - 1) / 2) * 0.3
    for k in range(n):  # slab by slab (memory)
        X, Y = np.meshgrid(g, g, indexing="ij")
        Z = g[k]
        r = np.sqrt((X / 70) ** 2 + (Y / 70) ** 2 + (Z / 70) ** 2)
        s = np.where(r < 1, 1500 + 900 * np.cos(X / 6.0) * np.sin(Y / 8.0) + 8 * Z, 0)
        s[(r < 1)] += rng.integers(-20, 20, size=int((r < 1).sum()))
        s[np.sqrt((X - 20) ** 2 + Y ** 2 + (Z - 10) ** 2) < 8] = 4000  # bright outlier blob
        big[:, :, k] = np.clip(s, 0, 32767)
    img4 = nib.Nifti1Image(big, A)
    img4.set_sform(A, 1)
    img4.set_qform(A, 1)
    nib.save(img4, f"{out}/big500.nii.gz")
    nz = big[big > 0]
    print("big500 percentiles 1/99 of nonzero:", np.percentile(nz, [1, 99]), "min", big.min(), "max", big.max(), "nonzero", nz.size)
print("done")
