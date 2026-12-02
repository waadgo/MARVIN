#!/bin/bash
# Run every browser test suite with the network blocked (OFFLINE=1), then the command-line cross-checks.
# Results: res_off_<suite>.txt, cli_xfm_off.txt, cli_proj_off.txt, all_results_offline.txt
B="$(cd "$(dirname "$0")" && pwd)"
cd "$B" || exit 1
. ./env.sh
# The MINC tools first on the PATH (only when env.sh found them: an empty entry would mean "this folder").
if [ -n "$DP_MINC_BIN" ]; then export PATH="$DP_MINC_BIN:$PATH"; fi
rm -rf "$B/testout"
: > all_results_offline.txt
export OFFLINE=1
run() {  # name hash timeout [env...]
  local n="$1" h="$2" t="$3"; shift 3
  env "$@" FRESH="off_$n" timeout $((t + 60)) "$B/runtest.sh" "$h" "$t" > "res_off_$n.txt" 2>&1
  echo "$h: $(grep -c '^PASS' res_off_$n.txt) pass, $(grep -c '^FAIL' res_off_$n.txt) fail, done=$(grep -c '^DONE' res_off_$n.txt); page: $(grep '^COUNT' res_off_$n.txt | cut -c7-)" >> all_results_offline.txt
}
run basic basic 150
run v4xfm v4xfm 150
run v4xfmload v4xfmload 90
run v4proj_nii v4proj=nii.gz 220
run v4proj_mnc v4proj=mnc 220
run v4mnc v4mnc 150
run v4big v4big=big500.nii.gz 560
run v4ipad v4ipad 150 PAGE=test_ipad.html "UA=Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
run v41orient v41orient 150
run v41ui v41ui 150
run v41moved v41moved 200
run v41seg v41seg 150
run v42about v42about 60
# MARVIN 1.0 (LP3b, LP4): FreeSurfer data removed, old colour-map keys, the remembered colour table (N2)
run marvin marvin 120
run v43 v43 120
run v44 v44 180
run v45 v45 120
run v46 v46 150
run v41ipad v41ipad 90 PAGE=test_ipad.html "UA=Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
# v5.0 interface (stage A); v50xl needs a 1024×768 page area: DP_XL_SIZE (env.sh) adds the window frame
run v50ui v50ui 240
run v50settings v50settings 320
run v50xl v50xl 200 "SIZE=$DP_XL_SIZE"
# v5.0 stage B: Display grid (5.2), Register columns (5.3), landmarks (5.4), stable view sizes
run v50grid v50grid 300
run v50reg v50reg 260
[ -n "$NO_LM" ] || run v50lm v50lm 260
# views keep their size; no stretched picture while the left bar is resized; row reshape; 2 x 2 <-> Columns
run v50stable v50stable 240
# v5.0c: the 5.0c request list (sections per workspace, Fine-tune by hand, the step record, undo tips, …)
run v50c v50c 260
# v5.0c: the 3D scene in mm, the camera, marching cubes, automatic surface update, .obj / FreeSurfer / STL export
run v50mesh v50mesh 240
# v5.0c: surface files (FreeSurfer, GIFTI, .obj) in 3D and as slice outlines, surface colours, .mgz volumes
run v50surf v50surf 200
# v5.0d (stage D): Register follows the Files list (column order, grips, one moving volume) and the
# display controls (the "connection matrix"); the same with five volumes in a 1180 px wide page
# (the iPad's width in landscape; Linux headless Chrome's frame takes 143 px of the height);
# v50d=text only counts the words and controls on screen in a 1600 x 1056 page (lines TEXTLOAD)
run v50d v50d 300
run v50d_narrow v50d=narrow 150 "SIZE=1180,963"
run v50d_text v50d=text 120 "SIZE=1600,1199"
# v5.0d (stage D, WP1d): the user's own keys: the table of actions (35_keys.js), Settings > Keys, every 5.0c key
# as the default of the action with its 5.0c meaning, the keyboard sheet and the tooltips from the table
run v50dkeys v50dkeys 240
# v5.0d (stage D, WP6): the interface makeover in style D "Canvas+": the control inventory (every 5.0c id kept),
# the theme variables, the canvas and top bar, the rail and its key badges, pins / dock / Show menu (the pictures
# move aside), the Display cards and the palette, Register's column heads, colour cards, Landmarks and Numbers
run v50dui v50dui 300 "SIZE=1600,1199"
# rule 11 (no pinned card on a picture, no corner text under the top bar or the rail) at the iPad's width and at
# 1024 x 768 with XL text (the page is 143 px lower than the window: Linux headless Chrome's frame)
run v50dui_narrow v50dui=rule11 150 "SIZE=1180,963"
run v50dui_xl v50dui=rule11 150 "SIZE=1024,911"
# v5.0d (stage D, WP6, step 11): the targets of plan 5.6.0 as limits, on a fresh page (the start screen is
# measured before a file is opened): start screen <= 120 words; Display <= 130 words / 50 controls; Register
# <= 160 / 65 (3 volumes, preset Minimal, 1600 x 1056)
run v50dui_limits v50dui=limits 150 "SIZE=1600,1199"
# v5.0d (stage D, WP6, step 10): below 1,000 px the dock is a drawer (a 990 x 720 page); the iPad page at
# 1180 x 820: Touch layout first, then the Mouse layout with 40 px targets and badges hidden until a key
run v50dui_drawer v50dui=drawer 150 "SIZE=990,863"
# v5.0d (stage D, WP6, extras): the Numbers card of style D, Settings > Layout = the Show menu, column-card pins
run v50dui_extras v50dui=extras 150 "SIZE=1600,1199"
run v50dui_ipad v50dui=ipad 150 "SIZE=1180,963" PAGE=test_ipad.html "UA=Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
# v5.0d (stage D, WP3): the launcher's page side (29_launcher.js). The page opened as test.html?launcher=<key>
# gets rA and rB from serve.py's /api routes (marvin_open.py's own respond(), key TEST_LAUNCHER_KEY in
# serve.py) at start; pasted paths are asked from the launcher; the launcher stopped, a wrong key, another program
run v50d_launcher v50d=launcher 150 "PAGE=test.html?launcher=dp-test-launcher-key-v50d"
# MARVIN 1.1: label-map rule (name + contents, numbers against testdata/v11/v11_expected.json from
# mkdata11.py), safety net, per-file options, Save view / Open view, Save picture (tests_v11.js); a second
# window size (the view is kept in world mm); and the second test launcher (key TEST_LAUNCHER11_KEY in
# serve.py: roles, --opacity / --lut / --colormap, --view, --png written to testout/v11_launcher_picture.png)
run v11 v11 300
run v11_small v11 300 "SIZE=1180,963"
run v11_launcher v11=launcher 300 "PAGE=test.html?launcher=dp-test-launcher-key-v11"
# MARVIN 1.2: Register link-zoom/crosshair fixes & defaults, selectable rows, Apply-style-to-all
# from any volume, NaN transparent/custom colour, < Mmin / > Mmax colour controls, Volume Calculator, docked
# bottom status box, narrow-range & signed-histogram fixes, UI unslop checks
run v12 v12 300
# MARVIN 1.2: the calculator saves through the launcher. The third test launcher of serve.py
# (key TEST_LAUNCHER12_KEY) serves testout/v12_qfdr_map.nii.gz with --root testout/; the page saves
# testout/qfdr_sig_mask.nii.gz (v1 < 0.05) via POST /api/save, then a second save without overwrite gets 409.
V12_SAVE_START=$(date +%s)
run v12_launcher v12save 150 "PAGE=test.html?launcher=dp-test-launcher-key-v12"
# The saved file, read by nibabel (independent of MARVIN's reader): written during this run, same shape and
# affine as the map, values 0/1 only, and exactly the voxels where the map is finite and below 0.05 (216).
"$DP_PYTHON" - "$B/testout/v12_qfdr_map.nii.gz" "$B/testout/qfdr_sig_mask.nii.gz" "$V12_SAVE_START" > cli_v12save_off.txt 2>&1 <<'PY'
import os, sys
import nibabel as nib
import numpy as np
map_path, mask_path, start = sys.argv[1], sys.argv[2], float(sys.argv[3])
assert os.path.getmtime(mask_path) >= start - 1, "the mask was not written during this run"
map_img = nib.load(map_path)
mask_img = nib.load(mask_path)
q = np.asarray(map_img.dataobj, dtype=np.float64)
m = np.asarray(mask_img.dataobj)
expected = np.isfinite(q) & (q < 0.05)
assert m.shape == q.shape, (m.shape, q.shape)
assert np.allclose(mask_img.affine, map_img.affine, atol=1e-5), "affine differs"
assert set(np.unique(m).tolist()) <= {0, 1}, np.unique(m)
assert int((m == 1).sum()) == int(expected.sum()) == 216, (int((m == 1).sum()), int(expected.sum()))
assert np.array_equal(m == 1, expected), "mask voxels differ from map < 0.05"
print(f"saved mask OK: {mask_path} shape {m.shape} dtype {m.dtype} ones {int((m == 1).sum())} affine matches")
PY
echo "cli_v12save: $(tail -1 cli_v12save_off.txt)" >> all_results_offline.txt
# MARVIN 1.2: the same save from a MINC 2 source, the
# other common file type. The page load adds v12src=qfdr_map.mnc, so serve.py (LAUNCHER12_SOURCES)
# serves testout/v12save_minc_source/v12_qfdr_map.mnc, a fresh copy of testdata/v12/qfdr_map.mnc (NaN in
# 21,232 voxels), with --root at that folder. #v12save=intensity saves there: the mask qfdr_sig_mask.nii.gz
# (v1 < 0.05), then v1 * 2 as qfdr_times2.mnc and as qfdr_times2.nii.gz. Its own folder, because in testout/
# the mask would replace the NIfTI run's mask checked above.
V12_MINC_START=$(date +%s)
run v12_launcher_minc v12save=intensity 150 "PAGE=test.html?launcher=dp-test-launcher-key-v12&v12src=qfdr_map.mnc"
# The 4 files, read by nibabel (independent of MARVIN): the copy is byte-identical to testdata/v12/qfdr_map.mnc;
# the 3 saved files were written during this run; each is mapped voxel by voxel onto the grid of the reference
# testdata/v12/qfdr_map.nii.gz through the two affines (world coordinates; the axis order of a MINC file may
# differ from the NIfTI's), then: mask = exactly the voxels where q is finite and below 0.05 (216); v1 * 2 has
# NaN in exactly q's NaN voxels (21,232) and 2 q elsewhere. The lines are added to cli_v12save_off.txt.
"$DP_PYTHON" - "$B/testdata/v12/qfdr_map.nii.gz" "$B/testdata/v12/qfdr_map.mnc" "$B/testout/v12save_minc_source" "$V12_MINC_START" >> cli_v12save_off.txt 2>&1 <<'PY'
import filecmp, os, sys
import nibabel as nib
import numpy as np
ref_path, minc_source, folder, start = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
ref_img = nib.load(ref_path)
q = np.asarray(ref_img.dataobj, dtype=np.float64)
def on_ref_grid(img):
    # inv(ref affine) @ img affine maps img's voxel indices to the reference's; for these files it must be a
    # signed permutation of the axes plus a whole-voxel shift (same grid, maybe another axis order)
    m = np.linalg.inv(ref_img.affine) @ img.affine
    lin, shift = np.round(m[:3, :3]), np.round(m[:3, 3])
    assert np.allclose(m[:3, :3], lin, atol=1e-4) and np.allclose(m[:3, 3], shift, atol=1e-3), m
    assert sorted(np.abs(lin).sum(axis=0).tolist()) == [1, 1, 1] and sorted(np.abs(lin).sum(axis=1).tolist()) == [1, 1, 1], lin
    data = np.asarray(img.dataobj, dtype=np.float64)
    assert data.size == q.size, (data.shape, q.shape)
    idx = np.indices(data.shape).reshape(3, -1)
    ref_idx = (lin.astype(int) @ idx) + shift.astype(int)[:, None]
    assert ref_idx.min() >= 0 and all(ref_idx[k].max() < q.shape[k] for k in range(3)), "outside the reference grid"
    out = np.full(q.shape, np.nan)
    out[tuple(ref_idx)] = data.reshape(-1)
    return out
copy_path = os.path.join(folder, "v12_qfdr_map.mnc")
assert filecmp.cmp(copy_path, minc_source, shallow=False), "the served copy differs from testdata/v12/qfdr_map.mnc"
for name in ["qfdr_sig_mask.nii.gz", "qfdr_times2.mnc", "qfdr_times2.nii.gz"]:
    assert os.path.getmtime(os.path.join(folder, name)) >= start - 1, f"{name} was not written during this run"
mask = on_ref_grid(nib.load(os.path.join(folder, "qfdr_sig_mask.nii.gz")))
expected_mask = np.isfinite(q) & (q < 0.05)
assert set(np.unique(mask).tolist()) <= {0.0, 1.0}, np.unique(mask)
assert np.array_equal(mask == 1, expected_mask) and int(expected_mask.sum()) == 216, (int((mask == 1).sum()), int(expected_mask.sum()))
report = [f"mask ones {int((mask == 1).sum())}"]
for name in ["qfdr_times2.mnc", "qfdr_times2.nii.gz"]:
    v = on_ref_grid(nib.load(os.path.join(folder, name)))
    assert np.array_equal(np.isnan(v), np.isnan(q)) and int(np.isnan(q).sum()) == 21232, (int(np.isnan(v).sum()), int(np.isnan(q).sum()))
    finite = np.isfinite(q)
    worst = float(np.max(np.abs(v[finite] - 2 * q[finite])))
    assert worst <= 1e-6, f"{name}: max |v - 2q| = {worst}"
    report.append(f"{name} NaN {int(np.isnan(v).sum())} max|v-2q| {worst:.1e}")
print("saved from MINC source OK: " + "; ".join(report))
PY
echo "cli_v12save_minc: $(tail -1 cli_v12save_off.txt)" >> all_results_offline.txt
# MARVIN 1.3: View menu visibility + unified safeSaveFile, synchronized Crosshair|Pointer|Both readout
# and Register drag fix, Paste Paths & workstation browse, Variant B1 Inspector redesign + 9 right-bar fixes,
# dedicated Register label columns, and carryover fixes.
run v13 v13 300
V13_SAVE_START=$(date +%s)
run v13_launcher v13save 180 "PAGE=test.html?launcher=dp-test-launcher-key-v13"
"$DP_PYTHON" - "$B/testout/v13_safesave" "$V13_SAVE_START" > cli_v13save_off.txt 2>&1 <<'PY'
import json, os, stat, sys
folder, start = sys.argv[1], float(sys.argv[2])
view_p = os.path.join(folder, "v13_saved_view.json")
png_p = os.path.join(folder, "v13_saved_pic.png")
for p in (view_p, png_p):
    assert os.path.isfile(p), f"missing {p}"
    st = os.stat(p)
    assert st.st_mtime >= start - 1, f"{p} was not written during this run"
    assert st.st_size > 100, f"{p} unexpectedly tiny ({st.st_size} B)"
    mode = stat.S_IMODE(st.st_mode)
    assert mode == 0o600, f"{p} mode is {oct(mode)}, expected 0o600"
doc = json.load(open(view_p, encoding="utf-8"))
assert str(doc.get("app", "")).startswith("MARVIN ") and doc.get("kind") == "marvin-view", doc.keys()
with open(png_p, "rb") as f:
    assert f.read(8) == b"\x89PNG\r\n\x1a\n", "invalid PNG signature"
print(f"v13 safeSave OK: view={os.path.getsize(view_p)}B png={os.path.getsize(png_p)}B mode=0600")
PY
echo "cli_v13save: $(tail -1 cli_v13save_off.txt)" >> all_results_offline.txt
# MARVIN 1.4: disk-backed Register & Segmentation history, non-overlapping yellow failed-checkpoint
# warning stack, selectable/copyable paths, collapsible Registration object cards + N1 A filenames,
# Global View-Only Foreground/Background Mask, theme-independent high-DPI PNG export, independent
# draggable Register label columns, and multi-volume Register Merged (Blend / Checkerboard / Toggle).
run v14 v14 300
V14_HIST_START=$(date +%s)
run v14_launcher v14save 180 "PAGE=test.html?launcher=dp-test-launcher-key-v14&fresh=1"
"$DP_PYTHON" - "$B/testout/v14_history" "$V14_HIST_START" > cli_v14history_off.txt 2>&1 <<'PY'
import json, os, stat, sys
folder, start = sys.argv[1], float(sys.argv[2])
reg_dir = os.path.join(folder, "rB_nii_gz_to_rA_nii_gz_marvin_reg")
req = [
    os.path.join(reg_dir, "registration.json"),
    os.path.join(reg_dir, "steps.jsonl"),
    os.path.join(reg_dir, "latest.xfm"),
    # Updated for MARVIN 1.5: Register landmark file is explicitly named Landmarks_for_MarvinRegister.tag
    os.path.join(reg_dir, "Landmarks_for_MarvinRegister.tag"),
    os.path.join(reg_dir, "checkpoints", "step_0001.json"),
]
for p in req:
    assert os.path.isfile(p), f"missing {p}"
    st = os.stat(p)
    assert st.st_mtime >= start - 1, f"{p} was not written during this run"
    assert st.st_size > 10, f"{p} unexpectedly tiny ({st.st_size} B)"
    mode = stat.S_IMODE(st.st_mode)
    assert mode == 0o600, f"{p} mode is {oct(mode)}, expected 0o600"
meta = json.load(open(req[0], encoding="utf-8"))
assert meta.get("schema") == "marvin-registration-v1" and meta.get("folderName") == "rB_nii_gz_to_rA_nii_gz_marvin_reg", meta
lines = [json.loads(x) for x in open(req[1], encoding="utf-8") if x.strip()]
assert len(lines) >= 1, "steps.jsonl is empty"
xfm_txt = open(req[2], encoding="utf-8").read()
assert "MNI Transform File" in xfm_txt and "Linear_Transform" in xfm_txt, "latest.xfm invalid"
print(f"v14 history OK: {len(req)} files, {len(lines)} step(s), mode=0600")
PY
echo "cli_v14history: $(tail -1 cli_v14history_off.txt)" >> all_results_offline.txt
# MARVIN 1.5: registration reliability overhaul, Tags_for_MarvinDisplay vs Landmarks_for_MarvinRegister,
# lossless Ctrl+Z across Display/Register & Continue, moved volume own-column view, N-volume Merged
# opacity overlay + Active Moving distinction, right Inspector opacity sliders, and accordion header redesign.
run v15 v15 300
V15_HIST_START=$(date +%s)
run v15_launcher v15save 180 "PAGE=test.html?launcher=dp-test-launcher-key-v15&fresh=1"
"$DP_PYTHON" - "$B/testout/v15_history" "$V15_HIST_START" > cli_v15history_off.txt 2>&1 <<'PY'
import json, os, stat, sys
folder, start = sys.argv[1], float(sys.argv[2])
reg_dir = os.path.join(folder, "rB_nii_gz_to_rA_nii_gz_marvin_reg")
tag_dir = os.path.join(folder, "rA_nii_gz_marvin_tags")
for p in [
    os.path.join(reg_dir, "registration.json"),
    os.path.join(reg_dir, "steps.jsonl"),
    os.path.join(reg_dir, "latest.xfm"),
    os.path.join(tag_dir, "tags.json"),
    os.path.join(tag_dir, "steps.jsonl"),
    os.path.join(tag_dir, "Tags_for_MarvinDisplay.tag"),
]:
    assert os.path.isfile(p), f"missing {p}"
    st = os.stat(p)
    assert st.st_mtime >= start - 1, f"{p} was not written during this run"
    assert st.st_size > 10, f"{p} unexpectedly tiny ({st.st_size} B)"
    mode = stat.S_IMODE(st.st_mode)
    assert mode == 0o600, f"{p} mode is {oct(mode)}, expected 0o600"
meta = json.load(open(os.path.join(reg_dir, "registration.json"), encoding="utf-8"))
steps_lines = [json.loads(x) for x in open(os.path.join(reg_dir, "steps.jsonl"), encoding="utf-8") if x.strip()]
assert meta.get("step_count") == len(steps_lines), f"step_count mismatch: {meta.get('step_count')} vs {len(steps_lines)}"
assert not os.path.exists(os.path.join(reg_dir, "Landmarks_for_MarvinRegister.tag")), "cleared landmarks .tag was not deleted!"
assert not os.path.exists(os.path.join(reg_dir, "landmarks.tag")), "legacy landmarks.tag still exists!"
tag_txt = open(os.path.join(tag_dir, "Tags_for_MarvinDisplay.tag"), encoding="utf-8").read()
assert "Volumes = 1;" in tag_txt, f"Display tag file missing Volumes = 1: {tag_txt[:120]}"
print(f"v15 history OK: reg steps={len(steps_lines)} (exact step_count, stale .tag deleted), display tags saved, mode=0600")
PY
echo "cli_v15history: $(tail -1 cli_v15history_off.txt)" >> all_results_offline.txt
# MARVIN 1.6: Processing Tools tab (hidden standalone; enabled via terminal launcher; hybrid catalog,
# manual on-demand download hints, mock Apptainer GPU run -> auto-load -> chaining -> Fine-tune in Display).
run v16 v16 150
run v16_launcher v16proc 180 "PAGE=test.html?launcher=dp-test-launcher-key-v16&fresh=1"
# MARVIN 1.7.0: exact zoomed/collapsed PNG capture, clean-view toggle, 3-axis QC montage PNG mode,
# 3D all-masks rendering & Freeview-style MRI slice underlay, Register eye button & column opacity sync,
# FONDUE v1.6.1 UI defaults, L/dark/collapsed right-bar defaults, WCAG contrast in all 4 themes,
# flush docked top bar, and 4-position dockable tool strip with live mode sign.
run v17 v17 180
run v17_launcher v17proc 120 "PAGE=test.html?launcher=dp-test-launcher-key-v16&fresh=1"
"$DP_PYTHON" check_processing.py > cli_processing_off.txt 2>&1
echo "cli_processing: $(tail -1 cli_processing_off.txt)" >> all_results_offline.txt
# v5.0d (stage D, WP5): thin-plate splines in the page (the type, Apply as a warp drawn in Display and Merged,
# live with the landmarks, Undo, the WARPED mark, Save / load .xfm, Resample & save, a TIME line); it uploads
# testout/tps/ for check_tps.py below
run v50d_tps v50d=tps 300
"$B/check_xfm.sh" > cli_xfm_off.txt 2>&1
"$DP_PYTHON" check_proj.py > cli_proj_off.txt 2>&1
echo "cli_proj: $(tail -1 cli_proj_off.txt)" >> all_results_offline.txt
"$DP_PYTHON" check_v41.py > cli_v41_off.txt 2>&1
echo "cli_v41: $(tail -1 cli_v41_off.txt)" >> all_results_offline.txt
"$DP_PYTHON" check_lm.py > cli_lm_off.txt 2>&1
echo "cli_lm: $(tail -1 cli_lm_off.txt)" >> all_results_offline.txt
# v5.0d (stage D, WP3): the launcher marvin_open.py / marvin_open.sh on the command line (lists, keys,
# roots, links, Host, byte ranges; synthetic files in a temporary folder)
"$DP_PYTHON" check_launcher.py > cli_launcher_off.txt 2>&1
echo "cli_launcher: $(tail -1 cli_launcher_off.txt)" >> all_results_offline.txt
# v5.0d (stage D, WP5): the page's thin-plate spline resampling (testout/tps/ of v50d_tps) against
# mincresample -transformation app_tps.xfm (correlation, mean difference, the bend recovered)
"$DP_PYTHON" check_tps.py > cli_tps_off.txt 2>&1
echo "cli_tps: $(tail -1 cli_tps_off.txt)" >> all_results_offline.txt
"$DP_PYTHON" check_v50.py > cli_v50_off.txt 2>&1
echo "cli_v50: $(tail -1 cli_v50_off.txt)" >> all_results_offline.txt
# v5.0c modules: marching cubes against scikit-image; surface / MGH readers and writers against nibabel, FreeSurfer, MINC
"$DP_PYTHON" check_mcubes.py > cli_mcubes_off.txt 2>&1
echo "cli_mcubes: $(tail -1 cli_mcubes_off.txt)" >> all_results_offline.txt
"$DP_PYTHON" check_surf_io.py > cli_surf_io_off.txt 2>&1
echo "cli_surf_io: $(tail -1 cli_surf_io_off.txt)" >> all_results_offline.txt
# MARVIN 1.0 (LP1): the built page and THIRD_PARTY_NOTICES.md carry every required licence notice
"$DP_PYTHON" check_licences.py > cli_licences_off.txt 2>&1
echo "cli_licences: $(tail -1 cli_licences_off.txt)" >> all_results_offline.txt
echo ALLDONE >> all_results_offline.txt
