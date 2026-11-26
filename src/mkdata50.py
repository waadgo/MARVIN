"""v5.0 stage B test volumes (run with FreeSurfer's fspython): fspython mkdata50.py testdata

One object defined in world millimetres (smooth blobs plus a fine texture), sampled at the voxel
centres of each grid, so that every file shows the same thing at the same world positions.

Reference-grid rule (5.2):
  g1mm.nii.gz    1 mm, RAS, 96 x 112 x 96, the whole object
  g03mm.nii.gz   0.3 mm, RAS, 120 x 110 x 100 voxels (36 x 33 x 30 mm) inside it; in x and z its
                 voxel centres are 0.2 mm off any 0.3 mm lattice through the 1 mm file's centres,
                 so the Display grid must follow the 0.3 mm file's own centres
Register columns and landmarks (5.3, 5.4): three volumes with different voxel sizes and orientations
  rA.nii.gz      target: 1.0 mm, RAS, 90 x 100 x 80
  rB.nii.gz      1.5 x 1.5 x 2.0 mm, LPS voxel order (x->L, y->P, z->S), 64 x 70 x 44; the object
                 is moved by TB (a rigid move: 8 deg about z, 5 deg about x, shift 6, -4, 3 mm)
  rC.nii.gz      0.8 mm, oblique (20 deg about y), PSR-like voxel order, 110 x 96 x 120; the object
                 moved by TC (12 deg about x, -7 deg about z, scale 1.05, 1.0, 0.95 along x, y, z
                 of the target, shift -5, 7, -2 mm)
  rB.mgz         v5.0c: rB as a FreeSurfer MGZ (same int16 voxels and affine), for the .mgz reader
  rB_true.xfm, rC_true.xfm   the true transforms moving world -> target world (MNI .xfm), and
  r_landmarks.json            8 named landmarks in target world mm with their true positions in rB, rC
"""
import json
import sys

import numpy as np
import nibabel as nib

out = sys.argv[1]
rng = np.random.default_rng(50)


def rot(axis, deg):
    a = np.deg2rad(deg)
    c, s = np.cos(a), np.sin(a)
    R = np.eye(4)
    i, j = [(1, 2), (0, 2), (0, 1)][axis]
    R[i, i], R[i, j], R[j, i], R[j, j] = c, -s, s, c
    return R


def shift(t):
    T = np.eye(4)
    T[:3, 3] = t
    return T


BLOBS = [  # centre (mm), radii (mm), value
    ((0, 0, 0), (38, 44, 34), 300),
    ((-14, 10, 6), (10, 14, 9), 350),
    ((15, -8, -4), (8, 11, 12), 500),
    ((2, 22, -10), (6, 5, 7), -150),
    ((-6, -20, 12), (4, 6, 5), 450),
    ((0, 0, 0), (5, 5, 5), 250),
]


def obj(x, y, z):
    v = np.full(x.shape, 20.0)
    for (cx, cy, cz), (rx, ry, rz), val in BLOBS:
        d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + ((z - cz) / rz) ** 2
        with np.errstate(over="ignore"):
            v += val / (1 + np.exp((d - 1) * 12))
    inside = ((x / 38) ** 2 + (y / 44) ** 2 + (z / 34) ** 2) < 1
    v += inside * 40 * np.sin(x * 1.7) * np.cos(y * 1.3) * np.sin(z * 0.9 + 0.5)  # fine texture
    return v


def sample(shape, A, T_obj=np.eye(4)):
    """Values at the voxel centres of grid (shape, A); the object moved by T_obj (object -> world)."""
    ii, jj, kk = np.meshgrid(*[np.arange(n) for n in shape], indexing="ij")
    vox = np.stack([ii, jj, kk, np.ones_like(ii)], axis=-1).reshape(-1, 4).T
    w = A @ vox
    o = np.linalg.inv(T_obj) @ w  # world -> object coordinates
    return obj(o[0], o[1], o[2]).reshape(shape).astype(np.float32)


def save(name, data, A, dtype=np.float32):
    img = nib.Nifti1Image(data.astype(dtype), A)
    img.set_sform(A, 1)
    img.set_qform(A, 1)
    nib.save(img, f"{out}/{name}")
    print(name, data.shape, np.round(img.header.get_zooms(), 3), nib.aff2axcodes(A))


def grid(steps, shape, centre, R=np.eye(4)):
    """Affine with voxel steps along the columns of R, centred on `centre` (world mm)."""
    A = R @ np.diag([*steps, 1.0])
    c = A[:3, :3] @ ((np.array(shape) - 1) / 2)
    A[:3, 3] = np.array(centre) - c
    return A


# ---- 5.2: 1 mm and 0.3 mm ----
A1 = grid((1, 1, 1), (96, 112, 96), (0, 0, 0))
save("g1mm.nii.gz", sample((96, 112, 96), A1), A1)
A3 = grid((0.3, 0.3, 0.3), (120, 110, 100), (4.15, 2.15, 1.15))
save("g03mm.nii.gz", sample((120, 110, 100), A3), A3)

# ---- 5.3 / 5.4: three volumes ----
TB = shift((6, -4, 3)) @ rot(2, 8) @ rot(0, 5)
S = np.diag([1.05, 1.0, 0.95, 1])
TC = shift((-5, 7, -2)) @ S @ rot(0, 12) @ rot(2, -7)
AA = grid((1, 1, 1), (90, 100, 80), (0, 0, 0))
save("rA.nii.gz", sample((90, 100, 80), AA), AA)
RB = np.diag([-1, -1, 1, 1])  # x->L, y->P, z->S
AB = grid((1.5, 1.5, 2.0), (64, 70, 44), (1, -2, 0), RB)
save("rB.nii.gz", sample((64, 70, 44), AB, TB), AB, np.int16)
RC = rot(1, 20) @ np.array([[0, 0, 1, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 1.0]])  # x->P, y->S, z->R, tilted
AC = grid((0.8, 0.8, 0.8), (110, 96, 120), (-2, 3, 1), RC)
save("rC.nii.gz", sample((110, 96, 120), AC, TC), AC)


def xfm_text(M, note):
    rows = "\n".join(" ".join(f"{v:.12g}" for v in M[r]) for r in range(3))
    return f"MNI Transform File\n% {note}\n\nTransform_Type = Linear;\nLinear_Transform =\n{rows};\n"


# moving world -> target world: a point of the moved object at w (moving file) is object point
# inv(T) w, which sits at the same object point in the target (T = identity there)
for name, T in (("rB", TB), ("rC", TC)):
    M = np.linalg.inv(T)
    open(f"{out}/{name}_true.xfm", "w").write(xfm_text(M, f"{name} world -> rA world (true)"))
LM = {
    "AC": (0, 3, 0), "PC": (0, -22, 2), "Left blob": (-14, 10, 6), "Right blob": (15, -8, -4),
    "Front": (2, 22, -10), "Back top": (-6, -20, 12), "Top": (0, 0, 30), "Left side": (-30, 4, -6),
}
doc = {"target": "rA.nii.gz", "landmarks": []}
for n, q in LM.items():
    qh = np.array([*q, 1.0])
    doc["landmarks"].append({"name": n, "rA": list(q), "rB": list((TB @ qh)[:3]), "rC": list((TC @ qh)[:3])})
json.dump(doc, open(f"{out}/r_landmarks.json", "w"), indent=1)
print("r_landmarks.json", len(LM))

# v5.0c: rB as a FreeSurfer MGZ (the same int16 voxels and affine; MRI_SHORT). Suite #v50surf opens both
# files and needs the same grid and the same values from each.
rB_img = nib.load(f"{out}/rB.nii.gz")
nib.save(nib.MGHImage(np.asarray(rB_img.dataobj).astype(np.int16), rB_img.affine), f"{out}/rB.mgz")
