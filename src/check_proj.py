"""Checks of the project folders written by #v4proj (run with fspython from build_v4/)."""
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile

import nibabel as nib
import numpy as np

D = "testdata"
ok_all = True


def check(cond, what):
    global ok_all
    ok_all &= bool(cond)
    print(f"{'PASS' if cond else 'FAIL'} {what}")


def canon(path):
    return nib.as_closest_canonical(nib.load(path))


for fmt in sys.argv[1:] or ["nii.gz", "mnc"]:
    P = f"testout/proj_{fmt}"
    print(f"== project folder for format {fmt}")
    for seg, refname in [("Test_seg", "ref"), ("mov_seg", "mov")]:
        ref = canon(f"{D}/{refname}.nii.gz")
        cur = canon(f"{P}/{seg}/{seg}.{fmt}")
        check(cur.shape == ref.shape and np.abs(cur.affine - ref.affine).max() < 1e-4, f"{seg}.{fmt}: grid and world position = {refname}.nii.gz (affine diff {np.abs(cur.affine - ref.affine).max():.1e})")
        a = np.asarray(cur.dataobj).round().astype(np.int64)
        vers = sorted(glob.glob(f"{P}/{seg}/versions/*.labels.nii.gz"))
        last = canon(vers[-1])
        check(np.abs(last.affine - ref.affine).max() < 1e-4, f"{seg} versions are on the same grid ({os.path.basename(vers[-1])})")
        b = np.asarray(last.dataobj).astype(np.int64)
        check(np.array_equal(a, b), f"{seg}.{fmt} = newest version ({int((a > 0).sum())} labelled voxels, ids {sorted(np.unique(a).tolist())[:8]})")
        for v in vers:
            meta = json.load(open(v + ".json"))
            sha = hashlib.sha256(open(v, "rb").read()).hexdigest()
            if meta.get("sha256") != sha:
                check(False, f"{os.path.basename(v)} SHA-256 differs from its .json")
                break
        else:
            check(True, f"{seg}: SHA-256 of all {len(vers)} version files match their .json records")
        hist = [json.loads(l) for l in open(f"{P}/{seg}/history.jsonl")]
        hv = {h["file"]: h["sha256"] for h in hist if h["type"] == "version"}
        check(all(hv.get(f"versions/{os.path.basename(v)}") == hashlib.sha256(open(v, 'rb').read()).hexdigest() for v in vers), f"{seg}: history.jsonl lists every version with the same SHA-256")
        lut = [l.split() for l in open(f"{P}/{seg}/{seg}.lut.txt") if l.strip() and not l.startswith("#")]
        check(all(len(r) == 6 and r[0].isdigit() and all(x.isdigit() for x in r[2:]) for r in lut), f"{seg}.lut.txt is a FreeSurfer colour table ({len(lut)} rows, e.g. {' '.join(lut[-1])})")
        pj = json.load(open(f"{P}/{seg}/project.json"))
        check(pj["segmentationFile"] == f"{seg}.{fmt}" and pj["reference"]["file"] == f"{refname}.nii.gz", f"{seg}/project.json names {pj['segmentationFile']} and reference {pj['reference']['file']}")
    if fmt.startswith("mnc"):
        r = subprocess.run([(os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("mincinfo") or "/usr/local/bin/mincinfo")) + "/mincinfo", f"{P}/Test_seg/Test_seg.{fmt}"], capture_output=True, text=True)
        check(r.returncode == 0, "mincinfo reads Test_seg.mnc: " + " | ".join(r.stdout.splitlines()[1:2]))
    else:
        r = subprocess.run([os.environ.get("DP_FREESURFER_HOME", "/usr/local/freesurfer/8.1.0") + "/bin/mri_info", "--type", "--dim", f"{P}/Test_seg/Test_seg.{fmt}"], capture_output=True, text=True, env={**os.environ, "FREESURFER_HOME": os.environ.get("DP_FREESURFER_HOME", "/usr/local/freesurfer/8.1.0")})
        check(r.returncode == 0, f"mri_info reads Test_seg.nii.gz: {' '.join(r.stdout.split())}")
    rs = canon(f"{P}/Test_seg/resampled/mov_nii_gz_to_ref_nii_gz_resampled.{fmt}")
    dp = canon("testout/xfm/mov_in_ref_dp.nii.gz")
    check(np.abs(rs.affine - dp.affine).max() < 1e-4 and np.abs(rs.get_fdata() - dp.get_fdata()).max() < 1e-3, "resampled/mov_nii_gz_to_ref_nii_gz_resampled = the #v4xfm resample (same matrix)")
    side = json.load(open(f"{P}/Test_seg/resampled/mov_nii_gz_to_ref_nii_gz_resampled.json"))
    check(side["operation"] == "resample" and len(side["source_transform_to_target_world"]) == 4, f"resampled/mov_nii_gz_to_ref_nii_gz_resampled.json records the operation ({side['sampling']}, {side['tool']})")
    z = glob.glob(f"{P}/Test_seg_project_*.zip")
    names = zipfile.ZipFile(z[0]).namelist() if z else []
    check(any(n.endswith(f"Test_seg.{fmt}") for n in names) and any(n.endswith("history.jsonl") for n in names) and any(n.endswith(".lut.txt") for n in names), f"ZIP holds labels, LUT and history ({len(names)} files)")
print("ALL PASS" if ok_all else "SOME FAILED")
