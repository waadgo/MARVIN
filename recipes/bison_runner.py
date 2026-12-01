#!/usr/bin/env python3
"""bison_runner.py: MARVIN 1.6.1 thin CLI wrapper around standalone VANDAlab/BISON.

PURPOSE
    Provide a clean, reproducible single-volume CLI entry point (`--in_name`, `--out_name`,
    `--mode`, `--jobs`, `--overwrite`) that invokes the upstream VANDAlab `BISON_L8.py`
    pretrained 8-class brain tissue segmentation pipeline on a single T1-weighted MRI scan
    (`.mnc`, `.mnc.gz`, `.nii`, or `.nii.gz`) and writes the native-space integer label map
    to `--out_name`.

INPUTS
    --in_name FILE     Path to one input structural T1w MRI scan (.mnc, .mnc.gz, .nii, .nii.gz).
    --out_name FILE    Path to the output integer label volume (.mnc, .mnc.gz, .nii, .nii.gz).
    --mode MODE        Classification mode (`t1w` default; `t1w_wmh` accepted for MARVIN UI
                       compatibility and runs the 8-class pretrained T1w BISON model, noting
                       when WMH-only FLAIR weights are not bundled).
    --jobs N           Number of CPU worker threads passed to BISON `-j` (default: 4).
    --no_cuda          Accepted for MARVIN launcher CLI compatibility (BISON runs on CPU).
    --overwrite        Allow replacing an existing `--out_name` file.

OUTPUTS
    Writes the native-grid integer label volume at `--out_name` (matching the requested
    `.mnc`, `.mnc.gz`, `.nii`, or `.nii.gz` format) without modifying the input scan.

DEPENDENCIES
    Python 3.9+, standard library (`argparse`, `gzip`, `os`, `shutil`, `subprocess`, `sys`,
    `tempfile`), MINC Toolkit (`nii2mnc`, `mnc2nii`, `bestlinreg_s2`, `nlfit_s`, `mincnlm`,
    `nu_correct`, `volume_pol`, `mincresample`, `xfmconcat`), and `/opt/bison/BISON_L8.py`
    plus `/opt/bison/Pretrained_Library/` (from https://github.com/VANDAlab/BISON).

ASSUMPTIONS
    - `/opt/bison/BISON_L8.py` and `/opt/bison/Pretrained_Library/` (including `Av_T1.mnc`,
      `Mask.mnc`, `SP_1.mnc..SP_8.mnc`, `T1_Label.pkl`, and `RF0_T1exists_T2_PD_FLAIR.pkl`)
      exist inside the container.
    - Input scan is a 3D T1-weighted structural brain MRI.

EXAMPLE
    python3 /opt/bison/bison_runner.py --in_name t1.mnc --out_name t1_bison.mnc --mode t1w --jobs 4

CITATION & LICENSE
    Dadar M, Collins DL. BISON: Brain tissue segmentation pipeline using T1-weighted magnetic
    resonance images and a random forest classifier. Magnetic Resonance in Medicine.
    2021;85(4):1881-1894. https://doi.org/10.1002/mrm.28502
    Upstream BISON code & models: Copyright (c) 2019-2022 Mahsa Dadar, D. Louis Collins
    (preserved verbatim in `/opt/bison/LICENCE`). This thin wrapper: MIT License.
"""

# `argparse` parses command-line options (`--in_name`, `--out_name`, etc.) and generates `--help`.
import argparse

# `gzip` decompresses `.nii.gz` / `.mnc.gz` inputs and compresses `.nii.gz` / `.mnc.gz` outputs.
import gzip

# `os` provides file path checks, directory creation, and atomic file replacement.
import os

# `shutil` streams files efficiently (`copyfileobj`, `copy2`) and searches `$PATH` (`which`).
import shutil

# `subprocess` executes `BISON_L8.py` and `mnc2nii` directly without a shell (`shell=False`).
import subprocess

# `sys` provides the current Python interpreter path (`sys.executable`), exit codes, and streams.
import sys

# `tempfile` creates an isolated temporary working directory that is removed automatically on exit.
import tempfile


# =====================================================================================================
# SECTION 1. Container paths and helper functions
# =====================================================================================================

# Directory inside the container holding the upstream VANDAlab/BISON repository files.
BISON_HOME = os.environ.get("BISON_HOME", "/opt/bison")

# Path to the upstream 8-class BISON Python script matching the bundled `Pretrained_Library`.
BISON_SCRIPT_PATH = os.path.join(BISON_HOME, "BISON_L8.py")

# Folder containing `Av_T1.mnc`, `Mask.mnc`, `SP_1..8.mnc`, `T1_Label.pkl`, and `RF0_T1exists_T2_PD_FLAIR.pkl`.
BISON_LIBRARY_DIR = os.path.join(BISON_HOME, "Pretrained_Library")


def build_argument_parser() -> argparse.ArgumentParser:
    """Create and return the CLI argument parser for `bison_runner.py`.

    Returns:
        An `argparse.ArgumentParser` configured with MARVIN's standard BISON options.
    """
    # Instantiate the parser with a clear program name and description printed on `--help`.
    parser = argparse.ArgumentParser(
        prog="bison_runner.py",
        description="Run standalone VANDAlab BISON tissue segmentation on one T1w MRI volume.",
    )
    # Required input scan path (`.mnc`, `.mnc.gz`, `.nii`, or `.nii.gz`).
    parser.add_argument("--in_name", required=True, help="Input T1w MRI file (.mnc, .mnc.gz, .nii, or .nii.gz).")
    # Required output segmentation path (format inferred from the output file extension).
    parser.add_argument("--out_name", required=True, help="Output label volume path (.mnc, .mnc.gz, .nii, or .nii.gz).")
    # Classification mode selected in MARVIN's Processing Tools panel (`t1w` default).
    parser.add_argument(
        "--mode",
        default="t1w",
        choices=["t1w", "t1w_wmh"],
        help="BISON mode: `t1w` (8-class pretrained T1w tissue segmentation; `t1w_wmh` runs T1w 8-class).",
    )
    # Number of parallel CPU jobs for scikit-learn's RandomForestClassifier (`-j`).
    parser.add_argument("--jobs", type=int, default=4, help="CPU worker threads for Random Forest inference (default: 4).")
    # Accepted as a no-op flag because MARVIN passes `--no_cuda` when the user chooses CPU mode.
    parser.add_argument("--no_cuda", action="store_true", help="Accepted for launcher compatibility (BISON is CPU-based).")
    # Explicit safety guard so an existing output file is never overwritten silently.
    parser.add_argument("--overwrite", action="store_true", help="Overwrite --out_name if it already exists.")
    # DEBUG CHECK: running `bison_runner.py --help` prints all six arguments above and exits 0.
    return parser


def prepare_uncompressed_input(input_path: str, work_dir: str) -> str:
    """Copy or decompress `input_path` into a clean uncompressed `.mnc` or `.nii` inside `work_dir`.

    Parameters:
        input_path: absolute path to the user's original T1w scan (never modified).
        work_dir:   writable temporary directory for this single BISON run.
    Returns:
        Absolute path to an uncompressed `.mnc` or `.nii` copy inside `work_dir` whose filename
        contains no spaces (upstream `BISON_L8.py` builds shell commands without quoting spaces).
    """
    # Normalize the filename to lower case to inspect its extension cleanly.
    lower_name = input_path.lower()
    # Case 1: gzip-compressed NIfTI (`.nii.gz`) -> decompress to plain `input_t1.nii`.
    if lower_name.endswith(".nii.gz"):
        staged_path = os.path.join(work_dir, "input_t1.nii")
        # Open the compressed input in binary read mode and the destination in binary write mode.
        with gzip.open(input_path, mode="rb") as src_gz, open(staged_path, mode="wb") as dst_raw:
            # Stream bytes without loading the whole volume into RAM at once.
            shutil.copyfileobj(src_gz, dst_raw)
        return staged_path
    # Case 2: uncompressed NIfTI (`.nii`) -> copy to a space-free path `input_t1.nii`.
    if lower_name.endswith(".nii"):
        staged_path = os.path.join(work_dir, "input_t1.nii")
        shutil.copy2(input_path, staged_path)
        return staged_path
    # Case 3: gzip-compressed MINC (`.mnc.gz`) -> decompress to plain `input_t1.mnc`.
    if lower_name.endswith(".mnc.gz"):
        staged_path = os.path.join(work_dir, "input_t1.mnc")
        with gzip.open(input_path, mode="rb") as src_gz, open(staged_path, mode="wb") as dst_raw:
            shutil.copyfileobj(src_gz, dst_raw)
        return staged_path
    # Case 4: uncompressed MINC (`.mnc`) -> copy to a space-free path `input_t1.mnc`.
    if lower_name.endswith(".mnc"):
        staged_path = os.path.join(work_dir, "input_t1.mnc")
        shutil.copy2(input_path, staged_path)
        return staged_path
    # Refuse unrecognized extensions with a clear message before launching BISON.
    raise ValueError(f"Unsupported BISON input format (expected .mnc, .mnc.gz, .nii, or .nii.gz): {input_path}")


def write_final_output(label_mnc_path: str, output_path: str, work_dir: str) -> None:
    """Convert or copy BISON's native-space MINC label file to `output_path` atomically.

    Parameters:
        label_mnc_path: path to `RF0_marvin_sub_Labelr.mnc` (or `_Label.mnc`) written by BISON.
        output_path:    user-requested output file path (`.mnc`, `.mnc.gz`, `.nii`, or `.nii.gz`).
        work_dir:       temporary directory used for intermediate `.nii` conversion if needed.
    """
    # Ensure the destination parent folder exists before writing.
    parent_dir = os.path.dirname(os.path.abspath(output_path))
    os.makedirs(parent_dir, exist_ok=True)
    # Build a unique temporary filename beside `output_path` so `os.replace` is atomic on the same disk.
    tmp_out = os.path.join(parent_dir, f".bison_tmp_{os.getpid()}_{os.path.basename(output_path)}")
    lower_out = output_path.lower()
    try:
        # Case 1: uncompressed MINC output -> copy directly.
        if lower_out.endswith(".mnc"):
            shutil.copy2(label_mnc_path, tmp_out)
        # Case 2: gzipped MINC output -> stream-compress into `tmp_out`.
        elif lower_out.endswith(".mnc.gz"):
            with open(label_mnc_path, mode="rb") as src_fh, gzip.open(tmp_out, mode="wb") as dst_gz:
                shutil.copyfileobj(src_fh, dst_gz)
        # Case 3: NIfTI output (`.nii` or `.nii.gz`) -> convert via `mnc2nii`.
        elif lower_out.endswith(".nii") or lower_out.endswith(".nii.gz"):
            mnc2nii_bin = shutil.which("mnc2nii")
            if not mnc2nii_bin:
                raise RuntimeError("mnc2nii not found on PATH inside container; cannot convert BISON output to NIfTI.")
            # Convert to a plain `.nii` inside `work_dir` first.
            temp_nii = os.path.join(work_dir, "bison_output.nii")
            conv = subprocess.run(
                [mnc2nii_bin, "-quiet", "-short", "-unsigned", label_mnc_path, temp_nii],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                check=False,
            )
            if conv.returncode != 0 or not os.path.isfile(temp_nii):
                raise RuntimeError(f"mnc2nii failed (exit {conv.returncode}): {(conv.stdout or '').strip()}")
            if lower_out.endswith(".nii.gz"):
                with open(temp_nii, mode="rb") as src_fh, gzip.open(tmp_out, mode="wb") as dst_gz:
                    shutil.copyfileobj(src_fh, dst_gz)
            else:
                shutil.copy2(temp_nii, tmp_out)
        else:
            raise ValueError(f"Unsupported BISON output format: {output_path}")
        # Atomically move the completed output into its final path.
        # DEBUG CHECK: `os.path.isfile(output_path)` is True and `os.path.getsize(output_path) > 0`.
        os.replace(tmp_out, output_path)
    finally:
        # Clean up any partial temporary file if an error occurred before `os.replace`.
        if os.path.isfile(tmp_out):
            try:
                os.remove(tmp_out)
            except OSError:
                pass


def main() -> int:
    """Parse arguments, run VANDAlab `BISON_L8.py` in a clean temp folder, and save `--out_name`."""
    # Parse and validate CLI arguments.
    parser = build_argument_parser()
    args = parser.parse_args()

    # Resolve real paths for clear error reporting and safety checks.
    in_path = os.path.realpath(args.in_name)
    out_path = os.path.abspath(args.out_name)

    # Confirm the input scan exists before doing any work.
    if not os.path.isfile(in_path):
        print(f"[bison] ERROR: Input scan not found: {in_path}", file=sys.stderr)
        return 2

    # Refuse to silently clobber an existing output unless `--overwrite` was explicitly given.
    if os.path.exists(out_path) and not args.overwrite:
        print(f"[bison] ERROR: Output already exists (pass --overwrite to replace): {out_path}", file=sys.stderr)
        return 2

    # Confirm upstream `BISON_L8.py` and its bundled pretrained library exist inside the container.
    if not os.path.isfile(BISON_SCRIPT_PATH):
        print(f"[bison] ERROR: Upstream BISON script not found: {BISON_SCRIPT_PATH}", file=sys.stderr)
        return 2
    if not os.path.isdir(BISON_LIBRARY_DIR):
        print(f"[bison] ERROR: Pretrained_Library folder not found: {BISON_LIBRARY_DIR}", file=sys.stderr)
        return 2

    # Clamp `--jobs` to a valid positive integer (`1..32`).
    n_jobs = max(1, min(32, int(args.jobs)))

    # Print transparent citation and mode notice to stdout (captured live by MARVIN).
    print("[bison] VANDAlab BISON (8-class pretrained Random Forest tissue segmentation)")
    print("[bison] Please cite: Dadar M, Collins DL. Magnetic Resonance in Medicine. 2021;85(4):1881-1894. doi:10.1002/mrm.28502")
    if args.mode == "t1w_wmh":
        print("[bison] Notice: standalone VANDAlab/BISON bundles T1w 8-class pretrained weights (WMH-specific FLAIR classifiers are not bundled); running T1w 8-class segmentation.")

    # Use a private temporary workspace that is automatically deleted when the run completes or fails.
    with tempfile.TemporaryDirectory(prefix="marvin_bison_") as work_dir:
        # Subfolders required by `BISON_L8.py`: output directory and temp scratch prefix (must end with `/`).
        bison_out_dir = os.path.join(work_dir, "bison_out")
        bison_tmp_dir = os.path.join(work_dir, "bison_tmp")
        os.makedirs(bison_out_dir, exist_ok=True)
        os.makedirs(bison_tmp_dir, exist_ok=True)

        # Stage an uncompressed, space-free copy of the input scan.
        staged_input = prepare_uncompressed_input(in_path, work_dir)
        print(f"[bison] Staged input: {staged_input}")

        # Write the single-subject CSV expected by `BISON_L8.py -n <csv> -d`.
        subject_id = "marvin_sub"
        csv_path = os.path.join(work_dir, "input_list.csv")
        with open(csv_path, mode="w", encoding="utf-8") as csv_fh:
            csv_fh.write("Subjects,T1s\n")
            csv_fh.write(f"{subject_id},{staged_input}\n")

        # Build the exact `BISON_L8.py` command line (`-d` enables automatic MINC preprocessing).
        cmd = [
            sys.executable,
            "-s",
            "-B",
            BISON_SCRIPT_PATH,
            "-c", "RF0",
            "-m", BISON_LIBRARY_DIR,
            "-p", BISON_LIBRARY_DIR,
            "-o", bison_out_dir,
            "-t", bison_tmp_dir + os.sep,
            "-e", "PT",
            "-n", csv_path,
            "-l", "8",
            "-j", str(n_jobs),
            "-d",
        ]
        print(f"[bison] Running: {' '.join(cmd)}", flush=True)

        # Run upstream `BISON_L8.py` with stdout/stderr inherited so MARVIN streams live progress.
        result = subprocess.run(cmd, check=False)
        if result.returncode != 0:
            print(f"[bison] ERROR: BISON_L8.py exited with status {result.returncode}.", file=sys.stderr)
            return result.returncode

        # Prefer native-resampled `RF0_<id>_Labelr.mnc`, falling back to `RF0_<id>_Label.mnc`.
        candidate_resampled = os.path.join(bison_out_dir, f"RF0_{subject_id}_Labelr.mnc")
        candidate_raw = os.path.join(bison_out_dir, f"RF0_{subject_id}_Label.mnc")
        if os.path.isfile(candidate_resampled) and os.path.getsize(candidate_resampled) > 0:
            chosen_label = candidate_resampled
        elif os.path.isfile(candidate_raw) and os.path.getsize(candidate_raw) > 0:
            chosen_label = candidate_raw
        else:
            print(f"[bison] ERROR: Expected BISON output label file not found in {bison_out_dir}.", file=sys.stderr)
            return 1

        # Convert/copy the verified label map to the user's requested `--out_name`.
        write_final_output(chosen_label, out_path, work_dir)
        print(f"[bison] Wrote output label map: {out_path}", flush=True)
    return 0


# Standard Python CLI entry point guard so importing helpers for unit tests never invokes `main()`.
if __name__ == "__main__":
    sys.exit(main())
