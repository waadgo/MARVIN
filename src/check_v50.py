"""Command-line cross-check of the v5.0 stage B and C browser suites against nibabel (and MINC tools).

Run with FreeSurfer's fspython after the browser suites:
    fspython check_v50.py [--grid res_off_v50grid.txt] [--reg res_off_v50reg.txt] [--lm res_off_v50lm.txt]
                          [--c res_off_v50c.txt] [--mesh res_off_v50mesh.txt]

What it checks
  GRIDVAL lines (#v50grid): the value the page shows under the crosshair of the automatic Display grid,
    for each file, at the crosshair's world position. Expected = trilinear interpolation of the file
    read with nibabel at that world point (the page draws volumes with linear interpolation; it clamps
    at the outer half voxel and says "outside" beyond it). Limit: 1e-5 of the file's value range.
  REGPIX lines (#v50reg): pixels of the Register columns. Each line gives the FILE world position of
    the voxel drawn there (before any transform) and the pixel colour. Expected: the position is a
    voxel centre of that file (the column shows the file's own voxels, nothing resampled) and the
    colour is the gray colour map of that voxel's value with the column's Mmin / Mmax (REGWIN lines).
  LMFILE lines (#v50lm): files the page saved after landmark fits of noisy points (rC onto rA): the
    .tag file (Volumes = 2) and one .xfm per kind. tagtoxfm -lsq6 / -lsq7 / -lsq9 / -lsq12 on that .tag
    gives the same transform, direction included (limit 1e-3 mm on the corners of a 200 mm box; 0.1 mm for
    -lsq9, which fits another family and stops its search early). mincresample with the applied fit's .xfm
    (-like rA, -trilinear) gives the same volume as the page's "Save moved volume" (files converted with
    nii2mnc -float, both read with nibabel in the closest-RAS voxel order).
  TAGFILE / TAGPT lines (#v50c): the .tag file of Display's "Export tag points" and the world position (mm) of
    each point as the page computed it. MINC's transformtags (identity transform, -vol1) must read the file,
    with its optional numbers written all three or not at all (MINC refuses a line with only some of them),
    and give the same points within 1e-3 mm, labels included.

  SEGFILE / MESHFILE / MESHVOX lines (#v50mesh): the segmentation the page saved (NIfTI) and the surface of
    one label saved as MNI .obj, FreeSurfer surface and binary STL. Reference: scikit-image's marching cubes
    (method "lorensen", level 0.5) of that label in the saved file, padded with one voxel of background and
    mapped to world mm with the file's nibabel affine. Each file must hold the same vertices both ways
    within 1e-3 mm (FreeSurfer: surface RAS turned into scanner RAS with its own footer, whose volume must
    be the segmentation's voxels with FreeSurfer's handedness; FreeSurfer's mris_convert --to-scanner must
    agree), the same number of triangles, a closed surface (every edge shared by two
    triangles), triangles facing outward (positive enclosed volume), and the same enclosed volume as the
    reference (0.1 %) and as the label's voxels (2 %). The .obj normals must point the way the triangles face.

Last line: "cli_v50: N checks, F failed"; exit code 1 when a check fails.
"""
import argparse
import gzip
import os
import shutil
import re
import subprocess
import sys
import tempfile

import numpy as np
import nibabel as nib
from scipy.ndimage import map_coordinates

HERE = os.path.dirname(os.path.abspath(__file__))
TD = os.path.join(HERE, "testdata")
# The minc-toolkit folder: DP_MINC_BIN (set by env.sh), else the folder of mincinfo on the PATH, else
# /usr/local/bin (where the programs are then simply not found, and the checks say so).
MINC_BIN = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")

n_checks = 0
n_failed = 0


def check(ok, text):
    global n_checks, n_failed
    n_checks += 1
    if not ok:
        n_failed += 1
    print(("PASS " if ok else "FAIL ") + text)


_cache = {}


def load(name):
    if name not in _cache:
        img = nib.load(os.path.join(TD, name))
        data = np.asarray(img.get_fdata(dtype=np.float64))
        _cache[name] = (img.affine, data)
    return _cache[name]


def lines(path, tag):
    if not path or not os.path.exists(path):
        return None
    out = []
    for ln in open(path, encoding="utf-8", errors="replace"):
        if ln.startswith(tag + " "):
            out.append(ln.split())
    return out


def gray_lut(path):
    for ln in open(path, encoding="utf-8", errors="replace"):
        if ln.startswith("GRAYLUT "):
            return [int(x) for x in ln.split()[1].split(",")]
    return None


def check_grid(path):
    rows = lines(path, "GRIDVAL")
    if rows is None:
        print(f"(no {path}: #v50grid not checked)")
        return
    check(len(rows) >= 8, f"grid: {len(rows)} crosshair values written by #v50grid")
    worst = 0.0
    bad = []
    for r in rows:
        name, w, got = r[1], np.array([float(x) for x in r[2:5]]), r[5]
        A, data = load(name)
        q = np.linalg.solve(A, np.array([*w, 1.0]))[:3]
        n = np.array(data.shape[:3])
        inside = np.all(q >= -0.5) and np.all(q < n - 0.5)
        if not inside:
            if got != "outside":
                bad.append(f"{name} at {w}: page {got}, nibabel outside")
            continue
        qc = np.clip(q, 0, n - 1)
        want = float(map_coordinates(data, qc.reshape(3, 1), order=1, mode="nearest")[0])
        if got == "outside":
            bad.append(f"{name} at {w}: page outside, nibabel {want:.6g}")
            continue
        rng = float(data.max() - data.min()) or 1.0
        err = abs(float(got) - want) / rng
        worst = max(worst, err)
        if err > 1e-5:
            bad.append(f"{name} at {w}: page {got}, nibabel {want:.9g}")
    for b in bad[:6]:
        print("   ", b)
    check(not bad, f"grid: the values under the crosshair = nibabel (trilinear at the same world point): largest difference {worst:.2e} of the value range (limit 1e-5), {len(bad)} differ")


def check_reg(path):
    rows = lines(path, "REGPIX")
    wins = lines(path, "REGWIN")
    if rows is not None:
        rows = [r for r in rows if len(r) == 10]
    if rows is None:
        print(f"(no {path}: #v50reg not checked)")
        return
    lut = gray_lut(path)
    check(lut is not None and len(lut) == 256, "reg: the gray colour map was written (GRAYLUT)")
    win = {(w[1], w[2]): w for w in wins}
    by_file = {}
    for r in rows:
        by_file.setdefault(r[2], []).append(r)
    check(len(by_file) == 3, f"reg: pixels of {len(by_file)} columns written ({', '.join(f'{k} {len(v)}' for k, v in by_file.items())})")
    for name, rs in by_file.items():
        A, data = load(name)
        w = win[(rs[0][1], name)]
        lo, hi, rlo, rhi = (float(x) for x in w[3:7])
        under, over = w[7] == "1", w[8] == "1"
        n = np.array(data.shape[:3])
        off_centre = 0.0
        bad = []
        edge = 0
        for r in rs:
            wpt = np.array([float(x) for x in r[4:7]])
            q = np.linalg.solve(A, np.array([*wpt, 1.0]))[:3]
            off_centre = max(off_centre, float(np.max(np.abs(q - np.round(q)))))
            qi = np.round(q).astype(int)
            if np.any(qi < 0) or np.any(qi >= n):
                bad.append(f"{r[4:7]} outside the file")
                continue
            real = float(data[tuple(qi)])
            v = (real - rlo) * 1000.0 / (rhi - rlo)
            got = int(r[7])
            if v < lo and under or v > hi and over:
                want = [8]  # the slice background under transparent voxels (R of rgb(8, 12, 22))
            else:
                t = (v - lo) * 256.0 / max(1.0, hi - lo)
                k = int(np.floor(t))
                ks = {min(255, max(0, k))}
                if abs(t - round(t)) < 1e-3:  # on a colour-step boundary: float32 rounding may pick either side
                    ks |= {min(255, max(0, round(t) - 1)), min(255, max(0, round(t)))}
                    edge += 1
                want = [lut[x] for x in ks]
            if got not in want:
                bad.append(f"voxel {qi}: value {real:.6g}, page R {got}, expected {want}")
        for b in bad[:4]:
            print("   ", b)
        check(off_centre < 1e-3, f"reg: {name}: every sampled pixel is a voxel centre of the file (largest offset {off_centre:.2e} voxel): its own voxels, not resampled")
        check(not bad, f"reg: {name}: {len(rs)} pixels = nibabel voxel values through the column's gray map ({len(bad)} differ; {edge} on a colour-step boundary)")


def run(cmd):
    env = dict(os.environ, PATH=MINC_BIN + os.pathsep + os.environ.get("PATH", ""))
    p = subprocess.run(cmd, capture_output=True, text=True, env=env)
    return p.returncode, p.stdout + p.stderr


def read_xfm(path):
    t = open(path).read()
    m = re.search(r"Linear_Transform\s*=([^;]*);", t)
    v = [float(x) for x in m.group(1).split()]
    M = np.eye(4)
    M[:3, :] = np.array(v).reshape(3, 4)
    return M


def to_minc(src, d, stem):
    """A NIfTI file (.nii or .nii.gz) as MINC (nii2mnc -float), in folder d."""
    nii = os.path.join(d, stem + ".nii")
    if src.endswith(".gz"):
        with gzip.open(src, "rb") as fi, open(nii, "wb") as fo:
            shutil.copyfileobj(fi, fo)
    else:
        shutil.copy(src, nii)
    mnc = os.path.join(d, stem + ".mnc")
    rc, txt = run(["nii2mnc", "-quiet", "-float", nii, mnc])
    if rc != 0 or not os.path.exists(mnc):
        raise RuntimeError(f"nii2mnc {src}: {txt.strip()[:200]}")
    return mnc


def check_lm(path):
    rows = lines(path, "LMFILE")
    if rows is None:
        print(f"(no {path}: #v50lm not checked)")
        return
    files = {r[1]: (r[2] if os.path.isabs(r[2]) else os.path.join(HERE, r[2])) for r in rows}
    tag = files.get("tag")
    check(tag is not None and os.path.exists(tag), f"lm: the page wrote a .tag file ({tag})")
    if not tag or not os.path.exists(tag):
        return
    box = np.array([[x, y, z, 1.0] for x in (-100, 100) for y in (-100, 100) for z in (-100, 100)]).T
    for kind, flag in (("rigid", "-lsq6"), ("sim7", "-lsq7"), ("scale9", "-lsq9"), ("affine", "-lsq12")):
        page = files.get(f"xfm_{kind}")
        if not page or not os.path.exists(page):
            check(False, f"lm: the page saved the {kind} .xfm")
            continue
        with tempfile.TemporaryDirectory() as d:
            o = os.path.join(d, "t.xfm")
            rc, txt = run(["tagtoxfm", flag, tag, o])
            if rc != 0 or not os.path.exists(o):
                check(False, f"lm: tagtoxfm {flag} failed: {txt.strip()[:200]}")
                continue
            Mt, Mp = read_xfm(o), read_xfm(page)
        # compare by moving the corners of a 200 mm box
        diff = float(np.max(np.linalg.norm((Mt @ box - Mp @ box)[:3], axis=0)))
        lim = 0.1 if kind == "scale9" else 1e-3  # tagtoxfm -lsq9 fits another family and stops early (check_lm.py)
        inv = float(np.max(np.linalg.norm((np.linalg.inv(Mt) @ box - Mp @ box)[:3], axis=0)))
        check(diff < lim, f"lm: tagtoxfm {flag} on the page's .tag = the page's {kind} .xfm (corners of a 200 mm box within {diff:.2e} mm, limit {lim}; the inverse would be {inv:.1f} mm off): same direction, volume 2 (moving) -> volume 1 (target)")
    moved, xfm, like, src = (files.get(k) for k in ("moved", "xfm_apply", "like", "source"))
    if not (moved and xfm and like and src and all(os.path.exists(x) for x in (moved, xfm, like, src))):
        check(False, "lm: the moved volume, its .xfm, the target and the source file are all there")
        return
    with tempfile.TemporaryDirectory() as d:
        try:
            like_m, src_m = to_minc(like, d, "like"), to_minc(src, d, "source")
        except RuntimeError as err:
            check(False, f"lm: {err}")
            return
        o = os.path.join(d, "r.mnc")
        rc, txt = run(["mincresample", "-clobber", "-quiet", "-trilinear", "-transformation", xfm, "-like", like_m, src_m, o])
        if rc != 0:
            check(False, f"lm: mincresample failed: {txt.strip()[:300]}")
            return
        a_img = nib.as_closest_canonical(nib.load(o))
        a = np.asarray(a_img.get_fdata())
    b_img = nib.as_closest_canonical(nib.load(moved))
    b = np.asarray(b_img.get_fdata())
    same_grid = a.shape == b.shape and float(np.abs(a_img.affine - b_img.affine).max()) < 1e-3
    check(same_grid, f"lm: mincresample -like target gives the grid of the page's Save moved volume ({a.shape} / {b.shape}, largest affine difference {float(np.abs(a_img.affine - b_img.affine).max()) if a.shape == b.shape else float('nan'):.1e})")
    if not same_grid:
        return
    rng = float(b.max() - b.min()) or 1.0
    inner = np.zeros(a.shape, bool)
    inner[2:-2, 2:-2, 2:-2] = True
    mask = inner & (np.abs(a) > 0) & (np.abs(b) > 0)
    dd = np.abs(a - b)[mask] / rng
    p99 = float(np.percentile(dd, 99)) if dd.size else 1.0
    med = float(np.median(dd)) if dd.size else 1.0
    # both sample the same source with trilinear interpolation at the same points; differences come
    # from float32 storage and the outer half voxel (mincresample fills 0 there, the page clamps)
    check(dd.size > 100000 and med < 1e-4 and p99 < 1e-3, f"lm: mincresample with the saved .xfm = the page's Save moved volume (median {med:.1e}, 99th percentile {p99:.1e} of the value range over {dd.size} voxels; limits 1e-4, 1e-3)")
    both = np.abs(b) > 0
    check(abs(int(both.sum()) - int((np.abs(a) > 0).sum())) < 0.02 * both.sum(), f"lm: the same voxels are inside the moved volume ({int(both.sum())} page, {int((np.abs(a) > 0).sum())} mincresample)")


def read_tag_points(path):
    """Points of an MNI .tag file: a list of (x, y, z, label or None), from the line after "Points =".

    Each point line is "x y z [weight structure_id patient_id] ["label"]", the last line ends with ";".
    """
    text = open(path, encoding="utf-8", errors="replace").read()
    body = text.split("Points =", 1)[1]
    points = []
    for ln in body.splitlines():
        ln = ln.strip().rstrip(";").strip()
        if not ln:
            continue
        label = None
        if '"' in ln:
            label = ln[ln.index('"') + 1:ln.rindex('"')]
            ln = ln[:ln.index('"')]
        nums = [float(x) for x in ln.split()]
        points.append((nums[0], nums[1], nums[2], label))
    return points


def check_tags(path):
    rows = lines(path, "TAGFILE")
    if not rows:
        print(f"(no TAGFILE line in {path}: the Display tag export of #v50c not checked)")
        return
    tag = rows[-1][1] if os.path.isabs(rows[-1][1]) else os.path.join(HERE, rows[-1][1])
    page = [[float(v) for v in r[1:4]] for r in lines(path, "TAGPT")]
    check(os.path.exists(tag) and len(page) > 0, f"tags: the page wrote {tag} and gave {len(page)} point positions")
    if not os.path.exists(tag) or not page:
        return
    with tempfile.TemporaryDirectory() as d:
        ident = os.path.join(d, "identity.xfm")
        with open(ident, "w") as f:
            f.write("MNI Transform File\nTransform_Type = Linear;\nLinear_Transform =\n 1 0 0 0\n 0 1 0 0\n 0 0 1 0;\n")
        out = os.path.join(d, "out.tag")
        rc, txt = run(["transformtags", "-vol1", "-transformation", ident, tag, out])
        check(rc == 0 and os.path.exists(out), f"tags: MINC transformtags reads the exported .tag file (exit code {rc}{'; ' + txt.strip()[:200] if rc else ''})")
        if rc != 0 or not os.path.exists(out):
            return
        mine = read_tag_points(tag)
        minc = read_tag_points(out)
    n_ok = len(minc) == len(page) == len(mine)
    diff = max(float(np.linalg.norm(np.array(m[:3]) - np.array(p))) for m, p in zip(minc, page)) if n_ok else float("nan")
    check(n_ok and diff < 1e-3, f"tags: transformtags gives the page's {len(page)} points ({len(minc)} read; largest difference {diff:.1e} mm, limit 1e-3)")
    same_labels = n_ok and all(a[3] == b[3] and a[3] for a, b in zip(mine, minc))
    check(same_labels, f"tags: every point keeps its label through MINC ({[m[3] for m in minc]})")


# -------------------------------------------------------------------------------------------------
# Label surfaces (#v50mesh)
# -------------------------------------------------------------------------------------------------
def read_mni_obj(path):
    """ASCII MNI polygon object (minc-toolkit / BIC .obj): returns (points (n, 3), normals (n, 3), triangles (m, 3)).

    Layout: "P" and 5 surface properties, the number of points n, 3n coordinates, 3n normals, the number of
    polygons, the colour flag and its colours (flag 0: one RGBA; 1: one per polygon; 2: one per point), the
    end index of each polygon, then the point numbers of all polygons. Only triangles are expected here.
    """
    tokens = open(path, encoding="ascii").read().split()
    if tokens[0] != "P":
        raise ValueError(f"{path}: not an ASCII MNI polygon object (first token {tokens[0]!r})")
    n = int(tokens[6])
    pos = 7
    points = np.array(tokens[pos:pos + 3 * n], dtype=np.float64).reshape(n, 3)
    pos += 3 * n
    normals = np.array(tokens[pos:pos + 3 * n], dtype=np.float64).reshape(n, 3)
    pos += 3 * n
    n_items = int(tokens[pos])
    colour_flag = int(tokens[pos + 1])
    pos += 2
    n_colours = {0: 1, 1: n_items, 2: n}[colour_flag]
    pos += 4 * n_colours
    ends = np.array(tokens[pos:pos + n_items], dtype=np.int64)
    pos += n_items
    indices = np.array(tokens[pos:pos + int(ends[-1])], dtype=np.int64)
    if not np.array_equal(ends, 3 * np.arange(1, n_items + 1)):
        raise ValueError(f"{path}: not every polygon is a triangle")
    return points, normals, indices.reshape(n_items, 3)


def read_stl(path):
    """Binary STL: returns (points (3m, 3), triangles (m, 3)) with the corners merged where they coincide."""
    raw = open(path, "rb").read()
    count = int(np.frombuffer(raw[80:84], dtype="<u4")[0])
    record = np.dtype([("normal", "<f4", 3), ("corners", "<f4", (3, 3)), ("attr", "<u2")])
    if len(raw) != 84 + count * record.itemsize:
        raise ValueError(f"{path}: {count} triangles need {84 + count * record.itemsize} bytes, the file has {len(raw)}")
    table = np.frombuffer(raw[84:], dtype=record, count=count)
    corners = table["corners"].reshape(-1, 3).astype(np.float64)
    # STL repeats every corner; identical float32 corners are one vertex
    unique, inverse = np.unique(table["corners"].reshape(-1, 3), axis=0, return_inverse=True)
    return unique.astype(np.float64), inverse.reshape(count, 3), table["normal"].astype(np.float64), corners


def freesurfer_footer_vox2ras(info):
    """Scanner vox2ras and tkregister (surface RAS) vox2ras of the volume a FreeSurfer surface footer names.

    FreeSurfer: the RAS of voxel (dims / 2) is c_ras; the columns are xras, yras, zras times the voxel sizes.
    Surface RAS uses the fixed tkregister matrix of the same dims and voxel sizes.
    """
    dims = np.asarray(info["volume"], dtype=np.float64)
    sizes = np.asarray(info["voxelsize"], dtype=np.float64)
    mdc = np.column_stack([info["xras"], info["yras"], info["zras"]]).astype(np.float64)
    rotation = mdc * sizes
    scanner = np.eye(4)
    scanner[:3, :3] = rotation
    scanner[:3, 3] = np.asarray(info["cras"], dtype=np.float64) - rotation @ (dims / 2)
    tkr = np.array([[-sizes[0], 0, 0, sizes[0] * dims[0] / 2],
                    [0, 0, sizes[2], -sizes[2] * dims[2] / 2],
                    [0, -sizes[1], 0, sizes[1] * dims[1] / 2],
                    [0, 0, 0, 1]])
    return scanner, tkr


def mesh_edges(triangles):
    """How many triangles share each edge: returns (number of edges, edges not shared by exactly two)."""
    edges = np.sort(np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]]), axis=1)
    _, counts = np.unique(edges, axis=0, return_counts=True)
    return len(counts), int((counts != 2).sum())


def signed_volume(points, triangles):
    """Enclosed volume (divergence theorem): positive when the triangles are counter-clockwise seen from outside."""
    a = points[triangles[:, 0]]
    b = points[triangles[:, 1]]
    c = points[triangles[:, 2]]
    return float(np.einsum("ij,ij->i", a, np.cross(b, c)).sum() / 6)


def check_mesh(path):
    seg_rows = lines(path, "SEGFILE")
    mesh_rows = lines(path, "MESHFILE")
    vox_rows = lines(path, "MESHVOX")
    if not seg_rows or not mesh_rows:
        print(f"(no SEGFILE / MESHFILE lines in {path}: the label surfaces of #v50mesh not checked)")
        return
    from scipy.spatial import cKDTree
    from skimage.measure import marching_cubes

    def here(rel):
        return rel if os.path.isabs(rel) else os.path.join(HERE, rel)

    seg_img = nib.load(here(seg_rows[-1][1]))
    seg = np.asarray(seg_img.dataobj)
    affine = seg_img.affine
    label = int(mesh_rows[0][2])
    mask = (np.rint(seg) == label)
    n_vox = int(mask.sum())
    page_vox = int(vox_rows[-1][2]) if vox_rows else -1
    check(n_vox == page_vox and n_vox > 0, f"mesh: the saved segmentation holds {n_vox} voxels of label {label} (page: {page_vox})")
    voxel_mm3 = abs(float(np.linalg.det(affine[:3, :3])))
    # reference: marching cubes of the label with one voxel of background around it (as the page pads)
    padded = np.pad(mask.astype(np.float32), 1)
    verts, sk_faces, _, _ = marching_cubes(padded, level=0.5, method="lorensen")
    sk_world = nib.affines.apply_affine(affine, verts.astype(np.float64) - 1)
    sk_volume = abs(signed_volume(sk_world, sk_faces.astype(np.int64)))
    sk_tree = cKDTree(sk_world)
    print(f"mesh: reference {len(sk_world)} vertices, {len(sk_faces)} triangles, {sk_volume:.1f} mm³ "
          f"({n_vox} voxels × {voxel_mm3:g} mm³ = {n_vox * voxel_mm3:.1f})")
    centre = nib.affines.apply_affine(affine, np.argwhere(mask).mean(axis=0))
    for row in mesh_rows:
        fmt, file_path = row[1], here(row[3])
        normals = None
        if fmt == "obj":
            points, normals, triangles = read_mni_obj(file_path)
        elif fmt == "stl":
            points, triangles, stl_normals, corners = read_stl(file_path)
        elif fmt == "fs":
            coords, triangles, info = nib.freesurfer.read_geometry(file_path, read_metadata=True)
            scanner, tkr = freesurfer_footer_vox2ras(info)
            # the footer's volume = the saved segmentation's voxels (the voxel order may differ: same
            # voxel sizes, and the 8 corner voxel centres at the same world positions)
            corners_footer = nib.affines.apply_affine(scanner, np.array(np.meshgrid(*[[0, n - 1] for n in info["volume"]], indexing="ij")).reshape(3, -1).T)
            corners_seg = nib.affines.apply_affine(affine, np.array(np.meshgrid(*[[0, n - 1] for n in seg.shape[:3]], indexing="ij")).reshape(3, -1).T)
            corner_gap = float(cKDTree(corners_seg).query(corners_footer)[0].max())
            same_sizes = np.allclose(sorted(info["voxelsize"]), sorted(nib.affines.voxel_sizes(affine)), atol=1e-5)
            check(corner_gap < 1e-3 and same_sizes and sorted(info["volume"]) == sorted(seg.shape[:3]),
                  f"mesh fs: the footer describes the saved segmentation's voxels ({list(info['volume'])}, voxel sizes "
                  f"{[round(float(v), 4) for v in info['voxelsize']]}, corner voxel centres within {corner_gap:.1e} mm)")
            check(np.linalg.det(scanner[:3, :3]) < 0,
                  "mesh fs: the footer grid has FreeSurfer's handedness (det < 0), so surface RAS is no mirror of the world")
            check(signed_volume(coords.astype(np.float64), triangles.astype(np.int64)) > 0,
                  "mesh fs: triangles face outward in surface RAS too (FreeSurfer's convention)")
            to_scanner = scanner @ np.linalg.inv(tkr)
            points = nib.affines.apply_affine(to_scanner, coords.astype(np.float64))
            triangles = triangles.astype(np.int64)
            fs_home = os.environ.get("DP_FREESURFER_HOME", "")
            mris_convert = os.path.join(fs_home, "bin", "mris_convert")
            if fs_home and os.path.exists(mris_convert):
                with tempfile.TemporaryDirectory() as d:
                    env = dict(os.environ, FREESURFER_HOME=fs_home, PATH=os.path.join(fs_home, "bin") + os.pathsep + os.environ["PATH"])
                    shutil.copyfile(file_path, os.path.join(d, "lh.label.surf"))
                    done = subprocess.run([mris_convert, "--to-scanner", "lh.label.surf", "lh.label_scanner.surf"],
                                          cwd=d, env=env, capture_output=True, text=True, timeout=300)
                    if done.returncode == 0:
                        fs_points = nib.freesurfer.read_geometry(os.path.join(d, "lh.label_scanner.surf"))[0].astype(np.float64)
                        gap = float(np.abs(fs_points - points).max())
                        check(gap < 1e-3, f"mesh fs: FreeSurfer's mris_convert --to-scanner gives the same world positions (largest difference {gap:.1e} mm)")
                    else:
                        check(False, f"mesh fs: mris_convert --to-scanner failed ({done.returncode}): {done.stderr[-300:]}")
            else:
                print("(FreeSurfer not found through DP_FREESURFER_HOME: mris_convert comparison skipped)")
        else:
            check(False, f"mesh: unknown format {fmt}")
            continue
        file_to_sk = float(sk_tree.query(points)[0].max())
        sk_to_file = float(cKDTree(points).query(sk_world)[0].max())
        check(file_to_sk < 1e-3 and sk_to_file < 1e-3,
              f"mesh {fmt}: {len(points)} vertices = scikit-image's {len(sk_world)} in world mm "
              f"(largest distance file→reference {file_to_sk:.1e}, reference→file {sk_to_file:.1e}; limit 1e-3)")
        check(len(triangles) == len(sk_faces), f"mesh {fmt}: {len(triangles)} triangles (reference {len(sk_faces)})")
        n_edges, bad_edges = mesh_edges(triangles)
        check(bad_edges == 0, f"mesh {fmt}: closed ({n_edges} edges, {bad_edges} not shared by exactly two triangles)")
        volume = signed_volume(points, triangles)
        check(volume > 0 and abs(volume / sk_volume - 1) < 1e-3,
              f"mesh {fmt}: triangles face outward and enclose {volume:.1f} mm³ (reference {sk_volume:.1f}, "
              f"{100 * (volume / sk_volume - 1):+.3f} %, limit 0.1 %)")
        check(abs(volume / (n_vox * voxel_mm3) - 1) < 0.02,
              f"mesh {fmt}: {100 * (volume / (n_vox * voxel_mm3) - 1):+.2f} % from the voxel volume (limit 2 %)")
        face_normals = np.cross(points[triangles[:, 1]] - points[triangles[:, 0]], points[triangles[:, 2]] - points[triangles[:, 0]])
        centroids = points[triangles].mean(axis=1)
        outward = float((np.einsum("ij,ij->i", face_normals, centroids - centre) > 0).mean())
        check(outward > 0.99, f"mesh {fmt}: {100 * outward:.1f} % of the triangles face away from the label's centre (limit 99 %)")
        if normals is not None:
            vertex_face = np.zeros_like(points)
            for corner in range(3):
                np.add.at(vertex_face, triangles[:, corner], face_normals)
            vertex_face /= np.linalg.norm(vertex_face, axis=1, keepdims=True)
            agree = np.einsum("ij,ij->i", normals, vertex_face)
            check(np.abs(np.linalg.norm(normals, axis=1) - 1).max() < 1e-4 and agree.min() > 0.99,
                  f"mesh obj: unit vertex normals pointing the way the triangles face (smallest cosine {agree.min():.4f})")
        if fmt == "stl":
            unit = stl_normals / np.linalg.norm(stl_normals, axis=1, keepdims=True)
            fn = face_normals / np.linalg.norm(face_normals, axis=1, keepdims=True)
            check(float(np.einsum("ij,ij->i", unit, fn).min()) > 0.999,
                  "mesh stl: each stored facet normal is the unit normal of its triangle")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--grid", default=os.path.join(HERE, "res_off_v50grid.txt"))
    ap.add_argument("--reg", default=os.path.join(HERE, "res_off_v50reg.txt"))
    ap.add_argument("--lm", default=os.path.join(HERE, "res_off_v50lm.txt"))
    ap.add_argument("--c", default=os.path.join(HERE, "res_off_v50c.txt"), help="output of suite #v50c (Display tag export)")
    ap.add_argument("--mesh", default=os.path.join(HERE, "res_off_v50mesh.txt"), help="output of suite #v50mesh (label surfaces)")
    a = ap.parse_args()
    check_grid(a.grid)
    check_reg(a.reg)
    check_lm(a.lm)
    check_tags(a.c)
    check_mesh(a.mesh)
    print(f"cli_v50: {n_checks} checks, {n_failed} failed")
    sys.exit(1 if n_failed else 0)


if __name__ == "__main__":
    main()
