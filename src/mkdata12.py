#!/usr/bin/env python3
"""MARVIN 1.2 synthetic test data generator for browser suite tests_v12.js.

Purpose
    Creates small, completely synthetic 32 x 32 x 32 neuroimaging volumes (no real scan,
    no participant data) covering NaN preservation, signed intensity ranges, narrow-window
    mapping, Apply-style-to-all across differing file ranges, and Volume Calculator
    operations (thresholding q_fdr < 0.05 into a mask, scalar math, volume multiplication).

Inputs
    Command-line arguments only (no external data files):
        --out DIR       Output parent directory (default: testdata; writes into <out>/v12/).
        --minc-bin DIR  Folder containing `nii2mnc` and `mincconvert` for writing .mnc copies
                        (optional; found on DP_MINC_BIN or PATH when omitted).
        --overwrite     Allow replacing existing files in <out>/v12/.
        --dry-run       List files that would be created and exit 0 without writing anything.

Outputs (inside <out>/v12/)
    nan_signed.nii.gz       Float32 volume with exact 7x7x7 = 343 NaN cube + signed blobs [-1.5, +1.5].
    nan_signed.mnc          MINC 2 (HDF5) float32 copy of nan_signed.nii.gz, with the 343 NaN voxels.
    nan_signed_minc1.mnc    MINC 1 (netCDF) float32 copy, with the 343 NaN voxels.
    signed_vol1.nii.gz      Float32 signed volume with real range [-2.0, +2.0].
    signed_vol2.nii.gz      Float32 signed volume with real range [-0.5, +3.0].
    signed_vol3.nii.gz      Float32 signed volume with real range [-5.0, +5.0].
    qfdr_map.nii.gz         Float32 voxelwise q_fdr map (0.01 in 6x6x6 = 216 voxels, 0.5 elsewhere,
                            NaN outside radius 14).
    qfdr_map.mnc            MINC 2 copy of qfdr_map.nii.gz (with its NaN voxels).
    qfdr_map_minc1.mnc      MINC 1 copy of qfdr_map.nii.gz (with its NaN voxels).
    v12_expected.json       Ground-truth JSON summary verified by tests_v12.js.
    The four .mnc files are written only when nii2mnc and mincconvert are found. nii2mnc turns NaN
    into 0.0, so convert_to_minc puts the NaN voxels back with h5py and checks every voxel with nibabel.

Dependencies
    Python >= 3.8, numpy, nibabel (standard DP_PYTHON from env.sh); for the .mnc copies also
    minc-toolkit (nii2mnc, mincconvert) and h5py.

Execution example
    cd src && source ./env.sh && "$DP_PYTHON" mkdata12.py --overwrite
"""

# `argparse` parses command-line flags (--out, --overwrite, --dry-run, --minc-bin).
import argparse

# `json` serializes the ground-truth expected counts and sample coordinates to JSON.
import json

# `os` inspects file existence, creates output directories, and reads DP_MINC_BIN.
import os

# `shutil` finds `nii2mnc` on PATH when --minc-bin is not supplied.
import shutil

# `subprocess` invokes `nii2mnc` to create MINC copies of the synthetic NIfTI volumes.
import subprocess

# `sys` exits with non-zero status on invalid inputs or refused overwrites.
import sys

# `nibabel` writes standard NIfTI-1 (.nii.gz) volumes with explicit float32 dtype and affine.
import nibabel as nib

# `numpy` builds deterministic synthetic 3D arrays and computes exact reference statistics.
import numpy as np


# =======================================================================================
# SECTION 1. Grid and synthetic geometry constants
# =======================================================================================

# Common 3D shape (nx, ny, nz) shared by every synthetic volume so calculator tests have
# matching voxel grids by default.
GRID_SHAPE = (32, 32, 32)

# Common 4x4 RAS voxel-to-world affine (2.0 mm isotropic, centred near (0, 0, 0) mm).
# Diagonal entries are voxel step sizes in mm; column 3 is the world origin in mm.
COMMON_AFFINE = np.array(
    [
        [2.0, 0.0, 0.0, -32.0],
        [0.0, 2.0, 0.0, -32.0],
        [0.0, 0.0, 2.0, -32.0],
        [0.0, 0.0, 0.0, 1.0],
    ],
    dtype=np.float64,
)


# =======================================================================================
# SECTION 2. Synthetic volume builders
# =======================================================================================


def build_nan_signed_volume() -> np.ndarray:
    """Build a 32x32x32 float32 array with an exact NaN cube and signed intensity blobs.

    Returns
        arr: numpy.ndarray of shape (32, 32, 32), dtype float32:
             - background = 0.0
             - negative cube [12:19, 12:19, 12:19] = -1.5
             - positive cube [20:27, 20:27, 20:27] = +1.5
             - narrow mid-range voxel [16, 16, 22] = +0.005 (for narrow-window tests)
             - NaN cube [4:11, 4:11, 4:11] = np.nan (exact 7*7*7 = 343 NaN voxels)
    """
    # Allocate zero-filled float32 array representing a 3D neuroimaging volume.
    arr = np.zeros(GRID_SHAPE, dtype=np.float32)

    # Populate negative signal block (-1.5 file units).
    arr[12:19, 12:19, 12:19] = np.float32(-1.5)

    # Populate positive signal block (+1.5 file units).
    arr[20:27, 20:27, 20:27] = np.float32(1.5)

    # Populate one known small value (+0.005) inside the finite region.
    arr[16, 16, 22] = np.float32(0.005)

    # Populate exact 7x7x7 = 343 NaN block (centre voxel is [7, 7, 7]).
    arr[4:11, 4:11, 4:11] = np.float32(np.nan)

    # DEBUG CHECK: verify exact NaN count equals 343 and finite min/max equal -1.5 / +1.5.
    assert int(np.isnan(arr).sum()) == 343
    assert float(np.nanmin(arr)) == -1.5
    assert float(np.nanmax(arr)) == 1.5
    return arr


def build_signed_range_volume(lo: float, hi: float) -> np.ndarray:
    """Build a 32x32x32 float32 volume whose finite voxels span exactly [lo, hi].

    Parameters
        lo: float — minimum value placed in the lower signal cube.
        hi: float — maximum value placed in the upper signal cube.

    Returns
        arr: numpy.ndarray of shape (32, 32, 32), dtype float32 with a smooth gradient
             across an inner box plus exact endpoints lo and hi, and background 0.0.
    """
    # Start with zeros (background = 0.0 in file units).
    arr = np.zeros(GRID_SHAPE, dtype=np.float32)

    # Create a linear ramp along X inside an interior cube [8:24, 8:24, 8:24] spanning [lo, hi].
    ramp = np.linspace(lo, hi, 16, dtype=np.float32)

    # Broadcast the 1D ramp across Y and Z so every slice shows the full dynamic range.
    arr[8:24, 8:24, 8:24] = ramp[:, None, None]

    # Set a specific probe voxel at [16, 16, 16] to a clean value for calculator arithmetic checks.
    arr[16, 16, 16] = np.float32(0.5 * (lo + hi) + 0.25 * (hi - lo))

    # DEBUG CHECK: confirm exact range [lo, hi].
    assert np.isclose(float(arr.min()), lo, atol=1e-6)
    assert np.isclose(float(arr.max()), hi, atol=1e-6)
    return arr


def build_qfdr_volume() -> np.ndarray:
    """Build a 32x32x32 float32 voxelwise q_fdr map with a known significant cluster.

    Returns
        arr: numpy.ndarray of shape (32, 32, 32), dtype float32:
             - outside sphere of radius 14 centred at (15.5, 15.5, 15.5): NaN
             - inside sphere, non-significant: 0.5
             - inside significant 6x6x6 cube [13:19, 13:19, 13:19]: 0.01 (216 voxels < 0.05)
    """
    # Compute 3D voxel coordinate grids (shape 32x32x32 each).
    gx, gy, gz = np.ogrid[:32, :32, :32]

    # Squared Euclidean distance in voxels from the grid centre (15.5, 15.5, 15.5).
    dist2 = (gx - 15.5) ** 2 + (gy - 15.5) ** 2 + (gz - 15.5) ** 2

    # Initialize the whole grid to NaN (representing outside-brain voxels).
    arr = np.full(GRID_SHAPE, np.float32(np.nan), dtype=np.float32)

    # Inside the brain sphere (radius <= 14 voxels), assign non-significant q_fdr = 0.5.
    arr[dist2 <= 14.0 ** 2] = np.float32(0.5)

    # Assign a known 6x6x6 = 216-voxel significant cluster with q_fdr = 0.01 (< 0.05).
    arr[13:19, 13:19, 13:19] = np.float32(0.01)

    # DEBUG CHECK: confirm exact count of voxels strictly below 0.05 equals 216.
    lt_count = int(np.sum(np.isfinite(arr) & (arr < 0.05)))
    assert lt_count == 216
    return arr


# =======================================================================================
# SECTION 3. Writing NIfTI and optional MINC copies
# =======================================================================================


def write_nifti(arr: np.ndarray, path: str) -> None:
    """Write a float32 array as NIfTI-1 (.nii.gz) with explicit qform and sform = COMMON_AFFINE."""
    # Construct NIfTI1Image using float32 data and our RAS affine matrix.
    img = nib.Nifti1Image(arr.astype(np.float32, copy=False), COMMON_AFFINE)

    # Store affine in both sform and qform with code 1 (scanner anatomical) for consistent readers.
    img.set_sform(COMMON_AFFINE, code=1)
    img.set_qform(COMMON_AFFINE, code=1)

    # Write gzipped NIfTI to disk.
    nib.save(img, path)


def find_minc_tool(tool_name: str, minc_bin: str) -> str:
    """Locate a minc-toolkit program (`nii2mnc`, `mincconvert`) from --minc-bin, DP_MINC_BIN or PATH.

    Parameters
        tool_name: program name, for example "nii2mnc".
        minc_bin:  folder given with --minc-bin ("" when not given).

    Returns
        The full path of the executable, or "" when it is not found anywhere.
    """
    # Build ordered list of candidate directories to inspect.
    candidates = []
    if minc_bin:
        candidates.append(minc_bin)
    env_bin = os.environ.get("DP_MINC_BIN", "")
    if env_bin:
        candidates.append(env_bin)

    # Check each candidate directory for an executable with this name.
    for folder in candidates:
        exe = os.path.join(folder, tool_name)
        if os.path.isfile(exe) and os.access(exe, os.X_OK):
            return exe

    # Fall back to PATH lookup via shutil.which.
    return shutil.which(tool_name) or ""


def run_tool(command: list, what: str) -> None:
    """Run one minc-toolkit command; raise RuntimeError with its error text when it fails.

    `universal_newlines=True` returns stdout/stderr as text (works with Python 3.6 fspython and 3.8+).
    """
    res = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
    if res.returncode != 0:
        raise RuntimeError(f"{what} failed: {res.stderr.strip() or res.stdout.strip()}")


def nifti_to_minc1_float(nii2mnc: str, arr: np.ndarray, tmp_dir: str, stem: str) -> str:
    """Write `arr` as a temporary .nii, convert it with `nii2mnc -float`, return the MINC 1 path.

    NOTE: nii2mnc writes every NaN voxel as 0.0 (checked 2026-11-22 with minc-toolkit-v2
    1.9.18.2: nibabel counts 0 NaN in its output). The caller puts the NaN voxels back (see
    convert_to_minc). nii2mnc reads uncompressed .nii only, hence the temporary .nii.
    """
    tmp_nii = os.path.join(tmp_dir, f"{stem}.nii")
    minc1_path = os.path.join(tmp_dir, f"{stem}_nii2mnc.mnc")
    write_nifti(arr, tmp_nii)
    run_tool([nii2mnc, "-float", "-clobber", "-quiet", tmp_nii, minc1_path], f"nii2mnc for {stem}")
    return minc1_path


def make_minc_header_neutral(mincconvert: str, minc_path: str, neutral_history: str) -> None:
    """Empty the :ident attribute of `minc_path` and set :history to `neutral_history` (bare file names).

    minc_modify_header (minc-toolkit) edits header attributes in place, in MINC 1 and MINC 2 files;
    "-sinsert :name=value" sets the global attribute `name` to a text. It is looked for beside
    mincconvert (the same minc-toolkit), then on the PATH. Without it a warning is printed, because the
    header then keeps the user name, the computer name and the folders.
    DEBUG CHECK: `mincheader qfdr_map.mnc | grep -E "ident|history"` shows ident = "" and the neutral line.
    """
    modify_tool = os.path.join(os.path.dirname(mincconvert), "minc_modify_header")
    if not os.path.exists(modify_tool):
        modify_tool = shutil.which("minc_modify_header") or ""
    if not modify_tool:
        print(f"WARNING {minc_path}: minc_modify_header not found, so its header keeps the user, machine and paths")
        return
    run_tool([modify_tool, "-sinsert", ":ident=", "-sinsert", f":history={neutral_history}\n", minc_path],
             f"minc_modify_header for {os.path.basename(minc_path)}")


def check_minc_against_nifti(minc_path: str, arr: np.ndarray) -> int:
    """Independent check of a written MINC file: every voxel equals `arr` at the same world point.

    nibabel reads the MINC file in its own axis order (for example zspace, yspace, xspace) with an
    affine from that order to world mm. Each MINC voxel index is mapped to world mm with that affine,
    then to a NIfTI voxel index with the inverse of COMMON_AFFINE, and the two values are compared
    (NaN must match NaN). This catches both lost NaN voxels and a wrong axis order.

    Returns
        The number of NaN voxels in the MINC file (raises AssertionError on any mismatch).
    """
    # `nib.load(...).dataobj` gives the stored real values (float images: no scaling).
    minc_img = nib.load(minc_path)
    minc_arr = np.asanyarray(minc_img.dataobj).astype(np.float64)
    assert minc_arr.shape == arr.shape, f"{minc_path}: shape {minc_arr.shape} != {arr.shape}"

    # Voxel indices of every MINC voxel as a (4, N) array of homogeneous coordinates [i, j, k, 1].
    index_grid = np.indices(minc_arr.shape).reshape(3, -1)
    homogeneous = np.vstack([index_grid, np.ones((1, index_grid.shape[1]))])

    # MINC voxel -> world mm -> NIfTI voxel; rounding absorbs float error (both grids are the same).
    world_mm = minc_img.affine @ homogeneous
    nifti_index = np.rint(np.linalg.inv(COMMON_AFFINE) @ world_mm)[:3].astype(int)
    assert nifti_index.min() >= 0 and nifti_index.max() < arr.shape[0], f"{minc_path}: grid does not overlap the NIfTI grid"

    # Values of the NIfTI array at the matching voxels, in MINC voxel order.
    expected_values = arr[nifti_index[0], nifti_index[1], nifti_index[2]].astype(np.float64)
    minc_values = minc_arr.reshape(-1)
    same = np.allclose(minc_values, expected_values, rtol=0.0, atol=1e-6, equal_nan=True)
    assert same, f"{minc_path}: voxel values (or NaN positions) differ from the NIfTI array"
    return int(np.isnan(minc_values).sum())


def convert_to_minc(nii2mnc: str, mincconvert: str, arr: np.ndarray, out_dir: str, stem: str) -> list:
    """Write `arr` as MINC 2 (`<stem>.mnc`, HDF5) and MINC 1 (`<stem>_minc1.mnc`, netCDF) with real NaN voxels.

    Steps (every temporary file lives in a temporary folder that is deleted at the end):
        1. nii2mnc -float: the values, NaN written as 0.0 (MINC 1).
        2. nii2mnc -float: an indicator volume (1.0 where `arr` is NaN), through the same converter, so it
           has exactly the same axis order as step 1.
        3. mincconvert -2: both to MINC 2 (HDF5), which h5py can edit.
        4. h5py: image[indicator > 0.5] = NaN in the step-1 file -> `<stem>.mnc` (MINC 2, float32). The
           image-min / image-max datasets keep the finite range; float images need no slice scaling.
        5. mincconvert (no -2): that MINC 2 file to MINC 1 -> `<stem>_minc1.mnc` (it keeps NaN: nibabel
           counts them, checked 2026-11-22).
        5b. make_minc_header_neutral on both outputs: empty :ident, :history with bare file names only.
        6. check_minc_against_nifti on both outputs (raises if a NaN or a value moved or got lost).

    Returns
        The two file names written, for v12_expected.json.
    """
    # h5py edits the HDF5 (MINC 2) image; imported here because only the MINC outputs need it.
    try:
        import h5py
    except ImportError as error:
        raise RuntimeError("h5py is needed to write NaN voxels into the MINC test files (pip install h5py)") from error
    # `tempfile.TemporaryDirectory` removes the folder and its files when the `with` block ends.
    import tempfile

    minc2_path = os.path.join(out_dir, f"{stem}.mnc")
    minc1_path = os.path.join(out_dir, f"{stem}_minc1.mnc")
    with tempfile.TemporaryDirectory(prefix=f"mkdata12_{stem}_") as tmp_dir:
        # Steps 1-2: values and NaN indicator through the same converter.
        values_m1 = nifti_to_minc1_float(nii2mnc, arr, tmp_dir, f"{stem}_values")
        indicator = np.isnan(arr).astype(np.float32)
        indicator_m1 = nifti_to_minc1_float(nii2mnc, indicator, tmp_dir, f"{stem}_nanmask")
        # Step 3: MINC 1 -> MINC 2. The values file is written straight to its final name.
        indicator_m2 = os.path.join(tmp_dir, f"{stem}_nanmask_minc2.mnc")
        run_tool([mincconvert, "-2", "-clobber", values_m1, minc2_path], f"mincconvert -2 for {stem}")
        run_tool([mincconvert, "-2", "-clobber", indicator_m1, indicator_m2], f"mincconvert -2 for {stem} NaN mask")
        # Step 4: put the NaN voxels back. `/minc-2.0/image/0/image` is the MINC 2 voxel array, stored
        # in the file's dimension order (the same for both files, see step 2).
        with h5py.File(indicator_m2, "r") as mask_file:
            nan_mask = mask_file["/minc-2.0/image/0/image"][...] > 0.5
        with h5py.File(minc2_path, "r+") as minc_file:
            image = minc_file["/minc-2.0/image/0/image"]
            assert image.dtype.kind == "f", f"{minc2_path}: expected a float image, got {image.dtype}"
            values = image[...]
            values[nan_mask] = np.nan
            image[...] = values
    # Step 5: MINC 2 -> MINC 1 (mincconvert writes MINC 1 when -2 is not given).
    run_tool([mincconvert, "-clobber", minc2_path, minc1_path], f"mincconvert for {stem} MINC 1 copy")
    # Step 5b: nii2mnc and mincconvert write the user name, the computer name and the full command lines
    # (with the temporary folders) into the header attributes :ident and :history. The test data that is
    # shared must carry neither, so both are rewritten in place (voxel values untouched; step 6 checks them).
    make_minc_header_neutral(mincconvert, minc2_path, f"mincconvert -2 {stem}_values.mnc {stem}.mnc")
    make_minc_header_neutral(mincconvert, minc1_path, f"mincconvert {stem}.mnc {stem}_minc1.mnc")
    # Step 6: independent check of both files with nibabel.
    expected_nan = int(np.isnan(arr).sum())
    for path in (minc2_path, minc1_path):
        found_nan = check_minc_against_nifti(path, arr)
        assert found_nan == expected_nan, f"{path}: {found_nan} NaN voxels, expected {expected_nan}"
    return [os.path.basename(minc2_path), os.path.basename(minc1_path)]


# =======================================================================================
# SECTION 4. CLI entry point
# =======================================================================================


def parse_args() -> argparse.Namespace:
    """Parse command-line options for mkdata12.py."""
    parser = argparse.ArgumentParser(description="Generate synthetic MARVIN 1.2 test volumes in <out>/v12/.")
    parser.add_argument("--out", default="testdata", help="Parent testdata folder (default: testdata).")
    parser.add_argument("--minc-bin", default="", help="Folder containing nii2mnc and mincconvert (optional).")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing output files.")
    parser.add_argument("--dry-run", action="store_true", help="List outputs without writing any files.")
    return parser.parse_args()


def main() -> None:
    """Build synthetic MARVIN 1.2 volumes and write v12_expected.json."""
    args = parse_args()
    out_dir = os.path.join(args.out, "v12")
    # Both programs are needed for the .mnc copies (see convert_to_minc); without either, no .mnc is written.
    nii2mnc = find_minc_tool("nii2mnc", args.minc_bin)
    mincconvert = find_minc_tool("mincconvert", args.minc_bin)
    write_minc = bool(nii2mnc and mincconvert)

    # Planned file names relative to out_dir.
    planned = [
        "nan_signed.nii.gz",
        "signed_vol1.nii.gz",
        "signed_vol2.nii.gz",
        "signed_vol3.nii.gz",
        "qfdr_map.nii.gz",
        "v12_expected.json",
    ]
    if write_minc:
        planned.extend(["nan_signed.mnc", "nan_signed_minc1.mnc", "qfdr_map.mnc", "qfdr_map_minc1.mnc"])

    # In --dry-run mode, list every planned file and exit cleanly without touching disk.
    if args.dry_run:
        print(f"[dry-run] would write {len(planned)} files into {out_dir}:")
        for fn in planned:
            print(f"  {os.path.join(out_dir, fn)}")
        return

    # Refuse to overwrite existing files unless --overwrite was explicitly requested.
    existing = [fn for fn in planned if os.path.exists(os.path.join(out_dir, fn))]
    if existing and not args.overwrite:
        print(f"Refusing to overwrite existing files in {out_dir}: {', '.join(existing)} (use --overwrite)", file=sys.stderr)
        sys.exit(2)

    # Ensure output directory exists.
    os.makedirs(out_dir, exist_ok=True)

    # Build all five synthetic float32 volumes.
    nan_signed = build_nan_signed_volume()
    signed_vol1 = build_signed_range_volume(-2.0, 2.0)
    signed_vol2 = build_signed_range_volume(-0.5, 3.0)
    signed_vol3 = build_signed_range_volume(-5.0, 5.0)
    qfdr_map = build_qfdr_volume()

    # Write NIfTI-1 (.nii.gz) volumes.
    nifti_targets = {
        "nan_signed.nii.gz": nan_signed,
        "signed_vol1.nii.gz": signed_vol1,
        "signed_vol2.nii.gz": signed_vol2,
        "signed_vol3.nii.gz": signed_vol3,
        "qfdr_map.nii.gz": qfdr_map,
    }
    for fn, arr in nifti_targets.items():
        write_nifti(arr, os.path.join(out_dir, fn))

    # Write the MINC 2 and MINC 1 copies (with their NaN voxels) when the MINC programs are found.
    minc_written = []
    if write_minc:
        for stem, arr in (("nan_signed", nan_signed), ("qfdr_map", qfdr_map)):
            minc_written.extend(convert_to_minc(nii2mnc, mincconvert, arr, out_dir, stem))
    else:
        print("mkdata12: nii2mnc or mincconvert not found: no .mnc copies written", file=sys.stderr)

    # Compute exact reference numbers for tests_v12.js.
    expected = {
        "dims": list(GRID_SHAPE),
        "nan_signed": {
            "nan_count": int(np.isnan(nan_signed).sum()),
            "nan_voxel": [7, 7, 7],
            "neg_voxel": [15, 15, 15],
            "neg_value": float(nan_signed[15, 15, 15]),
            "pos_voxel": [23, 23, 23],
            "pos_value": float(nan_signed[23, 23, 23]),
            "narrow_voxel": [16, 16, 22],
            "narrow_value": float(nan_signed[16, 16, 22]),
        },
        "signed_vol1": {
            "range": [float(signed_vol1.min()), float(signed_vol1.max())],
            "probe_voxel": [16, 16, 16],
            "probe_value": float(signed_vol1[16, 16, 16]),
        },
        "signed_vol2": {"range": [float(signed_vol2.min()), float(signed_vol2.max())]},
        "signed_vol3": {"range": [float(signed_vol3.min()), float(signed_vol3.max())]},
        "qfdr_map": {
            "nan_count": int(np.isnan(qfdr_map).sum()),
            "lt_005_count": int(np.sum(np.isfinite(qfdr_map) & (qfdr_map < 0.05))),
            "sig_voxel": [15, 15, 15],
            "nonsig_voxel": [10, 15, 15],
            "nan_voxel": [0, 0, 0],
        },
        "minc_files": minc_written,
    }
    expected_path = os.path.join(out_dir, "v12_expected.json")
    with open(expected_path, "w", encoding="utf-8") as fh:
        json.dump(expected, fh, indent=2, sort_keys=True)
        fh.write("\n")

    print(f"mkdata12: wrote {len(nifti_targets)} NIfTI + {len(minc_written)} MINC + v12_expected.json into {out_dir}")


if __name__ == "__main__":
    main()
