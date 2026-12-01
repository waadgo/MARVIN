#!/usr/bin/env python3
"""Test server: serves the build directory and selected volumes, collects page logs.

GET  /<file>          files of the build directory
GET  /data/<name>     a volume from the data folder (read only): --data <folder>, else DP_DATA (env.sh),
                      else ~/Downloads
GET  /td/<name>       a synthetic test volume from testdata/ (read only)
POST /log             one log line from the page (appended to test_log.txt)
POST /upload?name=<relative path>   a file written by the page, saved under testout/
GET  /wait?ms=<n>     answers after n ms (at most 60 s): shot_live.sh uses it to delay the
                      screenshot while the page works in real time
GET  /api/...         v5.0d (stage D, WP3): the routes of the launcher marvin_open.py (/api/ping,
                      /api/list, /api/file?i=, /api/stat?p=, /api/path?p=), answered by the launcher's own
                      respond() from launcher/marvin_open.py, for the browser suite v50d part 4
                      (#v50d=launcher on test.html?launcher=<TEST_LAUNCHER_KEY>). Listed files:
                      testdata/rA.nii.gz and testdata/rB.nii.gz; --root: testdata/. HEAD and POST to /api/
                      get the launcher's 405, as from the real program.
                      MARVIN 1.1: a second launcher for #v11=launcher (key TEST_LAUNCHER11_KEY):
                      role flags, --opacity, --lut, --colormap, --view and --png (the picture is written to
                      testout/v11_launcher_picture.png, once per page load); see LAUNCHER11_FILES.
                      MARVIN 1.2: a third launcher for #v12save (key TEST_LAUNCHER12_KEY): it serves
                      testout/v12_qfdr_map.nii.gz (a fresh copy of testdata/v12/qfdr_map.nii.gz, made at each
                      load of test.html?launcher=<that key>) with --root testout/, so the calculator's
                      POST /api/save writes testout/qfdr_sig_mask.nii.gz; see launcher12_state.
                      The page load test.html?launcher=<that key>&v12src=qfdr_map.mnc serves the MINC 2 map
                      instead, from testout/v12save_minc_source/ (LAUNCHER12_SOURCES; run_all_offline.sh).
                      Two optional environment variables, read when that launcher is made, point it elsewhere
                      for a one-off check: DP_V12SAVE_DIR (the folder for the copy and the saved files,
                      default testout/) and DP_V12SAVE_SOURCE (the file of testdata/v12/ to copy, default
                      qfdr_map.nii.gz; e.g. qfdr_map.mnc).
Usage: python3 serve.py [port] [--data <folder>]      (port 8765 when not given)
"""
import argparse
import importlib.util
import os
import re
import shutil
import time
from urllib.parse import parse_qs, unquote, urlsplit
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BUILD = os.path.dirname(os.path.abspath(__file__))
# The folder behind /data/; main() replaces it with --data when that is given.
DATA = os.environ.get("DP_DATA") or os.path.join(os.path.expanduser("~"), "Downloads")
LOG = os.path.join(BUILD, "test_log.txt")
TESTDATA = os.path.join(BUILD, "testdata")
TESTOUT = os.path.join(BUILD, "testout")
SAFE = re.compile(r"^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$")

# v5.0d (stage D, WP3): the launcher for the tests. The key is fixed (the suite's address carries it:
# run_all_offline.sh line v50d_launcher); the real program makes a random one per start.
TEST_LAUNCHER_KEY = "dp-test-launcher-key-v50d"
LAUNCHER_PROGRAM = os.path.join(BUILD, "launcher", "marvin_open.py")
LAUNCHER_FILES = ["rA.nii.gz", "rB.nii.gz"]
_launcher = {"module": None, "state": None}

# MARVIN 1.1: a second test launcher for the suite #v11=launcher (tests_v11.js), with role flags,
# per-file options, a --lut table, a --view file and a --png target, as the real program builds from
#   marvin_open.py anat_u8.nii.gz parcels.nii.gz --opacity 0.7 -l parcels.mnc --lut parcels.lut.txt
#     -v ../rA.nii.gz --colormap Viridis seg_float.nii.gz mask_noise.nii.gz anat_u8.mnc
#     --view v11_view.json --png ../../testout/v11_launcher_picture.png --overwrite     (in testdata/v11/)
# Its key differs from the v5.0d one; /api requests are answered by the state of the key they carry. The
# picture is accepted once per state, so the state is made new each time the suite's page is loaded
# (GET /test.html?launcher=<this key>).
TEST_LAUNCHER11_KEY = "dp-test-launcher-key-v11"
LAUNCHER11_FILES = [  # (path below testdata/, role, lut file below testdata/ or None, colormap, opacity)
    ("v11/anat_u8.nii.gz", "auto", None, None, None),
    ("v11/parcels.nii.gz", "auto", None, None, 0.7),
    ("v11/parcels.mnc", "labels", "v11/parcels.lut.txt", None, None),
    ("rA.nii.gz", "volume", None, "Viridis", None),
    ("v11/seg_float.nii.gz", "auto", None, None, None),
    ("v11/mask_noise.nii.gz", "auto", None, None, None),
    ("v11/anat_u8.mnc", "auto", None, None, None),
]
LAUNCHER11_VIEW = "v11/v11_view.json"
LAUNCHER11_PNG = "v11_launcher_picture.png"  # written into testout/
_launcher11 = {"state": None}


def launcher11_state(port):
    """The LauncherState of the second test launcher (see TEST_LAUNCHER11_KEY), made when first needed.
    Returns (module, state)."""
    module, _ = launcher_state(port)
    if _launcher11["state"] is None:
        root = os.path.realpath(TESTDATA)
        files = []
        tables = []
        for index, (rel, role, lut_rel, colormap, opacity) in enumerate(LAUNCHER11_FILES):
            real = os.path.join(root, rel)
            options = module.FileOptions(role=role, flag=None if role == "auto" else "-x", lut_text=lut_rel, colormap=colormap, opacity=opacity)
            table_index = None
            if lut_rel is not None:
                table_real = os.path.join(root, lut_rel)
                table_index = len(tables)
                tables.append(module.ServedTable(table_index, table_real, table_real, os.path.basename(table_real)))
            files.append(module.ServedFile(index, real, real, os.path.basename(real), os.path.getsize(real), options, table_index))
        with open(os.path.join(root, LAUNCHER11_VIEW), "rb") as view_file:
            view_bytes = view_file.read()
        os.makedirs(TESTOUT, exist_ok=True)
        png_real = os.path.join(os.path.realpath(TESTOUT), LAUNCHER11_PNG)
        png_target = module.PngTarget(png_real, png_real, True)
        state = module.LauncherState(files=files, roots=[module.ServedRoot(root, root)], key=TEST_LAUNCHER11_KEY,
                                     page_path=os.path.join(BUILD, "test.html"), port=port, wsl=False,
                                     tables=tables, view_bytes=view_bytes, png_target=png_target)
        _launcher11["state"] = state
    return module, _launcher11["state"]


# MARVIN 1.2: a third test launcher for the suite #v12save (T.v12save in tests_v12.js): the
# volume calculator saves a mask through POST /api/save, as with
#   marvin_open.py --root testout testout/v12_qfdr_map.nii.gz
# The opened file is a copy in testout/, so the saved mask lands next to it in testout/ and never in
# testdata/. The copy is made again at each load of test.html?launcher=<this key> (like the v11 state).
TEST_LAUNCHER12_KEY = "dp-test-launcher-key-v12"
LAUNCHER12_SOURCE_DEFAULT = "qfdr_map.nii.gz"  # in testdata/v12/ (made by mkdata12.py); env DP_V12SAVE_SOURCE
# MARVIN 1.2: the full suite also saves from a MINC
# source. The page load test.html?launcher=<this key>&v12src=<name> picks the source; only the names below are
# accepted, each with its own folder. The MINC run has a folder of its own because it saves the mask
# qfdr_sig_mask.nii.gz too, which in testout/ would replace the NIfTI run's mask (checked before it).
LAUNCHER12_SOURCES = {
    "qfdr_map.nii.gz": TESTOUT,
    "qfdr_map.mnc": os.path.join(TESTOUT, "v12save_minc_source"),
}
# "state": the LauncherState (None = make it at the next /api request); "source": the v12src of the last page
# load (a key of LAUNCHER12_SOURCES), or None when that load gave none (then the environment or the default)
_launcher12 = {"state": None, "source": None}


def launcher12_state(port):
    """The LauncherState of the third test launcher (see TEST_LAUNCHER12_KEY), made when first needed.

    Copies testdata/v12/qfdr_map.nii.gz to testout/v12_qfdr_map.nii.gz (shutil.copyfile replaces an
    older copy; testdata/ is only read), then builds LauncherState(files=[that copy], roots=[testout/],
    key=TEST_LAUNCHER12_KEY). save is allowed (LauncherState's default allow_save=True), so the page's
    /api/ping answers "save": true. Returns (module, state).
    DP_V12SAVE_SOURCE (a plain file name in testdata/v12/) and DP_V12SAVE_DIR (an existing folder) replace
    the source file and testout/; the copy is then <DP_V12SAVE_DIR>/v12_<source name>.
    A page load with v12src=<a key of LAUNCHER12_SOURCES> (do_GET stores it in _launcher12["source"]) comes
    first: that source and its folder, e.g. qfdr_map.mnc -> testout/v12save_minc_source/v12_qfdr_map.mnc.
    """
    module, _ = launcher_state(port)
    if _launcher12["state"] is None:
        chosen = _launcher12["source"]
        if chosen is not None:
            source_name = chosen
            out_folder = LAUNCHER12_SOURCES[chosen]
        else:
            source_name = os.path.basename(os.environ.get("DP_V12SAVE_SOURCE") or LAUNCHER12_SOURCE_DEFAULT)
            out_folder = os.environ.get("DP_V12SAVE_DIR") or TESTOUT
        if out_folder in LAUNCHER12_SOURCES.values():
            # testout/ and its v12save_minc_source/ are made here: run_all_offline.sh removes testout/ at its
            # start. A DP_V12SAVE_DIR of the caller must already exist (nothing is made outside testout/).
            os.makedirs(out_folder, exist_ok=True)
        out_root = os.path.realpath(out_folder)
        copy_name = "v12_" + source_name
        copy_real = os.path.join(out_root, copy_name)
        shutil.copyfile(os.path.join(TESTDATA, "v12", source_name), copy_real)
        files = [module.ServedFile(0, copy_real, copy_real, copy_name, os.path.getsize(copy_real))]
        state = module.LauncherState(files=files, roots=[module.ServedRoot(out_root, out_root)], key=TEST_LAUNCHER12_KEY,
                                     page_path=os.path.join(BUILD, "test.html"), port=port, wsl=False)
        _launcher12["state"] = state
    return module, _launcher12["state"]


# MARVIN 1.3: fourth test launcher for #v13save (T.v13save in tests_v13.js):
# tests GET /api/save_check, GET /api/browse, verified POST /api/save across multiple extensions (.json, .png,
# .xfm), mode 600 permissions, and overwrite protection inside testout/v13_safesave/.
TEST_LAUNCHER13_KEY = "dp-test-launcher-key-v13"
_launcher13 = {"state": None}


def launcher13_state(port):
    """Build a LauncherState rooted at testout/v13_safesave/ (plus testdata/ for browsing) for #v13save."""
    module, _ = launcher_state(port)
    if _launcher13["state"] is None:
        out_folder = os.path.join(TESTOUT, "v13_safesave")
        os.makedirs(out_folder, exist_ok=True)
        out_root = os.path.realpath(out_folder)
        for stale in ("v13_saved_view.json", "v13_saved_pic.png"):
            sp = os.path.join(out_root, stale)
            if os.path.exists(sp):
                os.remove(sp)
        td_root = os.path.realpath(TESTDATA)
        copy_files = []
        for idx, name in enumerate(["rA.nii.gz", "rB.nii.gz"]):
            dst = os.path.join(out_root, name)
            shutil.copyfile(os.path.join(td_root, name), dst)
            copy_files.append(module.ServedFile(idx, dst, dst, name, os.path.getsize(dst)))
        state = module.LauncherState(
            files=copy_files,
            roots=[module.ServedRoot(out_root, out_root), module.ServedRoot(td_root, td_root)],
            key=TEST_LAUNCHER13_KEY,
            page_path=os.path.join(BUILD, "test.html"),
            port=port,
            wsl=False,
        )
        _launcher13["state"] = state
    return module, _launcher13["state"]


# MARVIN 1.4: fifth test launcher for #v14save (T.v14save in tests_v14.js):
# tests GET /api/history_probe, POST /api/history_write (replace + append, mode 600, byte verify),
# GET /api/history_discover, GET /api/history_read, clean reload discovery & restore, launcher-backed
# segmentation history, and read-only folder failure triggering the yellow warning bar inside
# testout/v14_history/.
TEST_LAUNCHER14_KEY = "dp-test-launcher-key-v14"
_launcher14 = {"state": None}


def launcher14_state(port):
    """Build a LauncherState rooted at testout/v14_history/ (plus testdata/) for #v14save."""
    module, _ = launcher_state(port)
    if _launcher14["state"] is None:
        out_folder = os.path.join(TESTOUT, "v14_history")
        os.makedirs(out_folder, exist_ok=True)
        out_root = os.path.realpath(out_folder)
        ro_folder = os.path.join(out_root, "readonly_probe")
        if os.path.isdir(ro_folder):
            try:
                os.chmod(ro_folder, 0o700)
            except OSError:
                pass
        for entry in list(os.listdir(out_root)):
            full = os.path.join(out_root, entry)
            if entry.endswith("_marvin_reg") or entry.endswith("_marvin_seg") or entry.endswith("_seg"):
                if os.path.isdir(full):
                    shutil.rmtree(full, ignore_errors=True)
        os.makedirs(ro_folder, exist_ok=True)
        if os.name == "posix" and os.geteuid() != 0:
            try:
                os.chmod(ro_folder, 0o500)
            except OSError:
                pass
        td_root = os.path.realpath(TESTDATA)
        copy_files = []
        for idx, name in enumerate(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]):
            dst = os.path.join(out_root, name)
            shutil.copyfile(os.path.join(td_root, name), dst)
            copy_files.append(module.ServedFile(idx, dst, dst, name, os.path.getsize(dst)))
        state = module.LauncherState(
            files=copy_files,
            roots=[module.ServedRoot(out_root, out_root), module.ServedRoot(td_root, td_root)],
            key=TEST_LAUNCHER14_KEY,
            page_path=os.path.join(BUILD, "test.html"),
            port=port,
            wsl=False,
        )
        _launcher14["state"] = state
    return module, _launcher14["state"]


# MARVIN 1.5: sixth test launcher for #v15save (T.v15save in tests_v15.js):
# tests post-edit checkpoints, Landmarks_for_MarvinRegister.tag write & deletion on clear,
# persisted Undo history across Continue, Display tag auto-save (*_marvin_tags/Tags_for_MarvinDisplay.tag),
# top-level #sessionResumeBar, session2 collision bumping, and custom indexed folder write without 403
# inside testout/v15_history/.
TEST_LAUNCHER15_KEY = "dp-test-launcher-key-v15"
_launcher15 = {"state": None}


def launcher15_state(port):
    """Build a LauncherState rooted at testout/v15_history/ (plus testdata/) for #v15save."""
    module, _ = launcher_state(port)
    if _launcher15["state"] is None:
        out_folder = os.path.join(TESTOUT, "v15_history")
        os.makedirs(out_folder, exist_ok=True)
        out_root = os.path.realpath(out_folder)
        for entry in list(os.listdir(out_root)):
            full = os.path.join(out_root, entry)
            if entry.endswith(("_marvin_reg", "_marvin_seg", "_marvin_tags", "_seg")) or entry == "sidecar_test":
                if os.path.isdir(full):
                    shutil.rmtree(full, ignore_errors=True)
        sidecar_dir = os.path.join(out_root, "sidecar_test")
        os.makedirs(sidecar_dir, exist_ok=True)
        td_root = os.path.realpath(TESTDATA)
        copy_files = []
        for idx, name in enumerate(["rA.nii.gz", "rB.nii.gz", "rC.nii.gz"]):
            dst = os.path.join(out_root, name)
            shutil.copyfile(os.path.join(td_root, name), dst)
            copy_files.append(module.ServedFile(idx, dst, dst, name, os.path.getsize(dst)))
        state = module.LauncherState(
            files=copy_files,
            roots=[module.ServedRoot(out_root, out_root), module.ServedRoot(td_root, td_root)],
            key=TEST_LAUNCHER15_KEY,
            page_path=os.path.join(BUILD, "test.html"),
            port=port,
            wsl=False,
        )
        _launcher15["state"] = state
    return module, _launcher15["state"]


# MARVIN 1.6: seventh test launcher for #v16proc (tests_v16.js) with an isolated tools config,
# mock container runtime (zero GPU, stdlib-only), and synthetic input volume in testout/v16_proc/.
TEST_LAUNCHER16_KEY = "dp-test-launcher-key-v16"
_launcher16 = {"state": None}


def launcher16_state(port):
    """Build an isolated MARVIN 1.6 LauncherState for offline Processing Tools browser tests (#v16proc)."""
    module, _ = launcher_state(port)
    if _launcher16["state"] is None:
        out_folder = os.path.join(TESTOUT, "v16_proc")
        if os.path.isdir(out_folder):
            shutil.rmtree(out_folder, ignore_errors=True)
        for stale_drop in ("dropped_rB_fondue.nii.gz", "dropped_rB_fondue.nii.gz.marvin_proc.json", "dropped_rB_fondue.marvin_proc.log"):
            sp = os.path.join(TESTOUT, stale_drop)
            if os.path.exists(sp):
                os.remove(sp)
        os.makedirs(out_folder, exist_ok=True)
        out_root = os.path.realpath(out_folder)
        sif_dir = os.path.join(out_root, "containers")
        os.makedirs(sif_dir, exist_ok=True)
        td_root = os.path.realpath(TESTDATA)
        scan_dst = os.path.join(out_root, "rA.nii.gz")
        shutil.copyfile(os.path.join(td_root, "rA.nii.gz"), scan_dst)

        # Create dummy .sif files for fondue, gouhfi, and microsam_neun (leaving native microsam uninstalled for UI check).
        fondue_sif = os.path.join(sif_dir, "fondue_v1_6.sif")
        gouhfi_sif = os.path.join(sif_dir, "gouhfi.sif")
        neun_sif_dir = os.path.join(out_root, "neun_containers")
        os.makedirs(neun_sif_dir, exist_ok=True)
        neun_sif = os.path.join(neun_sif_dir, "microsam_neun_test.sif")
        weights_dir = os.path.join(out_root, "gouhfi_weights")
        neun_folds_dir = os.path.join(out_root, "neun_5folds")
        os.makedirs(weights_dir, exist_ok=True)
        os.makedirs(neun_folds_dir, exist_ok=True)
        for fi in range(5):
            with open(os.path.join(neun_folds_dir, f"fold{fi}_best.pt"), "wb") as fp:
                fp.write(b"MOCK_NEUN_FOLD_CKPT\n")
        for p in (fondue_sif, gouhfi_sif, neun_sif):
            with open(p, "wb") as f:
                f.write(b"MOCK_SIF_IMAGE_FOR_OFFLINE_TEST\n")

        # Write a stdlib-only mock container executable: copies volume for fondue, writes grid-matched uint8 labels
        # for gouhfi, and writes BOTH raw binary + AIS watershed MINC label files for microsam_neun.
        parcels_mnc = os.path.join(td_root, "v11", "parcels.mnc")
        mock_bin = os.path.join(out_root, "mock_proc_runtime.py")
        mock_code = (
            "#!/usr/bin/env python3\n"
            "import argparse, gzip, os, shutil, struct, sys\n"
            "p = argparse.ArgumentParser()\n"
            "p.add_argument('--tool', required=True)\n"
            "p.add_argument('--sif', required=True)\n"
            "p.add_argument('--in', dest='inp', required=True)\n"
            "p.add_argument('--out', required=True)\n"
            "p.add_argument('--out-raw', dest='out_raw', default='')\n"
            "p.add_argument('--device', default='cpu')\n"
            "p.add_argument('--params-json', default='{}')\n"
            "a = p.parse_args()\n"
            "print(f'[mock] tool={a.tool} device={a.device}', flush=True)\n"
            "if a.tool == 'fondue':\n"
            "    shutil.copyfile(a.inp, a.out)\n"
            "    print('[mock] denoised volume written', flush=True)\n"
            "elif a.tool == 'microsam_neun':\n"
            f"    sample_mnc = {parcels_mnc!r}\n"
            "    shutil.copyfile(sample_mnc, a.out)\n"
            "    if a.out_raw:\n"
            "        shutil.copyfile(sample_mnc, a.out_raw)\n"
            "    print('[mock] microSAM_neun dual outputs (binary raw + AIS watershed) written', flush=True)\n"
            "else:\n"
            "    raw = gzip.open(a.inp, 'rb').read() if a.inp.endswith('.gz') else open(a.inp, 'rb').read()\n"
            "    hdr = bytearray(raw[:352])\n"
            "    dims = struct.unpack('<8h', hdr[40:56])\n"
            "    nx, ny, nz = max(1, dims[1]), max(1, dims[2]), max(1, dims[3])\n"
            "    # Set datatype=2 (UINT8), bitpix=8, scl_slope=1, scl_inter=0, vox_offset=352.\n"
            "    struct.pack_into('<hh', hdr, 70, 2, 8)\n"
            "    struct.pack_into('<fff', hdr, 108, 352.0, 1.0, 0.0)\n"
            "    vox = bytearray(nx * ny * nz)\n"
            "    for k in range(nz // 4, max(nz // 4 + 1, 3 * nz // 4)):\n"
            "        for j in range(ny // 4, max(ny // 4 + 1, 3 * ny // 4)):\n"
            "            for i in range(nx // 4, max(nx // 4 + 1, 3 * nx // 4)):\n"
            "                vox[(k * ny + j) * nx + i] = 1 if i < nx // 2 else 2\n"
            "    payload = bytes(hdr) + bytes(vox)\n"
            "    if a.out.endswith('.gz'):\n"
            "        with gzip.open(a.out, 'wb') as outf:\n"
            "            outf.write(payload)\n"
            "    else:\n"
            "        with open(a.out, 'wb') as outf:\n"
            "            outf.write(payload)\n"
            "    print(f'[mock] label mask {nx}x{ny}x{nz} written', flush=True)\n"
        )
        with open(mock_bin, "w", encoding="utf-8") as mf:
            mf.write(mock_code)
        os.chmod(mock_bin, 0o755)

        cfg_path = os.path.join(out_root, "tools.json")
        with open(cfg_path, "w", encoding="utf-8") as cf:
            import json
            json.dump({
                "version": 1,
                "search_dirs": [sif_dir],
                "tools": {
                    "fondue": {"sif_path": fondue_sif},
                    "gouhfi": {"sif_path": gouhfi_sif, "weights_dir": weights_dir},
                    "microsam_neun": {"sif_path": neun_sif, "weights_dir": neun_folds_dir},
                },
            }, cf, indent=2)

        os.environ["MARVIN_TOOLS_CONFIG"] = cfg_path
        os.environ["MARVIN_TOOLS_CACHE"] = sif_dir
        os.environ["MARVIN_PROC_RUNTIME"] = mock_bin
        os.environ["MARVIN_PROC_FAKE_GPU"] = '[{"index":0,"name":"Mock RTX 4090","memory_total_mib":24564,"memory_free_mib":22000,"utilization_pct":3}]'

        state = module.LauncherState(
            files=[module.ServedFile(0, scan_dst, scan_dst, "rA.nii.gz", os.path.getsize(scan_dst))],
            roots=[module.ServedRoot(out_root, out_root), module.ServedRoot(td_root, td_root)],
            key=TEST_LAUNCHER16_KEY,
            page_path=os.path.join(BUILD, "test.html"),
            port=port,
            wsl=False,
            allow_processing=True,
            proc_tools_dirs=[sif_dir],
        )
        _launcher16["state"] = state
    return module, _launcher16["state"]


def launcher_state(port):
    """The launcher module and its LauncherState for this server, made at the first /api request.

    Imports launcher/marvin_open.py by its path (importlib: the folder is not a Python package) and
    builds a LauncherState(files=rA, rB of testdata/, roots=[testdata/], key=TEST_LAUNCHER_KEY,
    port=this server's port, wsl=False), the state the real program builds from
    `marvin_open.py --root testdata testdata/rA.nii.gz testdata/rB.nii.gz`. Paths are real paths
    (os.path.realpath), as the program shows them. Returns (module, state).
    """
    if _launcher["state"] is None:
        spec = importlib.util.spec_from_file_location("marvin_open", LAUNCHER_PROGRAM)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        root = os.path.realpath(TESTDATA)
        files = []
        for index, name in enumerate(LAUNCHER_FILES):
            real = os.path.join(root, name)
            files.append(module.ServedFile(index, real, real, name, os.path.getsize(real)))
        state = module.LauncherState(files=files, roots=[module.ServedRoot(root, root)], key=TEST_LAUNCHER_KEY,
                                     page_path=os.path.join(BUILD, "test.html"), port=port, wsl=False)
        _launcher["module"], _launcher["state"] = module, state
    return _launcher["module"], _launcher["state"]


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=BUILD, **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def translate_path(self, path):
        p = path.split("?", 1)[0].split("#", 1)[0]
        if p.startswith("/data/"):
            return os.path.join(DATA, os.path.basename(unquote(p[6:])))
        if p.startswith("/td/"):
            return os.path.join(TESTDATA, os.path.basename(unquote(p[4:])))
        return super().translate_path(path)

    def launcher_answer(self, method):
        """Answers a request to /api/... with the launcher's respond() (see launcher_state)."""
        port = self.server.server_address[1]
        # MARVIN 1.1: the state of the key the request carries (the v11 launcher, else the v5.0d one)
        query_key = (parse_qs(urlsplit(self.path).query).get("key") or [""])[0]
        if query_key == TEST_LAUNCHER11_KEY:
            module, state = launcher11_state(port)
        elif query_key == TEST_LAUNCHER12_KEY:
            module, state = launcher12_state(port)
        elif query_key == TEST_LAUNCHER13_KEY:
            module, state = launcher13_state(port)
        elif query_key == TEST_LAUNCHER14_KEY:
            module, state = launcher14_state(port)
        elif query_key == TEST_LAUNCHER15_KEY:
            module, state = launcher15_state(port)
        elif query_key == TEST_LAUNCHER16_KEY:
            module, state = launcher16_state(port)
        else:
            module, state = launcher_state(port)
        # MARVIN 1.1: POST /api/png reads its body through respond()'s read_body, after its checks. The bytes
        # it did not read (a refused POST) are read afterwards, so the browser gets the answer instead of a
        # connection reset (the server closes each connection after its answer, HTTP/1.0).
        body_length = int(self.headers.get("Content-Length", 0) or 0) if method == "POST" else 0
        body_read = [0]

        def reader(count):
            chunk = self.rfile.read(count)
            body_read[0] += len(chunk)
            return chunk

        status, headers, body = module.respond(state, method, self.path, self.headers, reader if method == "POST" else None)
        if body_length > body_read[0]:
            self.rfile.read(body_length - body_read[0])
        module.send_launcher_response(self, method, status, headers, body)

    def do_HEAD(self):
        if urlsplit(self.path).path.startswith("/api/"):
            return self.launcher_answer("HEAD")
        super().do_HEAD()

    def do_GET(self):
        u = urlsplit(self.path)
        if u.path.startswith("/api/"):
            return self.launcher_answer("GET")
        # MARVIN 1.1: the v11 suite's page is loaded: a fresh second launcher (its picture not yet sent)
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER11_KEY:
            _launcher11["state"] = None
        # MARVIN 1.2: the v12save suite's page is loaded: a fresh third launcher (a new copy of the map)
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER12_KEY:
            _launcher12["state"] = None
            # the source this load asks for (v12src); a name not in LAUNCHER12_SOURCES is refused loudly in the
            # server log and the default is served, so the suite's file checks (run_all_offline.sh) then fail
            asked = (parse_qs(u.query).get("v12src") or [""])[0]
            if asked and asked not in LAUNCHER12_SOURCES:
                print(f"serve.py: v12src={asked!r} is not one of {sorted(LAUNCHER12_SOURCES)}; the default is served", flush=True)
            _launcher12["source"] = asked if asked in LAUNCHER12_SOURCES else None
        # MARVIN 1.3: the v13save suite's page is loaded: fresh fourth launcher
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER13_KEY:
            _launcher13["state"] = None
        # MARVIN 1.4: the v14save suite's page is loaded: fresh fifth launcher (keep existing history folders unless fresh=1)
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER14_KEY:
            if (parse_qs(u.query).get("fresh") or ["1"])[0] == "1":
                _launcher14["state"] = None
        # MARVIN 1.5: the v15save suite's page is loaded: fresh sixth launcher when fresh=1
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER15_KEY:
            if (parse_qs(u.query).get("fresh") or ["1"])[0] == "1":
                _launcher15["state"] = None
        # MARVIN 1.6: the v16proc suite's page is loaded: fresh seventh launcher with mock container runtime
        if u.path == "/test.html" and (parse_qs(u.query).get("launcher") or [""])[0] == TEST_LAUNCHER16_KEY:
            if (parse_qs(u.query).get("fresh") or ["1"])[0] == "1":
                _launcher16["state"] = None
        if u.path == "/wait":
            try:
                ms = int((parse_qs(u.query).get("ms") or ["0"])[0])
            except ValueError:
                ms = 0
            time.sleep(max(0, min(ms, 60000)) / 1000)
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        u = urlsplit(self.path)
        if u.path.startswith("/api/"):
            # MARVIN 1.1: the body is left for the launcher's respond() (launcher_answer)
            return self.launcher_answer("POST")
        if u.path == "/upload":
            rel = (parse_qs(u.query).get("name") or [""])[0]
            if not SAFE.match(rel) or ".." in rel.split("/"):
                self.send_response(400)
                self.end_headers()
                return
            dest = os.path.join(TESTOUT, rel)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                left = n
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
            self.send_response(204)
            self.end_headers()
            return
        body = self.rfile.read(n).decode("utf-8", "replace")
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(body.rstrip("\n") + "\n")
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()


def main():
    """Parse [port] [--data <folder>] and serve on 127.0.0.1 until stopped."""
    global DATA
    parser = argparse.ArgumentParser(description="MARVIN test server (see the top of this file).")
    parser.add_argument("port", nargs="?", type=int, default=8765, help="port on 127.0.0.1 (default 8765)")
    parser.add_argument("--data", default=DATA, help="folder served as /data/ (default: DP_DATA, else ~/Downloads)")
    args = parser.parse_args()
    DATA = args.data
    ThreadingHTTPServer(("127.0.0.1", args.port), H).serve_forever()


if __name__ == "__main__":
    main()
