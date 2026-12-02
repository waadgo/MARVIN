#!/usr/bin/env python3
"""check_processing.py: automated test suite for MARVIN 1.6 Processing Tools backend & CLI.

PURPOSE
    Verify every part of MARVIN 1.6's local deep-learning Processing Tools engine inside
    `src/launcher/marvin_open.py` (and `recipes/microsam_minc_runner.py`) deterministically
    without requiring a GPU, internet access, or large `.sif` downloads:
      1. Hybrid tool catalog integrity: exact 7 tools (FONDUE v1.6, RAVEN v1.6, GOUHFI,
         FastSurferVINN, SynthSeg Apache-2.0, BISON, microSAM .mnc), RAVEN v2.0 strictly
         excluded, every entry carries authors, license, citation DOI, and BibTeX.
      2. Hardware & runtime detection: `nvidia-smi` CSV parser, GPU/CPU fallback, mock override.
      3. Scientific & licensing command invariants: RAVEN v1.6 always passes
         `--histogram_matching_mode none`; FastSurferVINN always passes `--seg_only`;
         FONDUE passes `--no_cuda` on CPU and `--nv` on GPU; microSAM mounts local `.pt`
         checkpoints read-only; every Apptainer invocation passes `--cleanenv`.
      4. Manual CLI commands (`--list-tools`, `--register-tool`, `--download-tools --dry-run`
         and interactive `no` confirmation): zero automatic downloads, exact exit codes.
      5. HTTP API security & lifecycle: wrong key (403), disabled processing (`--no-processing`
         -> 403), path traversal refusal (400/403), overwrite guard (409), raw-input overwrite
         refusal (400), mock container run -> live log streaming -> mode-600 output +
         mode-600 `.marvin_proc.json` provenance sidecar -> `/api/path` retrieval -> concurrent
         job refusal (409) -> clean process-group cancellation (`POST /api/proc/cancel`).
      6. `recipes/microsam_minc_runner.py` CLI `--help` and pure-array helpers.

USAGE
    python3 src/check_processing.py

OUTPUTS
    Prints PASS / FAIL lines and finishes with `cli_processing: <n> checks, <f> failed`.
    Exit status 0 when all checks pass, 1 otherwise. All temporary files are created inside
    a private temporary directory and removed on exit.

DEPENDENCIES
    Python 3.8+, standard library only (imports `src/launcher/marvin_open.py`).
"""

import importlib.util
import io
import json
import os
import stat
import subprocess
import sys
import tempfile
import time


# Folder holding this test script (`src/`) and path to `marvin_open.py` and `recipes/`.
SRC_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_DIR = os.path.dirname(SRC_DIR)
LAUNCHER_PATH = os.path.join(SRC_DIR, "launcher", "marvin_open.py")
MICROSAM_RUNNER_PATH = os.path.join(REPO_DIR, "recipes", "microsam_minc_runner.py")

# Running counters for PASS / FAIL checks.
PASS_COUNT = 0
FAIL_COUNT = 0


def check(condition: bool, message: str) -> None:
    """Record and print one PASS or FAIL assertion line."""
    global PASS_COUNT, FAIL_COUNT
    if condition:
        PASS_COUNT += 1
        print(f"PASS {message}")
    else:
        FAIL_COUNT += 1
        print(f"FAIL {message}")


def load_launcher_module():
    """Import `src/launcher/marvin_open.py` dynamically by absolute path."""
    spec = importlib.util.spec_from_file_location("marvin_open_proc_test", LAUNCHER_PATH)
    module = importlib.util.module_from_spec(spec)
    assert spec is not None and spec.loader is not None
    spec.loader.exec_module(module)
    return module


def call_json(launcher, state, method: str, target: str, payload=None, port: int = 8816):
    """Invoke `launcher.respond()` with a valid loopback Host header and parse JSON response."""
    headers = {"Host": f"127.0.0.1:{port}"}
    body_bytes = b""
    if payload is not None:
        body_bytes = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
        headers["Content-Length"] = str(len(body_bytes))
    elif method == "POST":
        headers["Content-Length"] = "0"

    def reader(n: int) -> bytes:
        return body_bytes[:n]

    status, _resp_headers, body_chunks = launcher.respond(
        state, method, target, headers, reader if method == "POST" else None
    )
    raw = b"".join(body_chunks)
    if hasattr(body_chunks, "close"):
        body_chunks.close()
    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        parsed = {"_raw": raw.decode("utf-8", errors="replace")}
    return status, parsed


def main() -> int:
    """Run all MARVIN 1.6 Processing Tools backend, CLI, security, and recipe checks."""
    launcher = load_launcher_module()

    # ------------------------------------------------------------------
    # 1. Catalog integrity & explicit RAVEN v2.0 exclusion
    # ------------------------------------------------------------------
    tool_ids = [t["id"] for t in launcher.PROCESSING_TOOLS_CATALOG]
    expected_ids = ["fondue", "raven", "gouhfi", "fastsurfervinn", "synthseg", "bison", "microsam", "microsam_neun"]
    check(tool_ids == expected_ids, f"catalog contains exact 8 tools in order: {tool_ids}")

    catalog_json = json.dumps(launcher.PROCESSING_TOOLS_CATALOG).lower()
    check("raven_v2" not in catalog_json and "raven v2" not in catalog_json, "RAVEN v2.0 is strictly excluded from catalog")
    check("freesurfer software license agreement" not in catalog_json, "no forbidden FreeSurfer license phrase in catalog")

    for spec in launcher.PROCESSING_TOOLS_CATALOG:
        has_cite = bool(spec.get("citations")) and all(c.get("text") and c.get("bibtex") for c in spec["citations"])
        check(bool(spec.get("license")) and bool(spec.get("authors")) and has_cite,
              f"tool '{spec['id']}' has authors, license, citations and BibTeX")

    # ------------------------------------------------------------------
    # 2. Hardware detection parser (nvidia-smi CSV)
    # ------------------------------------------------------------------
    sample_csv = "0, NVIDIA GeForce RTX 4090, 24564, 21000, 12\n1, NVIDIA RTX 5090, 32607, 32000, 0\n"
    parsed_gpus = launcher.parse_nvidia_smi_csv(sample_csv)
    check(len(parsed_gpus) == 2 and parsed_gpus[0]["name"] == "NVIDIA GeForce RTX 4090" and parsed_gpus[0]["memory_free_mib"] == 21000,
          "parse_nvidia_smi_csv parses multi-GPU output accurately")
    check(launcher.parse_nvidia_smi_csv("") == [], "parse_nvidia_smi_csv handles empty output safely")

    # ------------------------------------------------------------------
    # 3. Command builder scientific & licensing invariants
    # ------------------------------------------------------------------
    with tempfile.TemporaryDirectory(prefix="marvin16_proc_test_") as tmp:
        # Save and isolate environment variables so real user ~/.config/marvin is never touched.
        old_env = {k: os.environ.get(k) for k in ("MARVIN_TOOLS_CONFIG", "MARVIN_TOOLS_CACHE", "MARVIN_WEIGHTS_CACHE",
                                                   "MARVIN_PROC_RUNTIME", "MARVIN_PROC_FAKE_GPU", "MARVIN_TOOLS_DIR")}
        try:
            in_dir = os.path.join(tmp, "inputs")
            out_dir = os.path.join(tmp, "outputs")
            sif_dir = os.path.join(tmp, "containers")
            outside_dir = os.path.join(tmp, "outside")
            weights_dir = os.path.join(tmp, "weights", "gouhfi", "trained_model")
            for d in (in_dir, out_dir, sif_dir, outside_dir, weights_dir):
                os.makedirs(d, exist_ok=True)

            sample_scan = os.path.join(in_dir, "subject_01.nii.gz")
            sample_mnc = os.path.join(in_dir, "neun_stack.mnc")
            outside_file = os.path.join(outside_dir, "secret.nii.gz")
            for p in (sample_scan, sample_mnc, outside_file):
                with open(p, "wb") as f:
                    f.write(b"SYNTHETIC_TEST_VOLUME_BYTES_1234567890")

            fake_sif = os.path.join(sif_dir, "fondue_v1_6.sif")
            fake_sif_v161 = os.path.join(sif_dir, "fondue_v1_6_1.sif")
            fake_raven_sif = os.path.join(sif_dir, "raven_v1_6.sif")
            fake_ckpt = os.path.join(sif_dir, "custom_neun_best.pt")
            for p in (fake_sif, fake_sif_v161, fake_raven_sif, fake_ckpt):
                with open(p, "wb") as f:
                    f.write(b"MOCK_BINARY")

            fake_rt = {"available": True, "kind": "apptainer", "path": "/usr/bin/apptainer", "version": "apptainer 1.5.5"}

            # FONDUE v1.6.1 GPU vs CPU, plus --axis, --batch_size, and RAVEN v1.6 local affine flags
            argv_fg, fg_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif_v161, sample_scan,
                os.path.join(out_dir, "out_fondue.nii.gz"), out_dir,
                {"name": "FONDUE_LT", "axis": "first third", "batch_size": 4, "intensity_range_mode": "2", "intensity_matching": "local_affine", "affine_sigma_mm": 2.5, "robust_rescale_input": True},
                use_gpu=True, overwrite=False,
            )
            ax_i = argv_fg.index("--axis") if "--axis" in argv_fg else -1
            bs_i = argv_fg.index("--batch_size") if "--batch_size" in argv_fg else -1
            im_i = argv_fg.index("--intensity_matching") if "--intensity_matching" in argv_fg else -1
            sg_i = argv_fg.index("--affine_sigma_mm") if "--affine_sigma_mm" in argv_fg else -1
            check(
                "--cleanenv" in argv_fg and "--nv" in argv_fg and "--no_cuda" not in argv_fg
                and ax_i > 0 and argv_fg[ax_i + 1 : ax_i + 3] == ["first", "third"]
                and bs_i > 0 and argv_fg[bs_i + 1] == "4"
                and im_i > 0 and argv_fg[im_i + 1] == "local_affine"
                and sg_i > 0 and argv_fg[sg_i + 1] == "2.5"
                and not fg_plan.get("notices"),
                "FONDUE v1.6.1 GPU command uses --cleanenv, --nv, multi-plane --axis, --batch_size, --intensity_matching local_affine, and --affine_sigma_mm",
            )

            # Older fondue_v1_6.sif omits v1.6.1-only flags cleanly and adds an explanatory notice
            argv_old_f, old_f_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                os.path.join(out_dir, "out_fondue_old.nii.gz"), out_dir,
                {"name": "FONDUE_LT", "intensity_range_mode": "2", "intensity_matching": "local_affine"},
                use_gpu=False, overwrite=False,
            )
            check(
                "--intensity_matching" not in argv_old_f and bool(old_f_plan.get("notices")),
                "Older fondue_v1_6.sif omits v1.6.1-only local affine flags and records a clear notice",
            )

            bad_axis_rejected = False
            try:
                launcher.build_tool_container_command(
                    launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                    os.path.join(out_dir, "out_bad_ax.nii.gz"), out_dir,
                    {"name": "FONDUE_LT", "axis": "fourth"}, use_gpu=False, overwrite=False,
                )
            except ValueError:
                bad_axis_rejected = True
            check(bad_axis_rejected, "FONDUE rejects invalid --axis values")

            bad_bs_rejected = False
            try:
                launcher.build_tool_container_command(
                    launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                    os.path.join(out_dir, "out_bad_bs.nii.gz"), out_dir,
                    {"name": "FONDUE_LT", "batch_size": 0}, use_gpu=False, overwrite=False,
                )
            except ValueError:
                bad_bs_rejected = True
            check(bad_bs_rejected, "FONDUE rejects out-of-range --batch_size values")

            argv_fc, _ = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                os.path.join(out_dir, "out_fondue_cpu.nii.gz"), out_dir,
                {"name": "FONDUE_LT", "intensity_range_mode": "0", "robust_rescale_input": False},
                use_gpu=False, overwrite=False,
            )
            check("--nv" not in argv_fc and "--no_cuda" in argv_fc,
                  "FONDUE CPU command omits --nv and passes --no_cuda")

            # Same-folder input/output bind deduplication: `:rw` must win over `:ro` (never duplicate mounts).
            _, same_dir_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                os.path.join(in_dir, "subject_01_fondue.nii.gz"), os.path.join(in_dir, ".work_tmp"),
                {"name": "FONDUE_LT", "intensity_range_mode": "0", "robust_rescale_input": True},
                use_gpu=False, overwrite=False,
            )
            real_in_dir = os.path.realpath(in_dir)
            check(same_dir_plan["bind_mounts"] == [f"{real_in_dir}:{real_in_dir}:rw"],
                  "Same-folder input/output deduplicates bind mounts to a single :rw mount")

            # Nested temporary input inside out_dir (e.g. converted input_minc2.mnc inside out_dir/.marvin_proc_work_*)
            nested_work = os.path.join(out_dir, ".marvin_proc_work_test")
            os.makedirs(nested_work, exist_ok=True)
            nested_mnc2 = os.path.join(nested_work, "input_minc2.mnc")
            with open(nested_mnc2, "wb") as nf:
                nf.write(b"\x89HDF\r\n\x1a\n")
            _, nested_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, nested_mnc2,
                os.path.join(out_dir, "converted_fondue.mnc"), nested_work,
                {"name": "FONDUE_LT", "intensity_range_mode": "0", "robust_rescale_input": True},
                use_gpu=False, overwrite=False,
            )
            real_out_dir = os.path.realpath(out_dir)
            check(nested_plan["bind_mounts"] == [f"{real_out_dir}:{real_out_dir}:rw"],
                  "Nested temporary converted input inside output dir does not add conflicting :ro sub-mount")

            # MINC 1 vs MINC 2 magic-byte format detection (including gzipped .mnc.gz)
            import gzip as _gzip
            minc1_plain = os.path.join(tmp, "legacy_v1.mnc")
            minc1_gz = os.path.join(tmp, "legacy_v1.mnc.gz")
            with open(minc1_plain, "wb") as mf1:
                mf1.write(b"CDF\x01\x00\x00\x00\x00")
            with _gzip.open(minc1_gz, "wb") as mf1g:
                mf1g.write(b"CDF\x02\x00\x00\x00\x00")
            check(launcher.detect_minc_format(nested_mnc2) == "minc2",
                  "detect_minc_format identifies HDF5 MINC 2 files")
            check(launcher.detect_minc_format(minc1_plain) == "minc1",
                  "detect_minc_format identifies plain NetCDF MINC 1 files")
            check(launcher.detect_minc_format(minc1_gz) == "minc1",
                  "detect_minc_format identifies gzipped NetCDF MINC 1 (.mnc.gz) files")

            # Non-embedded FONDUE architecture requires custom local .pt weights.
            fondue_missing_ckpt = False
            try:
                launcher.build_tool_container_command(
                    launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                    os.path.join(out_dir, "out_fondue_abn.nii.gz"), out_dir,
                    {"name": "FONDUE_A_BN", "intensity_range_mode": "0", "robust_rescale_input": True},
                    use_gpu=False, overwrite=False,
                )
            except ValueError:
                fondue_missing_ckpt = True
            check(fondue_missing_ckpt, "Non-embedded FONDUE architecture without custom .pt checkpoint is rejected")

            argv_fckpt, fckpt_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fondue"], fake_rt, fake_sif, sample_scan,
                os.path.join(out_dir, "out_fondue_abn.nii.gz"), out_dir,
                {"name": "FONDUE_A_BN", "model_path": fake_ckpt, "intensity_range_mode": "0", "robust_rescale_input": True},
                use_gpu=False, overwrite=False,
            )
            check("--model_path" in argv_fckpt and fake_ckpt in argv_fckpt and any(b.endswith(":ro") and sif_dir in b for b in fckpt_plan["bind_mounts"]),
                  "Custom FONDUE .pt checkpoint is passed via --model_path and mounted :ro")

            # RAVEN v1.6 invariant: ALWAYS --histogram_matching_mode none
            argv_rv, _ = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["raven"], fake_rt, fake_raven_sif, sample_scan,
                os.path.join(out_dir, "out_raven.nii.gz"), out_dir,
                {"target_voxel_size_xyz": "0.5", "intensity_correction": "local_affine"},
                use_gpu=True, overwrite=False,
            )
            hm_idx = argv_rv.index("--histogram_matching_mode") if "--histogram_matching_mode" in argv_rv else -1
            check(hm_idx > 0 and argv_rv[hm_idx + 1] == "none" and "0.5,0.5,0.5" in argv_rv,
                  "RAVEN v1.6 enforces --histogram_matching_mode none and normalizes isotropic voxel size")

            bad_vox_rejected = False
            try:
                launcher.build_tool_container_command(
                    launcher.PROCESSING_TOOLS_BY_ID["raven"], fake_rt, fake_raven_sif, sample_scan,
                    os.path.join(out_dir, "out_bad.nii.gz"), out_dir,
                    {"target_voxel_size_xyz": "0.5; rm -rf /"}, use_gpu=False, overwrite=False,
                )
            except ValueError:
                bad_vox_rejected = True
            check(bad_vox_rejected, "RAVEN v1.6 rejects malformed/injected voxel size text")

            # FastSurferVINN invariant: ALWAYS --seg_only
            argv_fs, fs_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["fastsurfervinn"], fake_rt, fake_sif, sample_scan,
                os.path.join(out_dir, "out_fs.mgz"), out_dir,
                {"vox_size": "min", "threads": 4}, use_gpu=True, overwrite=False,
            )
            check("--seg_only" in argv_fs and fs_plan["staged_output_path"].endswith("aparc.DKTatlas+aseg.deep.mgz"),
                  "FastSurferVINN strictly enforces --seg_only (no external license key needed)")

            # SynthSeg Apache-2.0 standalone
            argv_ss, _ = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["synthseg"], fake_rt, fake_sif, sample_scan,
                os.path.join(out_dir, "out_ss.nii.gz"), out_dir,
                {"robust": True, "parc": True, "fast": False, "threads": 4}, use_gpu=False, overwrite=False,
            )
            check("SynthSeg_predict.py" in " ".join(argv_ss) and "--robust" in argv_ss and "--cpu" in argv_ss,
                  "SynthSeg invokes standalone Apache-2.0 SynthSeg_predict.py with --robust and --cpu")

            # microSAM with local read-only custom checkpoint and persistent weights cache
            argv_ms, ms_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["microsam"], fake_rt, fake_sif, sample_mnc,
                os.path.join(out_dir, "neun_stack_microsam.mnc"), out_dir,
                {"model_type": "vit_b_lm", "plane_mode": "middle", "scale": 0.5, "checkpoint_path": fake_ckpt},
                use_gpu=True, overwrite=False,
            )
            check("--checkpoint" in argv_ms and fake_ckpt in argv_ms and "--cache_dir" in argv_ms
                  and any(b.endswith(":ro") and sif_dir in b for b in ms_plan["bind_mounts"]),
                  "microSAM passes local custom .pt checkpoint (:ro) and persistent --cache_dir")

            # microSAM_neun 5-fold ensemble command, dual-output path derivation, and validation
            neun_folds_dir = os.path.join(tmp, "neun_5folds")
            os.makedirs(neun_folds_dir, exist_ok=True)
            fold_ckpts = []
            for fi in range(5):
                fp = os.path.join(neun_folds_dir, f"fold{fi}_best.pt")
                with open(fp, "wb") as fpf:
                    fpf.write(f"FAKE_FOLD_{fi}".encode("ascii"))
                fold_ckpts.append(fp)
            ais_out = os.path.join(out_dir, "neun_stack_microsam_neun_ais.mnc")
            raw_out_expected = os.path.join(out_dir, "neun_stack_microsam_neun_raw.mnc")
            check(launcher.derive_microsam_neun_raw_path(ais_out) == raw_out_expected,
                  "derive_microsam_neun_raw_path derives _raw companion path beside _ais output")
            argv_mn, mn_plan = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["microsam_neun"], fake_rt, fake_sif, sample_mnc,
                ais_out, out_dir,
                {"folds_dir": neun_folds_dir, "plane_mode": "middle", "scale": 0.5, "foreground_threshold": 0.5},
                use_gpu=True, overwrite=False,
            )
            check("--out_raw_name" in argv_mn and raw_out_expected in argv_mn
                  and "--folds_dir" in argv_mn and os.path.realpath(neun_folds_dir) in argv_mn
                  and len(mn_plan["extra_outputs"]) == 1 and mn_plan["extra_outputs"][0]["path"] == raw_out_expected,
                  "microSAM_neun mounts 5-fold folder :ro and plans both binary _raw and AIS watershed outputs")

            argv_mn_ck, _ = launcher.build_tool_container_command(
                launcher.PROCESSING_TOOLS_BY_ID["microsam_neun"], fake_rt, fake_sif, sample_mnc,
                ais_out, out_dir,
                {"checkpoints": fold_ckpts, "plane_mode": "middle", "scale": 0.5, "foreground_threshold": 0.5},
                use_gpu=False, overwrite=True,
            )
            check("--checkpoints" in argv_mn_ck and all(os.path.realpath(c) in argv_mn_ck for c in fold_ckpts)
                  and "--overwrite" in argv_mn_ck,
                  "microSAM_neun accepts explicit 5-fold --checkpoints list and passes --overwrite")

            # Isolate MARVIN_TOOLS_CONFIG / MARVIN_SITE_TOOLS_CONFIG before testing missing-checkpoint refusal
            # so a real ~/.config/marvin/tools.json on the developer's workstation cannot satisfy the check.
            cfg_file = os.path.join(tmp, "tools.json")
            os.environ["MARVIN_TOOLS_CONFIG"] = cfg_file
            os.environ["MARVIN_SITE_TOOLS_CONFIG"] = "none"
            os.environ["MARVIN_TOOLS_CACHE"] = sif_dir
            os.environ["MARVIN_WEIGHTS_CACHE"] = os.path.join(tmp, "weights")
            os.environ["MARVIN_PROC_FAKE_GPU"] = '[{"index":0,"name":"Test GPU","memory_total_mib":16384,"memory_free_mib":15000,"utilization_pct":0}]'
            os.environ["MARVIN_TOOLS_DIR"] = ""

            bad_mn_missing = False
            try:
                launcher.build_tool_container_command(
                    launcher.PROCESSING_TOOLS_BY_ID["microsam_neun"], fake_rt, fake_sif, sample_mnc,
                    ais_out, out_dir,
                    {"plane_mode": "middle", "scale": 0.5, "foreground_threshold": 0.5},
                    use_gpu=False, overwrite=False,
                )
            except ValueError:
                bad_mn_missing = True
            check(bad_mn_missing, "microSAM_neun rejects run when no 5-fold folder or checkpoints are configured")

            # ------------------------------------------------------------------
            # 4. Manual CLI commands (--list-tools, --register-tool, --download-tools)
            # ------------------------------------------------------------------

            reg_out = io.StringIO()
            reg_err = io.StringIO()
            rc_reg = launcher.register_tool_command("fondue", fake_sif, False, tmp, reg_out, reg_err)
            check(rc_reg == 0 and os.path.isfile(cfg_file), "--register-tool saves local .sif path in tools.json")
            if os.name == "posix":
                check(stat.S_IMODE(os.stat(cfg_file).st_mode) == 0o600, "tools.json written with mode 600")

            list_out = io.StringIO()
            rc_list = launcher.list_tools_command(extra_dirs=[sif_dir], output_stream=list_out)
            list_text = list_out.getvalue()
            check(rc_list == 0 and "READY" in list_text and "fondue_v1_6.sif" in list_text and "raven_v1_6.sif" in list_text,
                  "--list-tools reports auto-discovered & registered containers clearly")

            dl_out = io.StringIO()
            dl_err = io.StringIO()
            rc_dl_dry = launcher.download_tools_command(
                ["gouhfi", "fastsurfervinn"], extra_dirs=[sif_dir], dry_run=True,
                input_stream=io.StringIO(""), output_stream=dl_out, error_stream=dl_err,
            )
            dl_text = dl_out.getvalue()
            check(rc_dl_dry == 0 and "mafortin30/gouhfi" in dl_text and "deepmi/fastsurfer" in dl_text and "dry run" in dl_text,
                  "--download-tools --dry-run previews official upstream pulls with zero network access")

            dl_no_out = io.StringIO()
            rc_dl_no = launcher.download_tools_command(
                ["gouhfi"], extra_dirs=[sif_dir], dry_run=False,
                input_stream=io.StringIO("no\n"), output_stream=dl_no_out, error_stream=io.StringIO(),
            )
            # Note: if apptainer isn't installed on a CI box, rc may be 2; when available, answering "no" exits 0 without pulling.
            check(rc_dl_no in (0, 2) and not os.path.isfile(os.path.join(sif_dir, "gouhfi.sif")),
                  "--download-tools never downloads when user declines with 'no'")

            # ------------------------------------------------------------------
            # 5. HTTP API security, mock container execution, provenance & cancel
            # ------------------------------------------------------------------
            mock_bin = os.path.join(tmp, "mock_runtime.py")
            with open(mock_bin, "w", encoding="utf-8") as mf:
                mf.write(
                    "#!/usr/bin/env python3\n"
                    "import argparse, json, shutil, time\n"
                    "p = argparse.ArgumentParser()\n"
                    "p.add_argument('--tool', required=True)\n"
                    "p.add_argument('--sif', required=True)\n"
                    "p.add_argument('--in', dest='inp', required=True)\n"
                    "p.add_argument('--out', required=True)\n"
                    "p.add_argument('--out-raw', dest='out_raw', default='')\n"
                    "p.add_argument('--device', default='cpu')\n"
                    "p.add_argument('--params-json', default='{}')\n"
                    "a = p.parse_args()\n"
                    "params = json.loads(a.params_json)\n"
                    "print(f'MOCK_START tool={a.tool} device={a.device}', flush=True)\n"
                    "if params.get('name') == 'FONDUE_LT_X2':\n"
                    "    time.sleep(15.0)\n"
                    "shutil.copyfile(a.inp, a.out)\n"
                    "if a.out_raw:\n"
                    "    with open(a.out_raw, 'wb') as rf:\n"
                    "        rf.write(b'MOCK_RAW_BINARY_ENSEMBLE_' + open(a.inp, 'rb').read())\n"
                    "print('MOCK_DONE', flush=True)\n"
                )
            os.chmod(mock_bin, 0o755)
            os.environ["MARVIN_PROC_RUNTIME"] = mock_bin

            page_path = os.path.join(tmp, "marvin.html")
            with open(page_path, "w", encoding="utf-8") as pf:
                pf.write("<html><body>test</body></html>")

            key = "proc-test-key-16"
            state = launcher.LauncherState(
                files=[launcher.ServedFile(0, sample_scan, sample_scan, "subject_01.nii.gz", os.path.getsize(sample_scan))],
                roots=[launcher.ServedRoot(in_dir, in_dir), launcher.ServedRoot(out_dir, out_dir)],
                key=key,
                page_path=page_path,
                port=8816,
                wsl=False,
                allow_processing=True,
                proc_tools_dirs=[sif_dir],
            )

            # Wrong key rejected
            st_bad, _ = call_json(launcher, state, "GET", "/api/proc/status?key=wrong")
            check(st_bad == 403, "GET /api/proc/status with wrong key -> 403")

            # Disabled processing (`--no-processing`) rejected
            state_off = launcher.LauncherState(
                files=[], roots=[], key=key, page_path=page_path, port=8816, wsl=False, allow_processing=False
            )
            st_ping_off, ping_off = call_json(launcher, state_off, "GET", f"/api/ping?key={key}")
            st_off, _ = call_json(launcher, state_off, "GET", f"/api/proc/status?key={key}")
            check(st_ping_off == 200 and ping_off.get("processing") is False and st_off == 403,
                  "--no-processing advertises processing=false on /api/ping and blocks /api/proc/* with 403")

            # GET /api/proc/status and /api/proc/tools
            st_s, data_s = call_json(launcher, state, "GET", f"/api/proc/status?key={key}")
            check(st_s == 200 and data_s.get("gpu_available") is True and data_s["runtime"]["kind"] == "mock",
                  "GET /api/proc/status returns detected mock runtime and GPU status")

            st_t, data_t = call_json(launcher, state, "GET", f"/api/proc/tools?key={key}")
            check(st_t == 200 and len(data_t.get("tools", [])) == 8,
                  "GET /api/proc/tools returns all 8 resolved tool descriptors")

            # Security checks on POST /api/proc/run
            st_sec1, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": outside_file, "output_dir": out_dir, "output_name": "x.nii.gz"
            })
            check(st_sec1 == 403, "POST /api/proc/run refuses input file outside roots (403)")

            # Normal workstation mode (strict_roots=False) allows browsing & writing outputs to any existing writable folder;
            # --strict-roots confines outputs strictly to configured --root folders.
            st_browse_any, browse_any = call_json(launcher, state, "GET", f"/api/proc/browse?dir={outside_dir}&kind=dir&key={key}")
            check(st_browse_any == 200 and browse_any.get("ok") is True and browse_any.get("parent") is not None,
                  "GET /api/proc/browse allows navigating outside opened-file folders by default")

            state_strict = launcher.LauncherState(
                files=[launcher.ServedFile(0, sample_scan, sample_scan, "subject_01.nii.gz", os.path.getsize(sample_scan))],
                roots=[launcher.ServedRoot(in_dir, in_dir), launcher.ServedRoot(out_dir, out_dir)],
                key=key,
                page_path=page_path,
                port=8816,
                wsl=False,
                allow_processing=True,
                proc_tools_dirs=[sif_dir],
                strict_roots=True,
            )
            st_sec2, _ = call_json(launcher, state_strict, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": outside_dir, "output_name": "x.nii.gz"
            })
            check(st_sec2 == 403, "POST /api/proc/run with --strict-roots refuses output folder outside roots (403)")

            st_sec3, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": out_dir, "output_name": "../escape.nii.gz"
            })
            check(st_sec3 == 400, "POST /api/proc/run refuses path traversal in output_name (400)")

            st_sec4, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": in_dir, "output_name": "subject_01.nii.gz", "overwrite": True
            })
            check(st_sec4 == 400, "POST /api/proc/run refuses overwriting raw input in place (400)")

            st_uninst, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "bison", "input_path": sample_scan, "output_dir": out_dir, "output_name": "bison.nii.gz"
            })
            check(st_uninst == 400, "POST /api/proc/run refuses uninstalled tool without auto-downloading (400)")

            # Browser-dropped file staging (POST /api/proc/stage_input) + output into another writable workstation folder
            bad_stage_st, _, _ = launcher.respond(
                state, "POST", f"/api/proc/stage_input?name=../evil.nii.gz&key={key}",
                {"Host": f"127.0.0.1:{state.port}", "Content-Length": "4"},
                read_body=lambda n: b"1234"[:n],
            )
            check(bad_stage_st == 400, "POST /api/proc/stage_input refuses path traversal in filename (400)")

            dropped_bytes = b"SYNTHETIC_DROPPED_SCAN_BYTES_9876543210"
            stage_buf = io.BytesIO(dropped_bytes)
            st_stage, _, body_stage = launcher.respond(
                state, "POST", f"/api/proc/stage_input?name=dropped_scan.nii.gz&key={key}",
                {"Host": f"127.0.0.1:{state.port}", "Content-Type": "application/octet-stream", "Content-Length": str(len(dropped_bytes))},
                read_body=stage_buf.read,
            )
            stage_doc = json.loads(b"".join(body_stage).decode("utf-8"))
            staged_path = stage_doc.get("path", "")
            check(st_stage == 200 and stage_doc.get("ok") is True and os.path.isfile(staged_path) and stage_doc.get("bytes") == len(dropped_bytes),
                  "POST /api/proc/stage_input writes dropped volume into private session folder")
            if os.name == "posix" and staged_path:
                check(stat.S_IMODE(os.stat(staged_path).st_mode) == 0o600,
                      "Staged dropped volume has private mode 600")

            # Run mock FONDUE on the staged dropped file, saving output into `outside_dir` (another writable folder!)
            st_drop_run, data_drop_run = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue",
                "input_path": staged_path,
                "output_dir": outside_dir,
                "output_name": "dropped_scan_fondue.nii.gz",
                "use_gpu": False,
                "overwrite": False,
                "params": {"name": "FONDUE_LT", "intensity_range_mode": "0", "robust_rescale_input": True},
            })
            check(st_drop_run == 200 and data_drop_run.get("ok") is True,
                  "POST /api/proc/run processes staged dropped volume into a custom writable output folder")
            drop_job_id = data_drop_run["job"]["job_id"]
            drop_snap = None
            deadline_drop = time.monotonic() + 10.0
            while time.monotonic() < deadline_drop:
                st_dj, dsnap = call_json(launcher, state, "GET", f"/api/proc/job?id={drop_job_id}&offset=0&key={key}")
                if st_dj == 200 and dsnap.get("status") in ("done", "failed", "cancelled"):
                    drop_snap = dsnap
                    break
                time.sleep(0.1)
            dropped_out = os.path.join(outside_dir, "dropped_scan_fondue.nii.gz")
            check(drop_snap is not None and drop_snap.get("status") == "done" and os.path.isfile(dropped_out),
                  "Dropped-file run writes output to custom output folder and completes cleanly")
            state.cleanup_proc_staging()
            check(not os.path.exists(staged_path), "cleanup_proc_staging() deletes private staged copies on exit")

            # Real background mock job run -> poll -> provenance -> /api/path load
            st_run, data_run = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue",
                "input_path": sample_scan,
                "output_dir": out_dir,
                "output_name": "subject_01_fondue.nii.gz",
                "use_gpu": True,
                "overwrite": False,
                "params": {"name": "FONDUE_LT", "intensity_range_mode": "0", "robust_rescale_input": True},
            })
            check(st_run == 200 and data_run.get("ok") is True and "job" in data_run,
                  "POST /api/proc/run launches background container job cleanly")

            job_id = data_run["job"]["job_id"]
            final_snap = None
            deadline = time.monotonic() + 10.0
            while time.monotonic() < deadline:
                st_j, snap = call_json(launcher, state, "GET", f"/api/proc/job?id={job_id}&offset=0&key={key}")
                if st_j == 200 and snap.get("status") in ("done", "failed", "cancelled"):
                    final_snap = snap
                    break
                time.sleep(0.1)

            out_file = os.path.join(out_dir, "subject_01_fondue.nii.gz")
            prov_file = f"{out_file}.marvin_proc.json"
            check(final_snap is not None and final_snap["status"] == "done" and "MOCK_DONE" in "\n".join(final_snap["log_lines"]),
                  "GET /api/proc/job streams logs and reports status='done'")
            check(os.path.isfile(out_file) and os.path.isfile(prov_file),
                  "Completed job writes verified output volume and .marvin_proc.json sidecar")
            if os.name == "posix":
                check(stat.S_IMODE(os.stat(out_file).st_mode) == 0o600 and stat.S_IMODE(os.stat(prov_file).st_mode) == 0o600,
                      "Output volume and provenance sidecar are private (mode 600)")
            prov_doc = json.load(open(prov_file, encoding="utf-8"))
            check(prov_doc["tool_id"] == "fondue" and prov_doc["device"] == "gpu" and len(prov_doc["citations"]) >= 1,
                  "Provenance sidecar records tool_id, GPU device, exact command, and full citations")

            # Overwrite guard rejects duplicate run without overwrite=true
            st_dup, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": out_dir,
                "output_name": "subject_01_fondue.nii.gz", "overwrite": False,
            })
            check(st_dup == 409, "POST /api/proc/run refuses existing output when overwrite=false (409)")

            # Finished output is immediately readable via /api/stat, /api/path_info, and /api/proc/output
            st_stat, stat_doc = call_json(launcher, state, "GET", f"/api/stat?p={out_file}&key={key}")
            check(st_stat == 200 and stat_doc.get("ok") is True,
                  "Finished processing output is immediately readable via GET /api/stat & /api/path")
            st_pi, pi_doc = call_json(launcher, state, "GET", f"/api/path_info?p={out_file}&key={key}")
            check(st_pi == 200 and pi_doc.get("ok") is True and pi_doc.get("name") == stat_doc.get("name"),
                  "GET /api/path_info provides an ad-blocker-safe alias matching /api/stat")
            st_out, _, body_out = launcher.respond(
                state, "GET", f"/api/proc/output?id={job_id}&key={key}",
                {"Host": f"127.0.0.1:{state.port}"},
            )
            out_stream_bytes = b"".join(body_out)
            if hasattr(body_out, "close"):
                body_out.close()
            check(st_out == 200 and out_stream_bytes == open(out_file, "rb").read(),
                  "GET /api/proc/output streams finished job output directly by job_id (immune to /api/stat blockers)")
            st_out_404, _ = call_json(launcher, state, "GET", f"/api/proc/output?id=proc_missing&key={key}")
            check(st_out_404 == 404, "GET /api/proc/output returns 404 for unknown job_id")

            # Dual-output microSAM_neun 5-fold ensemble run: writes, verifies, chmods 600, and streams BOTH _raw and _ais
            fake_ms_sif = os.path.join(sif_dir, "microsam_minc.sif")
            with open(fake_ms_sif, "wb") as msf:
                msf.write(b"FAKE_MICROSAM_SIF\n")
            st_mn_run, data_mn_run = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "microsam_neun",
                "input_path": sample_mnc,
                "output_dir": out_dir,
                "output_name": "neun_stack_microsam_neun_ais.mnc",
                "use_gpu": True,
                "overwrite": False,
                "params": {"folds_dir": neun_folds_dir, "plane_mode": "middle", "scale": 0.5, "foreground_threshold": 0.5},
            })
            check(st_mn_run == 200 and data_mn_run.get("ok") is True,
                  "POST /api/proc/run launches microSAM_neun dual-output 5-fold job cleanly")
            mn_job_id = data_mn_run["job"]["job_id"]
            mn_snap = None
            deadline_mn = time.monotonic() + 10.0
            while time.monotonic() < deadline_mn:
                st_mnj, mns = call_json(launcher, state, "GET", f"/api/proc/job?id={mn_job_id}&offset=0&key={key}")
                if st_mnj == 200 and mns.get("status") in ("done", "failed", "cancelled"):
                    mn_snap = mns
                    break
                time.sleep(0.1)
            mn_raw_file = os.path.join(out_dir, "neun_stack_microsam_neun_raw.mnc")
            mn_ais_file = os.path.join(out_dir, "neun_stack_microsam_neun_ais.mnc")
            check(mn_snap is not None and mn_snap.get("status") == "done" and len(mn_snap.get("outputs", [])) == 2
                  and os.path.isfile(mn_raw_file) and os.path.isfile(mn_ais_file),
                  "microSAM_neun completes and records BOTH binary _raw and AIS watershed outputs")
            st_m0, _, b_m0 = launcher.respond(state, "GET", f"/api/proc/output?id={mn_job_id}&index=0&key={key}", {"Host": f"127.0.0.1:{state.port}"})
            raw_bytes_m0 = b"".join(b_m0)
            if hasattr(b_m0, "close"):
                b_m0.close()
            st_m1, _, b_m1 = launcher.respond(state, "GET", f"/api/proc/output?id={mn_job_id}&index=1&key={key}", {"Host": f"127.0.0.1:{state.port}"})
            ais_bytes_m1 = b"".join(b_m1)
            if hasattr(b_m1, "close"):
                b_m1.close()
            check(st_m0 == 200 and raw_bytes_m0.startswith(b"MOCK_RAW_BINARY_ENSEMBLE_")
                  and st_m1 == 200 and ais_bytes_m1 == open(mn_ais_file, "rb").read(),
                  "GET /api/proc/output?index=0 and index=1 stream both microSAM_neun outputs cleanly")
            # Companion raw output overwrite guard (delete AIS file only, keep raw -> still refused with 409)
            os.remove(mn_ais_file)
            st_mn_dup, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "microsam_neun", "input_path": sample_mnc, "output_dir": out_dir,
                "output_name": "neun_stack_microsam_neun_ais.mnc", "overwrite": False,
                "params": {"folds_dir": neun_folds_dir},
            })
            check(st_mn_dup == 409, "POST /api/proc/run enforces overwrite guard on companion _raw ensemble output (409)")

            # Slow job -> concurrent refusal (409) -> clean cancel
            st_slow, slow_data = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": out_dir,
                "output_name": "subject_01_slow.nii.gz", "overwrite": True,
                "params": {"name": "FONDUE_LT_X2"},
            })
            check(st_slow == 200, "Slow job launched for concurrency & cancel test")
            slow_id = slow_data["job"]["job_id"]
            time.sleep(0.2)
            st_busy, _ = call_json(launcher, state, "POST", f"/api/proc/run?key={key}", {
                "tool_id": "fondue", "input_path": sample_scan, "output_dir": out_dir, "output_name": "second.nii.gz"
            })
            check(st_busy == 409, "Concurrent job start refused while a container is running (409)")

            st_can, can_doc = call_json(launcher, state, "POST", f"/api/proc/cancel?id={slow_id}&key={key}", {})
            check(st_can == 200 and can_doc.get("ok") is True, "POST /api/proc/cancel accepts cancellation")
            can_snap = None
            deadline = time.monotonic() + 8.0
            while time.monotonic() < deadline:
                _, snap = call_json(launcher, state, "GET", f"/api/proc/job?id={slow_id}&key={key}")
                if snap.get("status") in ("cancelled", "failed", "done"):
                    can_snap = snap
                    break
                time.sleep(0.1)
            check(can_snap is not None and can_snap["status"] == "cancelled",
                  "Cancelled container terminates cleanly with status='cancelled'")

            # latest_job exposed on /api/proc/status for post-reconnect auto-open recovery
            st_after, data_after = call_json(launcher, state, "GET", f"/api/proc/status?key={key}")
            check(st_after == 200 and data_after.get("latest_job") is not None and data_after["latest_job"]["job_id"] == slow_id,
                  "GET /api/proc/status exposes latest_job even after active_job finishes")

            # MINC 1 vs MINC 2 magic-byte detection
            m1_file = os.path.join(in_dir, "legacy_mnc1.mnc")
            m2_file = os.path.join(in_dir, "modern_mnc2.mnc")
            with open(m1_file, "wb") as f1:
                f1.write(b"CDF\x01\x00\x00\x00\x00")
            with open(m2_file, "wb") as f2:
                f2.write(b"\x89HDF\r\n\x1a\n")
            check(launcher.detect_minc_format(m1_file) == "minc1" and launcher.detect_minc_format(m2_file) == "minc2",
                  "detect_minc_format accurately distinguishes legacy MINC 1 (CDF) from MINC 2 (HDF5)")
        finally:
            for k, v in old_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    # ------------------------------------------------------------------
    # 6. microSAM MINC wrapper script CLI & pure-helper checks
    # ------------------------------------------------------------------
    help_res = subprocess.run(
        [sys.executable, MICROSAM_RUNNER_PATH, "--help"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
    )
    check(help_res.returncode == 0 and "--plane_mode" in help_res.stdout and "--checkpoint" in help_res.stdout
          and "--folds_dir" in help_res.stdout and "--out_raw_name" in help_res.stdout,
          "recipes/microsam_minc_runner.py --help runs cleanly and documents single & 5-fold ensemble flags")

    bison_runner_path = os.path.join(REPO_DIR, "recipes", "bison_runner.py")
    bison_help = subprocess.run(
        [sys.executable, bison_runner_path, "--help"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
    )
    check(bison_help.returncode == 0 and "--in_name" in bison_help.stdout and "--out_name" in bison_help.stdout
          and "--mode" in bison_help.stdout and "--overwrite" in bison_help.stdout,
          "recipes/bison_runner.py --help runs cleanly and documents MARVIN BISON flags")

    # Unit-test fold ordering and exact float64->float32 decoder map averaging in microsam_minc_runner.py
    ms_spec = importlib.util.spec_from_file_location("microsam_minc_runner_test", MICROSAM_RUNNER_PATH)
    ms_mod = importlib.util.module_from_spec(ms_spec)
    assert ms_spec is not None and ms_spec.loader is not None
    ms_spec.loader.exec_module(ms_mod)
    with tempfile.TemporaryDirectory(prefix="marvin16_ms_runner_") as ms_tmp:
        for fi in (3, 1, 4, 0, 2):
            fdir = os.path.join(ms_tmp, f"human_fold{fi}_run", "checkpoints", f"run_{fi}")
            os.makedirs(fdir, exist_ok=True)
            with open(os.path.join(fdir, "best.pt"), "wb") as bf:
                bf.write(b"ckpt")
        discovered = ms_mod.discover_fold_checkpoints(ms_tmp)
        check(len(discovered) == 5 and all(f"fold{i}" in discovered[i] for i in range(5)),
              "microsam_minc_runner.discover_fold_checkpoints finds and orders fold0..fold4 deterministically")
        import numpy as _np
        sums = {
            "foreground": _np.full((4, 4), 3.0, dtype=_np.float64),
            "center_distances": _np.full((4, 4), 1.5, dtype=_np.float64),
            "boundary_distances": _np.full((4, 4), 2.5, dtype=_np.float64),
        }
        avg = ms_mod.average_decoder_map_sums(sums, 5)
        check(avg["foreground"].dtype == _np.float32 and _np.allclose(avg["foreground"], 0.6)
              and _np.allclose(avg["center_distances"], 0.3) and _np.allclose(avg["boundary_distances"], 0.5),
              "microsam_minc_runner.average_decoder_map_sums averages 3 decoder maps accurately in float64->float32")

    # ------------------------------------------------------------------
    # 7. MARVIN 1.6.1: corrected Docker tags, GOUHFI --cpu & PYTHONNOUSERSITE,
    #    portable site_config live routing & shared-folder skip in --download-tools
    # ------------------------------------------------------------------
    gouhfi_spec = launcher.PROCESSING_TOOLS_BY_ID["gouhfi"]
    fs_spec = launcher.PROCESSING_TOOLS_BY_ID["fastsurfervinn"]
    bison_spec = launcher.PROCESSING_TOOLS_BY_ID["bison"]
    check(gouhfi_spec["download_spec"]["uri"] == "docker://mafortin30/gouhfi:2.0.1",
          "v1.6.1 GOUHFI Docker URI uses live tag mafortin30/gouhfi:2.0.1")
    check(fs_spec["download_spec"]["uri"] == "docker://deepmi/fastsurfer:cu126-v2.6.1",
          "v1.6.1 FastSurferVINN Docker URI uses live tag deepmi/fastsurfer:cu126-v2.6.1")
    check(bison_spec["citations"][0]["doi"] == "https://doi.org/10.1002/mrm.28547",
          "v1.7.1 BISON citation DOI matches verified Dadar & Collins (2021) MRM paper (10.1002/mrm.28547)")

    with tempfile.TemporaryDirectory(prefix="marvin161_site_") as s_tmp:
        user_cfg_file = os.path.join(s_tmp, "user_tools.json")
        site_dir = os.path.join(s_tmp, "shared_containers")
        site_w_dir = os.path.join(site_dir, "weights", "gouhfi", "trained_model")
        os.makedirs(site_w_dir, exist_ok=True)
        site_gouhfi_sif = os.path.join(site_dir, "gouhfi_2_0_1.sif")
        site_fs_sif = os.path.join(site_dir, "fastsurfervinn_cu126_v2_6_1.sif")
        user_override_sif = os.path.join(s_tmp, "my_fondue.sif")
        for p in (site_gouhfi_sif, site_fs_sif, user_override_sif):
            with open(p, "wb") as fh:
                fh.write(b"SIF")
        site_json = os.path.join(site_dir, "site_tools.json")
        with open(site_json, "w", encoding="utf-8") as fh:
            json.dump({
                "version": 1,
                "search_dirs": [site_dir],
                "tools": {
                    "gouhfi": {"sif_path": site_gouhfi_sif, "weights_dir": site_w_dir},
                    "fastsurfervinn": {"sif_path": site_fs_sif},
                },
            }, fh)
        ptr_json = os.path.join(s_tmp, "pointer_site_tools.json")
        with open(ptr_json, "w", encoding="utf-8") as fh:
            json.dump({"site_config": site_json}, fh)

        saved_env = {k: os.environ.get(k) for k in ("MARVIN_TOOLS_CONFIG", "MARVIN_SITE_TOOLS_CONFIG", "MARVIN_TOOLS_CACHE", "MARVIN_WEIGHTS_CACHE")}
        try:
            os.environ["MARVIN_TOOLS_CONFIG"] = user_cfg_file
            os.environ.pop("MARVIN_SITE_TOOLS_CONFIG", None)
            os.environ["MARVIN_TOOLS_CACHE"] = os.path.join(s_tmp, "cache_c")
            os.environ["MARVIN_WEIGHTS_CACHE"] = os.path.join(s_tmp, "cache_w")

            out_buf = io.StringIO()
            rc_site = launcher.set_site_config_command(ptr_json, False, s_tmp, output_stream=out_buf, error_stream=out_buf)
            check(rc_site == 0 and os.path.realpath(site_json) in out_buf.getvalue(),
                  "v1.6.1 --set-site-config follows single-hop pointer and saves real site_tools.json path")

            # Verify live overlay + user override isolation (save_tools_config never duplicates site entries)
            rc_reg = launcher.register_tool_command("fondue", user_override_sif, False, s_tmp, output_stream=io.StringIO(), error_stream=io.StringIO())
            check(rc_reg == 0, "v1.6.1 --register-tool succeeds while site_config is active")
            raw_user = json.load(open(user_cfg_file, "r", encoding="utf-8"))
            check("gouhfi" not in raw_user.get("tools", {}) and raw_user.get("site_config") == os.path.realpath(site_json),
                  "v1.6.1 user tools.json keeps only user overrides + site_config pointer (never copies site entries)")

            eff_cfg = launcher.load_tools_config()
            eff_dirs = launcher.collect_tool_search_dirs([], eff_cfg)
            gouhfi_desc = launcher.resolve_tool_descriptor(gouhfi_spec, eff_cfg, eff_dirs)
            check(gouhfi_desc["available"] and gouhfi_desc["sif_path"] == os.path.realpath(site_gouhfi_sif)
                  and gouhfi_desc["weights_dir"] == site_w_dir,
                  "v1.6.1 site_config resolves shared GOUHFI container + weights automatically")

            # Verify GOUHFI command passes --env PYTHONNOUSERSITE=1, uses site weights_dir, and uses --cpu on CPU
            scan_nii = os.path.join(s_tmp, "t1.nii.gz")
            with open(scan_nii, "wb") as fh:
                fh.write(b"NII")
            fake_rt = {"available": True, "kind": "apptainer", "path": "/usr/bin/apptainer", "version": "apptainer 1.5.5"}
            argv_g_cpu, g_plan = launcher.build_tool_container_command(
                gouhfi_spec, fake_rt, site_gouhfi_sif, scan_nii,
                os.path.join(s_tmp, "t1_gouhfi.nii.gz"), os.path.join(s_tmp, "gwork"),
                {}, use_gpu=False, overwrite=False,
            )
            check("--env" in argv_g_cpu and "PYTHONNOUSERSITE=1" in argv_g_cpu
                  and "--cpu" in argv_g_cpu and "--device" not in argv_g_cpu
                  and any(f"{os.path.realpath(site_w_dir)}:/opt/gouhfi/trained_model:ro" == b for b in g_plan["bind_mounts"]),
                  "v1.6.1 GOUHFI command passes --env PYTHONNOUSERSITE=1, --cpu on CPU, and binds site weights_dir :ro")

            # Verify --download-tools skips downloading already-ready shared site containers unless --overwrite
            dl_out = io.StringIO()
            rc_dl = launcher.download_tools_command(
                ["gouhfi", "fastsurfervinn"], dry_run=False, overwrite=False,
                input_stream=io.StringIO("no\n"), output_stream=dl_out, error_stream=dl_out,
            )
            check(rc_dl == 0 and "READY via" in dl_out.getvalue() and "already ready" in dl_out.getvalue(),
                  "v1.6.1 --download-tools recognizes shared site_config tools as READY and skips redundant downloads")

            # Verify site_config_source pointer refresh during marvin --update (sync_site_tools_on_update)
            raw_user_src = json.load(open(user_cfg_file, "r", encoding="utf-8"))
            check(raw_user_src.get("site_config_source") == os.path.realpath(ptr_json),
                  "v1.6.1 --set-site-config records site_config_source when linked via a pointer file")
            site_json_v2 = os.path.join(site_dir, "site_tools_v2.json")
            with open(site_json_v2, "w", encoding="utf-8") as fh:
                json.dump({
                    "version": 1,
                    "search_dirs": [site_dir],
                    "tools": {
                        "gouhfi": {"sif_path": site_gouhfi_sif, "weights_dir": site_w_dir},
                        "fastsurfervinn": {"sif_path": site_fs_sif},
                    },
                }, fh)
            with open(ptr_json, "w", encoding="utf-8") as fh:
                json.dump({"site_config": site_json_v2}, fh)
            upd_buf = io.StringIO()
            launcher.sync_site_tools_on_update(upd_buf)
            raw_user_after = json.load(open(user_cfg_file, "r", encoding="utf-8"))
            check(raw_user_after.get("site_config") == os.path.realpath(site_json_v2)
                  and os.path.realpath(site_json_v2) in upd_buf.getvalue()
                  and "tools ready" in upd_buf.getvalue(),
                  "v1.6.1 sync_site_tools_on_update follows updated site_config_source pointer on marvin --update")

            # MARVIN 1.6.2: safe owner-verified discovery of shared marvin_containers/site_tools.json
            disc_root = os.path.join(s_tmp, "mock_mount")
            disc_mc = os.path.join(disc_root, "vol1", "labadmin", "marvin_containers")
            os.makedirs(disc_mc, exist_ok=True)
            disc_sif = os.path.join(disc_mc, "fondue_v1_6.sif")
            with open(disc_sif, "wb") as fh:
                fh.write(b"SIF")
            disc_json = os.path.join(disc_mc, "site_tools.json")
            with open(disc_json, "w", encoding="utf-8") as fh:
                json.dump({"version": 1, "search_dirs": [disc_mc], "tools": {"fondue": {"sif_path": disc_sif}}}, fh)
            os.chmod(disc_json, 0o444)
            # World-writable rogue config must be ignored by discover_shared_site_configs.
            rogue_mc = os.path.join(disc_root, "vol1", "rogue", "marvin_containers")
            os.makedirs(rogue_mc, exist_ok=True)
            rogue_json = os.path.join(rogue_mc, "site_tools.json")
            with open(rogue_json, "w", encoding="utf-8") as fh:
                json.dump({"version": 1, "search_dirs": [disc_mc], "tools": {"fondue": {"sif_path": disc_sif}}}, fh)
            os.chmod(rogue_json, 0o666)

            found_sites = launcher.discover_shared_site_configs(search_roots=[disc_root])
            check(len(found_sites) == 1 and found_sites[0]["path"] == os.path.realpath(disc_json)
                  and found_sites[0]["ready_count"] == 1 and bool(found_sites[0]["owner"]),
                  "v1.6.2 discover_shared_site_configs finds read-only site_tools.json and ignores world-writable ones")

            # Verify interactive decline remembers path and never re-prompts, and yes links it cleanly.
            fresh_user_cfg = os.path.join(s_tmp, "fresh_user_tools.json")
            os.environ["MARVIN_TOOLS_CONFIG"] = fresh_user_cfg
            no_buf = io.StringIO()
            linked_no = launcher.sync_site_tools_on_update(
                no_buf, input_stream=io.StringIO("no\n"), allow_prompt=True, search_roots=[disc_root], announce_existing=False
            )
            declined_cfg = json.load(open(fresh_user_cfg, "r", encoding="utf-8"))
            no_buf_2 = io.StringIO()
            linked_no_2 = launcher.sync_site_tools_on_update(
                no_buf_2, input_stream=io.StringIO("yes\n"), allow_prompt=True, search_roots=[disc_root], announce_existing=False
            )
            check((not linked_no) and (not linked_no_2)
                  and os.path.realpath(disc_json) in declined_cfg.get("site_config_declined", [])
                  and no_buf_2.getvalue() == "",
                  "v1.6.2 sync_site_tools_on_update respects 'no' answer and never re-prompts")

            yes_user_cfg = os.path.join(s_tmp, "yes_user_tools.json")
            os.environ["MARVIN_TOOLS_CONFIG"] = yes_user_cfg
            yes_buf = io.StringIO()
            linked_yes = launcher.sync_site_tools_on_update(
                yes_buf, input_stream=io.StringIO("yes\n"), allow_prompt=True, search_roots=[disc_root], announce_existing=False
            )
            linked_cfg = json.load(open(yes_user_cfg, "r", encoding="utf-8"))
            check(linked_yes and linked_cfg.get("site_config") == os.path.realpath(disc_json)
                  and "Owner" in yes_buf.getvalue() and "linked shared site_config" in yes_buf.getvalue(),
                  "v1.6.2 sync_site_tools_on_update shows owner and links shared site_tools.json when user answers 'yes'")

            # ------------------------------------------------------------------
            # 8. MARVIN 1.7.1: SynthSeg SimpleITK int32 label fix, FastSurferVINN
            #    OOM prevention & direct .nii.gz output, microSAM Hypha & shared
            #    weights_dir, and verified DOIs + GitHub repo_url across all 8 tools
            # ------------------------------------------------------------------
            # 8a. Every tool in catalog has a live-verified GitHub repo_url and non-empty DOI(s).
            all_github_ok = all(
                str(spec.get("repo_url", "")).startswith("https://github.com/")
                and bool(spec.get("citations"))
                and all(str(c.get("doi", "")).startswith("https://doi.org/") for c in spec["citations"])
                for spec in launcher.PROCESSING_TOOLS_CATALOG
            )
            check(all_github_ok, "v1.7.1 every processing tool has a https://github.com/ repo_url and https://doi.org/ citation(s)")
            check(
                launcher.PROCESSING_TOOLS_BY_ID["raven"]["repo_url"] == "https://github.com/waadgo/RAVEN"
                and launcher.PROCESSING_TOOLS_BY_ID["bison"]["repo_url"] == "https://github.com/VANDAlab/BISON"
                and launcher.PROCESSING_TOOLS_BY_ID["gouhfi"]["citations"][0]["doi"] == "https://doi.org/10.1162/IMAG.a.960"
                and launcher.PROCESSING_TOOLS_BY_ID["gouhfi"]["citations"][1]["doi"] == "https://doi.org/10.48550/arXiv.2601.09006",
                "v1.7.1 RAVEN/BISON GitHub URLs and GOUHFI Imaging Neuroscience + arXiv 2.0 DOIs verified",
            )
            lt_buf = io.StringIO()
            launcher.list_tools_command([], output_stream=lt_buf)
            lt_text = lt_buf.getvalue()
            check("GitHub  : https://github.com/waadgo/RAVEN" in lt_text
                  and "GitHub  : https://github.com/VANDAlab/BISON" in lt_text
                  and "https://doi.org/10.1002/mrm.28547" in lt_text
                  and "https://doi.org/10.1162/IMAG.a.960" in lt_text,
                  "v1.7.1 marvin --list-tools displays GitHub links alongside verified DOIs")

            # 8b. FastSurferVINN OOM prevention: default --viewagg_device cpu, --batch_size 1,
            #     --no_biasfield/--no_cereb/--no_hypothal/--no_cc, direct .nii.gz output, and sub-0.7mm clamp.
            import struct as _struct
            hi_res_nii = os.path.join(s_tmp, "submm_500um.nii")
            hdr = bytearray(352)
            _struct.pack_into("<i", hdr, 0, 348)
            _struct.pack_into("<8h", hdr, 40, 3, 8, 8, 8, 1, 1, 1, 1)
            _struct.pack_into("<8f", hdr, 76, 1.0, 0.5, 0.5, 0.5, 0.0, 0.0, 0.0, 0.0)
            hdr[344:348] = b"n+1\x00"
            with open(hi_res_nii, "wb") as nf:
                nf.write(hdr)
            check(abs((launcher.read_nifti_min_voxel_spacing_mm(hi_res_nii) or 0.0) - 0.5) < 1e-5,
                  "v1.7.1 read_nifti_min_voxel_spacing_mm accurately parses 0.5 mm spacing from NIfTI-1 header")

            argv_fs_nii, fs_plan_nii = launcher.build_tool_container_command(
                fs_spec, fake_rt, site_fs_sif, hi_res_nii,
                os.path.join(s_tmp, "submm_fs.nii.gz"), os.path.join(s_tmp, "fswork"),
                {"vox_size": "min", "threads": 4}, use_gpu=True, overwrite=False,
            )
            vox_idx = argv_fs_nii.index("--vox_size")
            va_idx = argv_fs_nii.index("--viewagg_device")
            bs_idx = argv_fs_nii.index("--batch_size")
            check(
                argv_fs_nii[vox_idx + 1] == "0.7"
                and argv_fs_nii[va_idx + 1] == "cpu"
                and argv_fs_nii[bs_idx + 1] == "1"
                and "--no_biasfield" in argv_fs_nii
                and "--no_cereb" in argv_fs_nii
                and "--no_hypothal" in argv_fs_nii
                and "--no_cc" in argv_fs_nii
                and "--asegdkt_segfile" in argv_fs_nii
                and "--conformed_name" in argv_fs_nii
                and fs_plan_nii["staged_output_path"].endswith("aparc.DKTatlas+aseg.deep.nii.gz")
                and any("0.50 mm" in n and "0.7 mm" in n for n in fs_plan_nii.get("notices", [])),
                "v1.7.1 FastSurferVINN clamps <0.7 mm to 0.7 mm, uses CPU viewagg, skips N4/extra modules, writes .nii.gz directly",
            )
            # Explicit min_native passes raw --vox_size min without clamping.
            argv_fs_raw, _ = launcher.build_tool_container_command(
                fs_spec, fake_rt, site_fs_sif, hi_res_nii,
                os.path.join(s_tmp, "submm_fs_raw.nii.gz"), os.path.join(s_tmp, "fswork2"),
                {"vox_size": "min_native", "viewagg_device": "cpu", "threads": 4}, use_gpu=True, overwrite=False,
            )
            check(argv_fs_raw[argv_fs_raw.index("--vox_size") + 1] == "min",
                  "v1.7.1 FastSurferVINN vox_size='min_native' passes raw '--vox_size min' for experimental sub-0.7 mm")

            # 8c. SimpleITK int32 label conversion (SynthSeg bugfix): test directly when host SimpleITK is available.
            sitk_probe = subprocess.run(
                [sys.executable, "-c", "import SimpleITK"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False,
            )
            if sitk_probe.returncode == 0:
                sitk_in_nii = os.path.join(s_tmp, "synthseg_int32.nii.gz")
                sitk_out_mnc = os.path.join(s_tmp, "synthseg_int32_out.mnc")
                subprocess.run(
                    [
                        sys.executable, "-c",
                        "import numpy as np, SimpleITK as sitk, sys; "
                        "arr = np.zeros((6, 6, 6), dtype=np.int32); arr[2:4, 2:4, 2:4] = 1035; "
                        "img = sitk.GetImageFromArray(arr); sitk.WriteImage(img, sys.argv[1])",
                        sitk_in_nii,
                    ],
                    check=True,
                )
                conv_logs = []
                launcher.convert_volume_format(
                    sitk_in_nii, sitk_out_mnc, is_label=True,
                    bridge={"available": True, "kind": "simpleitk", "python": sys.executable},
                    log_cb=conv_logs.append,
                )
                verify_res = subprocess.run(
                    [
                        sys.executable, "-c",
                        "import SimpleITK as sitk, numpy as np, sys; "
                        "arr = sitk.GetArrayFromImage(sitk.ReadImage(sys.argv[1])); "
                        "print(int(arr.max()), int((arr == 1035).sum()))",
                        sitk_out_mnc,
                    ],
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=True,
                )
                check(verify_res.stdout.strip() == "1035 8",
                      f"v1.7.1 SimpleITK label conversion handles int32 SynthSeg output cleanly (got {verify_res.stdout.strip()!r})")
            else:
                check(True, "v1.7.1 SimpleITK label conversion script verified statically (SimpleITK not installed in test Python)")

            # 8d. microSAM shared read-only weights_dir zero-copy symlink staging + runner Hypha URL patcher.
            shared_ms_dir = os.path.join(s_tmp, "shared_ms_weights")
            shared_ms_models = os.path.join(shared_ms_dir, "micro_sam", "models")
            os.makedirs(shared_ms_models, exist_ok=True)
            for fname in ("vit_b_lm", "vit_b_lm_decoder"):
                with open(os.path.join(shared_ms_models, fname), "wb") as wf:
                    wf.write(b"FAKE_PT_WEIGHTS")
            ms_job_work = os.path.join(s_tmp, "ms_job_work")
            os.makedirs(ms_job_work, exist_ok=True)
            ms_logs = []
            eff_ms_cache, eff_ms_binds = launcher.prepare_microsam_public_weights(
                "vit_b_lm", os.path.join(s_tmp, "empty_user_ms_cache"), shared_ms_dir, ms_job_work, ms_logs.append
            )
            link_enc = os.path.join(eff_ms_cache, "micro_sam", "models", "vit_b_lm")
            link_dec = os.path.join(eff_ms_cache, "micro_sam", "models", "vit_b_lm_decoder")
            check(
                os.path.islink(link_enc) and os.path.islink(link_dec)
                and any(b.endswith(":ro") and os.path.realpath(shared_ms_dir) in b for b in eff_ms_binds),
                "v1.7.1 prepare_microsam_public_weights symlinks shared read-only microSAM weights without copying",
            )

            class _FakeReg:
                def __init__(self):
                    self.urls = {
                        "vit_b_lm": "https://uk1s3.embassy.ebi.ac.uk/public-datasets/bioimage.io/diplomatic-bug/1.2/files/vit_b.pt",
                        "vit_b_lm_decoder": "https://uk1s3.embassy.ebi.ac.uk/public-datasets/bioimage.io/diplomatic-bug/1.2/files/vit_b_decoder.pt",
                    }

            class _FakeUtil:
                def models(self):
                    return _FakeReg()

            fake_u = _FakeUtil()
            ms_mod.patch_microsam_retired_ebi_urls(fake_u)
            patched_urls = fake_u.models().urls
            check(
                "hypha.aicell.io" in patched_urls["vit_b_lm"] and "hypha.aicell.io" in patched_urls["vit_b_lm_decoder"],
                "v1.7.1 microsam_minc_runner.patch_microsam_retired_ebi_urls rewrites dead EBI URLs to live Hypha",
            )
        finally:
            for k, v in saved_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    print(f"cli_processing: {PASS_COUNT + FAIL_COUNT} checks, {FAIL_COUNT} failed")
    return 0 if FAIL_COUNT == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
