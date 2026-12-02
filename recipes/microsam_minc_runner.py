#!/usr/bin/env python3
"""microsam_minc_runner.py: run native micro-sam or 5-fold microSAM_neun ensemble on MINC (.mnc) stacks.

PURPOSE
    Bridge MARVIN 1.6 Processing Tools to `micro-sam` (Segment Anything for Microscopy) for
    microscopy images stored as MINC 2 (`.mnc`, `.mnc.gz`) volumes — supporting BOTH:

    1. **Native microSAM** (single model): runs a released public `micro-sam` model (`vit_b_lm`,
       `vit_l_lm`, `vit_t_lm`) or one optional local `.pt` checkpoint via tiled Automatic Instance
       Segmentation (AIS) and writes one `uint16` MINC 2 instance label volume (`--out_name`).
    2. **microSAM_neun (5-fold ensemble)**: loads 5 fine-tuned fold `.pt` checkpoints sequentially
       (one model in VRAM at a time, ~4 GB peak on GPU), extracts the 3 raw UNETR decoder maps
       (`foreground`, `center_distances`, `boundary_distances`) BEFORE any in-place watershed
       smoothing, averages each map across all folds in `float64` -> `float32`, and writes BOTH:
         - `--out_raw_name`: binary thresholded raw ensemble prediction (`mean_foreground > threshold`,
           `uint8` `0 = background, 1 = cell`, resized back with nearest-neighbor), AND
         - `--out_name`: AIS watershed-separated instance labels (`TiledInstanceSegmentationWithDecoder.generate`
           on private copies of the 3 averaged maps, resized back with nearest-neighbor, `uint16` `0 = bg, 1..N = cells`).

    Private or collaborator fine-tuned checkpoints (`.pt` files) are NEVER baked into the container
    image: pass `--checkpoint`, `--checkpoints`, or `--folds_dir` at runtime (mounted read-only).

INPUTS
    --in_name PATH              Input MINC 2 volume (`.mnc` or `.mnc.gz`), 2D or 3D grayscale stack.
    --out_name PATH             Output MINC 2 `uint16` AIS watershed instance label volume (`.mnc`).
    --out_raw_name PATH         Optional second MINC 2 output (`uint8`, 0/1) holding the binary
                                thresholded raw ensemble foreground prediction before watershed.
    --model_type NAME           Base `micro-sam` backbone (`vit_b_lm`, `vit_l_lm`, `vit_t_lm`).
    --plane_mode MODE           `middle` (default: middle focal plane `z = nz // 2`) or `all_planes`.
    --scale FLOAT               Spatial resize factor before tiled inference (default `0.5`, using
                                anti-aliased `skimage.transform.rescale`; labels resize back with
                                nearest-neighbor `order=0`).
    --tile_size INT             Core tile width/height in scaled pixels (default `768`).
    --halo INT                  Overlap halo around each tile in scaled pixels (default `128`,
                                giving `768 + 2 * 128 = 1024` pixels for SAM).
    --foreground_threshold FLT  Threshold applied to the averaged foreground probability map for
                                both the binary raw mask and AIS watershed (default `0.5`).
    --checkpoint PATH           Optional single local fine-tuned `.pt` checkpoint (native microSAM).
    --checkpoints PATH [PATH..] Explicit list of fine-tuned fold `.pt` checkpoints for ensemble mode.
    --folds_dir DIR             Directory containing fold `.pt` checkpoints (either direct `*.pt`
                                files or `fold*` subdirectories holding `best.pt`).
    --cache_dir DIR             Optional writable cache directory for released public `micro-sam`
                                weights (`MICROSAM_CACHEDIR` and `TORCH_HOME`).
    --device STR                `cuda` or `cpu` (falls back automatically to `cpu` if CUDA is absent).
    --overwrite                 Allow replacing existing `--out_name` / `--out_raw_name` files.

OUTPUTS
    Writes `--out_name` (`uint16` AIS instance labels) and, when requested, `--out_raw_name`
    (`uint8` binary thresholded raw ensemble mask), both matching the exact spatial header
    (origin, spacing, direction) and shape of `--in_name`.

DEPENDENCIES
    Python 3.10+, numpy, SimpleITK, scikit-image, torch, micro_sam.

LICENSE & CITATION
    Wrapper script: MIT License (Copyright 2026 Walter Adame Gonzalez).
    Uses `micro-sam` (MIT, Archit et al., Nature Methods 2025, doi:10.1038/s41592-024-02580-4)
    and Meta Segment Anything (Apache-2.0, Kirillov et al., ICCV 2023).

USAGE EXAMPLES
    # Native microSAM (released public weights):
    python3 microsam_minc_runner.py \\
        --in_name histology_stack.mnc --out_name histology_stack_microsam.mnc \\
        --model_type vit_b_lm --plane_mode middle --scale 0.5 --device cuda

    # microSAM_neun (5-fold ensemble outputting BOTH binary raw + AIS watershed):
    python3 microsam_minc_runner.py \\
        --in_name histology_stack.mnc \\
        --out_name histology_stack_microsam_neun_ais.mnc \\
        --out_raw_name histology_stack_microsam_neun_raw.mnc \\
        --model_type vit_b_lm --plane_mode middle --scale 0.5 \\
        --folds_dir /models/neun_5folds --foreground_threshold 0.5 --device cuda
"""

# `argparse` builds the CLI parser and automatic `--help` documentation.
import argparse

# `gc.collect()` frees PyTorch model references immediately between folds so VRAM stays bounded.
import gc

# `os` inspects file paths, directories, and environment variables.
import os

# `re` extracts fold numbers (e.g. `fold0`..`fold4`) for deterministic checkpoint ordering.
import re

# `sys` exits with clean non-zero status codes on input/validation errors.
import sys

# `List`, `Optional`, `Sequence`, `Tuple` document collection types explicitly.
from typing import Dict, List, Optional, Sequence, Tuple

# `numpy` handles numeric image/label arrays and float64 ensemble averaging.
import numpy as np

# Fixed canonical names of the 3 UNETR decoder maps exposed by `micro-sam`'s AIS segmenter.
MICROSAM_DECODER_MAPS: Tuple[str, str, str] = ("foreground", "center_distances", "boundary_distances")

# Official BioImage.IO Hypha replacement URLs for released public `micro-sam` models whose older
# `uk1s3.embassy.ebi.ac.uk` URLs were retired (exact same weights and `xxh128` hashes).
MICROSAM_HYPHA_URLS: Dict[str, str] = {
    "vit_b_lm": "https://hypha.aicell.io/bioimage-io/artifacts/diplomatic-bug/files/vit_b.pt?version=v2",
    "vit_b_lm_decoder": "https://hypha.aicell.io/bioimage-io/artifacts/diplomatic-bug/files/vit_b_decoder.pt?version=v2",
    "vit_l_lm": "https://hypha.aicell.io/bioimage-io/artifacts/idealistic-rat/files/vit_l.pt?version=v2",
    "vit_l_lm_decoder": "https://hypha.aicell.io/bioimage-io/artifacts/idealistic-rat/files/vit_l_decoder.pt?version=v2",
    "vit_t_lm": "https://hypha.aicell.io/bioimage-io/artifacts/faithful-chicken/files/vit_t.pt?version=v2",
    "vit_t_lm_decoder": "https://hypha.aicell.io/bioimage-io/artifacts/faithful-chicken/files/vit_t_decoder.pt?version=v2",
}


def patch_microsam_retired_ebi_urls(micro_sam_util) -> None:
    """Rewrite retired `uk1s3.embassy.ebi.ac.uk` model URLs in `micro_sam.util.models()` to live BioImage.IO Hypha.

    Action:
        Wraps `micro_sam_util.models` once so any `pooch` registry entry still pointing to the retired
        EBI Embassy S3 host (`uk1s3.embassy.ebi.ac.uk`) is updated in place to its official Hypha URL
        (`MICROSAM_HYPHA_URLS`) before `pooch.fetch` runs.
    """
    if getattr(micro_sam_util, "_marvin_hypha_patched", False):
        return
    orig_models = micro_sam_util.models

    def _patched_models(*pargs, **pkwargs):
        reg = orig_models(*pargs, **pkwargs)
        urls_map = getattr(reg, "urls", None)
        if isinstance(urls_map, dict):
            for key, hypha_url in MICROSAM_HYPHA_URLS.items():
                old_url = str(urls_map.get(key, ""))
                if "uk1s3.embassy.ebi.ac.uk" in old_url:
                    urls_map[key] = hypha_url
        return reg

    micro_sam_util.models = _patched_models
    micro_sam_util._marvin_hypha_patched = True


def build_parser() -> argparse.ArgumentParser:
    """Create and return the command-line argument parser for `microsam_minc_runner.py`."""
    # `ArgumentDefaultsHelpFormatter` displays every option's default value automatically in `--help`.
    parser = argparse.ArgumentParser(
        description="Run native micro-sam or 5-fold microSAM_neun ensemble on MINC (.mnc) microscopy volumes.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    # Required input MINC volume path.
    parser.add_argument("--in_name", required=True, help="Input MINC (.mnc / .mnc.gz) microscopy volume.")
    # Required primary output path (AIS watershed instance labels).
    parser.add_argument("--out_name", required=True, help="Output MINC (.mnc) uint16 AIS watershed instance label volume.")
    # Optional companion output path (binary thresholded raw ensemble foreground mask).
    parser.add_argument(
        "--out_raw_name",
        default="",
        help="Optional second output MINC (.mnc) uint8 binary mask of the thresholded raw ensemble foreground.",
    )
    # Base micro-sam architecture (must match any supplied `.pt` checkpoints).
    parser.add_argument(
        "--model_type",
        default="vit_b_lm",
        choices=["vit_b_lm", "vit_l_lm", "vit_t_lm"],
        help="micro-sam backbone architecture.",
    )
    # Choose middle focal plane (standard 3-plane NeuN stack) or every slice in the stack.
    parser.add_argument(
        "--plane_mode",
        default="middle",
        choices=["middle", "all_planes"],
        help="Segment only the middle focal plane (z = nz // 2) or every slice in the stack.",
    )
    # Downscale factor before tiled inference (0.5 halves H and W so NeuN cells match ~100-120 px).
    parser.add_argument(
        "--scale",
        type=float,
        default=0.5,
        help="Resize factor before tiled inference (0.5 halves H and W; outputs resize back with nearest-neighbor).",
    )
    # Core tile size and overlap halo (768 + 2 * 128 = 1024 px SAM window).
    parser.add_argument("--tile_size", type=int, default=768, help="Tile interior size in pixels after scaling.")
    parser.add_argument("--halo", type=int, default=128, help="Tile overlap halo in pixels after scaling.")
    # Foreground probability threshold (0.5 matches micro-sam's own AIS `generate()` default).
    parser.add_argument(
        "--foreground_threshold",
        type=float,
        default=0.5,
        help="Foreground probability threshold in (0, 1) for binary raw mask and AIS watershed.",
    )
    # Optional single local checkpoint (used by native microSAM when fine-tuned weights are desired).
    parser.add_argument(
        "--checkpoint",
        default="",
        help="Optional path to one local fine-tuned .pt checkpoint (mounted read-only).",
    )
    # Optional explicit list of fold checkpoints (e.g. 5 `best.pt` files for `microSAM_neun`).
    parser.add_argument(
        "--checkpoints",
        nargs="+",
        default=None,
        help="Explicit list of fine-tuned fold .pt checkpoints to average in ensemble mode.",
    )
    # Optional directory containing fold `.pt` checkpoints (direct `*.pt` or `fold*/.../best.pt`).
    parser.add_argument(
        "--folds_dir",
        default="",
        help="Directory holding fold .pt checkpoints (direct *.pt files or fold subdirectories with best.pt).",
    )
    # Optional persistent cache folder for released public micro-sam weights inside `--cleanenv` containers.
    parser.add_argument(
        "--cache_dir",
        default="",
        help="Optional writable cache folder for released public micro-sam / torch weights.",
    )
    # Compute device selector (`cuda` falls back gracefully to `cpu` when no GPU is visible).
    parser.add_argument(
        "--device",
        default="cuda",
        choices=["cuda", "cpu"],
        help="Preferred compute device (automatically falls back to cpu if CUDA is unavailable).",
    )
    # Explicit opt-in required to overwrite existing output files (AGENTS.md §7).
    parser.add_argument("--overwrite", action="store_true", help="Replace existing output file(s) if present.")
    return parser


def _fold_sort_key(path_text: str) -> Tuple[int, str]:
    """Return a deterministic sort key placing `fold0..foldN` in numeric order, then lexicographically."""
    # Look for a `fold<digits>` token anywhere in the checkpoint path (case-insensitive).
    match = re.search(r"fold[_-]?(\d+)", path_text, flags=re.IGNORECASE)
    if match:
        return int(match.group(1)), path_text
    # Paths without an explicit fold number sort cleanly after numbered folds by path name.
    return 999999, path_text


def discover_fold_checkpoints(folds_dir: str) -> List[str]:
    """Discover fold `.pt` checkpoints inside `folds_dir` in deterministic fold order.

    Supported layouts (checked in order):
      1. Direct `.pt` / `.pth` / `.ckpt` files placed inside `folds_dir` (e.g. `fold0.pt`..`fold4.pt`),
      2. Recursive `best.pt` files under `folds_dir` (e.g. `fold0/best.pt` or `run_fold0/checkpoints/.../best.pt`),
      3. Recursive `*.pt` files under `folds_dir` if no `best.pt` exists.

    Parameters:
        folds_dir: existing directory path containing fold checkpoints.
    Returns:
        Sorted list of absolute checkpoint paths.
    Raises:
        ValueError if `folds_dir` does not exist or contains no `.pt` checkpoints.
    """
    # Resolve symlinks and verify that `folds_dir` is a readable directory.
    real_dir = os.path.realpath(folds_dir)
    if not os.path.isdir(real_dir):
        raise ValueError(f"Folds directory not found: {folds_dir}")

    # Strategy 1: direct checkpoint files sitting directly inside `folds_dir`.
    direct_ckpts: List[str] = []
    for entry in sorted(os.listdir(real_dir)):
        if entry.startswith("."):
            continue
        full_path = os.path.join(real_dir, entry)
        if os.path.isfile(full_path) and entry.lower().endswith((".pt", ".pth", ".ckpt")):
            direct_ckpts.append(os.path.realpath(full_path))
    if direct_ckpts:
        return sorted(direct_ckpts, key=_fold_sort_key)

    # Strategy 2: walk subdirectories looking for `best.pt` first, or any `*.pt` fallback.
    best_ckpts: List[str] = []
    any_ckpts: List[str] = []
    for root, dirs, files in os.walk(real_dir):
        # Skip hidden directories (`.git`, `.cache`) to keep discovery fast and clean.
        dirs[:] = sorted(d for d in dirs if not d.startswith("."))
        for fname in sorted(files):
            if fname.startswith("."):
                continue
            fpath = os.path.realpath(os.path.join(root, fname))
            lower = fname.lower()
            if lower == "best.pt":
                best_ckpts.append(fpath)
            elif lower.endswith((".pt", ".pth", ".ckpt")):
                any_ckpts.append(fpath)

    found = best_ckpts if best_ckpts else any_ckpts
    if not found:
        raise ValueError(f"No .pt fold checkpoints found inside {folds_dir}")
    # DEBUG CHECK: for a 5-fold NeuN directory, returns 5 paths ordered fold0..fold4.
    return sorted(found, key=_fold_sort_key)


def rescale_plane_to_uint8(plane_2d: np.ndarray, scale: float) -> np.ndarray:
    """Convert a 2D grayscale plane to contiguous `uint8` and resize by `scale` using anti-aliasing.

    Input:
        plane_2d: 2D numpy array `(H, W)` of any numeric dtype (float32, uint8, uint16, ...).
        scale:    positive float resize factor (`1.0` keeps original shape).
    Output:
        2D contiguous `uint8` numpy array matching `neun_common/resize.py:scale_image`.
    Reason:
        Matches Walter's NeuN `02_segment.py` and `ensemble_test_predictions.py` preprocessing
        verbatim (`skimage.transform.rescale(..., anti_aliasing=True, preserve_range=True)`).
    """
    # Convert to float64 and replace NaN/Inf with 0.0 so range scaling cannot overflow or produce NaN.
    arr = np.asarray(plane_2d, dtype=np.float64)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    vmin = float(arr.min()) if arr.size else 0.0
    vmax = float(arr.max()) if arr.size else 0.0
    # Keep native [0, 255] intensities verbatim (exact match to NeuN 8-bit TIFF/MINC inputs); rescale others linearly.
    if vmin >= 0.0 and vmax <= 255.0 and vmax > 1.0:
        u8 = np.clip(np.rint(arr), 0, 255).astype(np.uint8)
    elif vmax > vmin:
        u8 = np.clip(np.rint((arr - vmin) * (255.0 / (vmax - vmin))), 0, 255).astype(np.uint8)
    else:
        u8 = np.zeros(arr.shape, dtype=np.uint8)

    # Skip resampling when `scale == 1.0`.
    if abs(scale - 1.0) < 1e-6:
        return np.ascontiguousarray(u8)

    # Use `skimage.transform.rescale` with `anti_aliasing=True` to match `neun_common/resize.py` verbatim.
    from skimage.transform import rescale

    scaled = rescale(u8, float(scale), channel_axis=None, anti_aliasing=True, preserve_range=True)
    # Round to nearest integer and clamp safely to [0, 255] uint8.
    # DEBUG CHECK: `(2192, 2752)` with `scale=0.5` -> `(1096, 1376)` `uint8`.
    out_arr = np.ascontiguousarray(np.clip(np.rint(scaled), 0, 255).astype(np.uint8))
    return out_arr


def resize_labels_nearest(labels_2d: np.ndarray, target_hw: Tuple[int, int], out_dtype: np.dtype = np.uint16) -> np.ndarray:
    """Resize a 2D discrete integer label/mask array back to `target_hw` using nearest-neighbor only.

    Input:
        labels_2d: 2D integer label or binary mask array at model scale `(h, w)`.
        target_hw: target `(H, W)` shape matching the original input plane.
        out_dtype: numpy unsigned integer dtype (`np.uint16` for AIS instances, `np.uint8` for binary mask).
    Output:
        2D contiguous numpy array of shape `(H, W)` and dtype `out_dtype`.
    Reason:
        Discrete segmentation masks MUST use nearest-neighbor (`order=0, anti_aliasing=False`)
        so label IDs are never blended into invalid intermediate integers (AGENTS.md §12).
    """
    target_shape = (int(target_hw[0]), int(target_hw[1]))
    # Compute the maximum representable value for `out_dtype` (255 for uint8, 65535 for uint16).
    max_val = int(np.iinfo(out_dtype).max)
    if labels_2d.shape == target_shape:
        return np.ascontiguousarray(np.clip(labels_2d, 0, max_val).astype(out_dtype))

    # Exact match to `neun_common/resize.py:labels_to_shape`.
    from skimage.transform import resize

    resized = resize(labels_2d, target_shape, order=0, anti_aliasing=False, preserve_range=True)
    out_lab = np.ascontiguousarray(np.clip(np.rint(resized), 0, max_val).astype(out_dtype))
    # DEBUG CHECK: `out_lab.shape == target_shape` and `out_lab.dtype == out_dtype`.
    assert out_lab.shape == target_shape, f"Unexpected resized label shape: {out_lab.shape} vs {target_shape}"
    return out_lab


def average_decoder_map_sums(
    running_sums: Dict[str, np.ndarray],
    n_models: int,
) -> Dict[str, np.ndarray]:
    """Divide float64 running sums of the 3 UNETR decoder maps by `n_models` and cast back to float32.

    Parameters:
        running_sums: dict mapping each name in `MICROSAM_DECODER_MAPS` to its `float64` sum across models.
        n_models:     positive integer count of averaged fold models.
    Returns:
        dict mapping each map name to its `float32` equal-weight mean (identical to
        `ensemble_test_predictions.py:average_model_outputs`).
    """
    assert n_models >= 1, f"n_models must be >= 1, got {n_models}"
    averaged: Dict[str, np.ndarray] = {}
    for map_name in MICROSAM_DECODER_MAPS:
        arr_sum = running_sums[map_name]
        assert np.isfinite(arr_sum).all(), f"Non-finite values in summed decoder map {map_name!r}"
        mean_f64 = arr_sum / float(n_models)
        averaged[map_name] = np.ascontiguousarray(mean_f64.astype(np.float32))
    # DEBUG CHECK: `averaged["foreground"]` has dtype float32 and values in [0, 1].
    return averaged


def write_minc_like(array_zyx: np.ndarray, reference_image, out_path: str, was_2d: bool) -> None:
    """Write `array_zyx` as a MINC 2 volume preserving the exact spatial header of `reference_image`.

    Parameters:
        array_zyx:       3D `(nz, ny, nx)` numpy label array (`uint8` or `uint16`).
        reference_image: SimpleITK image read from `--in_name` (source of origin, spacing, direction).
        out_path:        destination `.mnc` file path.
        was_2d:          True when the input MINC file was strictly 2D `(ny, nx)`.
    """
    import SimpleITK as sitk

    # Drop the synthetic leading Z axis if the input image itself was 2D.
    to_write = array_zyx[0] if was_2d else array_zyx
    out_img = sitk.GetImageFromArray(to_write)
    # Copy origin, voxel spacing, and RAS direction cosine matrix verbatim from the input scan.
    out_img.CopyInformation(reference_image)
    # Ensure parent folder exists before writing.
    parent_dir = os.path.dirname(os.path.abspath(out_path))
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)
    # Write MINC 2 (HDF5) output via SimpleITK.
    sitk.WriteImage(out_img, out_path)


def run_ensemble_or_dual_inference(
    scaled_planes: Dict[int, np.ndarray],
    target_planes: Sequence[int],
    orig_hw: Tuple[int, int],
    model_type: str,
    checkpoints: Sequence[Optional[str]],
    effective_device: str,
    tile_shape: Tuple[int, int],
    halo: Tuple[int, int],
    foreground_threshold: float,
    want_raw_binary: bool,
) -> Tuple[Dict[int, np.ndarray], Dict[int, np.ndarray]]:
    """Run 1 or K fold models sequentially, average the 3 decoder maps, and compute AIS (+ optional binary raw).

    Action:
      1. Iterates fold-by-fold (`for fold_idx, ckpt in enumerate(checkpoints)`), loading ONE model at a time
         so peak GPU memory stays ~4 GB even for a 5-fold ensemble.
      2. For each target plane, runs `precompute_image_embeddings` + `segmenter.initialize`, copies the 3 raw
         decoder maps (`foreground`, `center_distances`, `boundary_distances`) BEFORE any `generate()` call
         (because `generate()` smooths stored maps in place!), and accumulates `float64` running sums.
      3. Frees each fold model (`gc.collect()` + `torch.cuda.empty_cache()`) before loading the next fold.
      4. After all folds finish, divides the running sums by `len(checkpoints)` -> `float32` mean maps.
      5. Computes:
         - Binary thresholded raw mask (`mean_foreground > foreground_threshold`, `uint8`, nearest-neighbor resized),
         - AIS watershed instance labels via `TiledInstanceSegmentationWithDecoder(predictor=None, decoder=None)`
           using private copies of the 3 averaged maps (`uint16`, nearest-neighbor resized).
    Returns:
        `(ais_labels_by_z, raw_binary_by_z)` mapping each `z_idx` to its full-size `(H, W)` array.
    """
    import torch
    from micro_sam import util as micro_sam_util
    from micro_sam.automatic_segmentation import get_predictor_and_segmenter
    from micro_sam.instance_segmentation import TiledInstanceSegmentationWithDecoder

    # Rewrite retired EBI Embassy S3 URLs to official BioImage.IO Hypha URLs when fetching public models.
    patch_microsam_retired_ebi_urls(micro_sam_util)

    n_models = len(checkpoints)
    assert n_models >= 1, "At least one model entry (None for released weights, or checkpoint path) is required."

    # Running float64 sums per plane: `sums_by_z[z_idx][map_name] = float64 array (h, w)`.
    sums_by_z: Dict[int, Dict[str, np.ndarray]] = {}

    for fold_idx, ckpt in enumerate(checkpoints):
        ckpt_label = os.path.basename(ckpt) if ckpt else "released public weights"
        print(f"[microsam] Loading model {fold_idx + 1}/{n_models} ({model_type}, {ckpt_label}) on {effective_device}...", flush=True)
        # Load predictor (SAM image encoder) + tiled UNETR AIS decoder for this fold.
        predictor, segmenter = get_predictor_and_segmenter(
            model_type=model_type,
            checkpoint=ckpt,
            device=effective_device,
            segmentation_mode="ais",
            is_tiled=True,
        )
        # Verify the segmenter exposes the 3 AIS UNETR decoder maps required for ensemble averaging.
        assert type(segmenter).__name__ == "TiledInstanceSegmentationWithDecoder", (
            f"Expected TiledInstanceSegmentationWithDecoder, got {type(segmenter).__name__}"
        )

        try:
            for z_idx in target_planes:
                scaled_plane = scaled_planes[z_idx]
                print(
                    f"[microsam] Model {fold_idx + 1}/{n_models}: encoding & decoding plane {z_idx} "
                    f"(scaled shape {scaled_plane.shape})...",
                    flush=True,
                )
                # Compute tiled SAM image embeddings in memory (`save_path=None` avoids scratch disk I/O).
                image_embeddings = micro_sam_util.precompute_image_embeddings(
                    predictor=predictor,
                    input_=scaled_plane,
                    save_path=None,
                    ndim=2,
                    tile_shape=tile_shape,
                    halo=halo,
                    verbose=False,
                    batch_size=1,
                    mask=None,
                )
                # Run UNETR decoder over the tiled embeddings and stitch the 3 raw decoder maps.
                segmenter.initialize(
                    image=scaled_plane,
                    image_embeddings=image_embeddings,
                    verbose=False,
                    batch_size=1,
                )
                # Copy the 3 raw maps BEFORE any `generate()` call (`generate()` smooths maps in place).
                state = segmenter.get_state()
                if z_idx not in sums_by_z:
                    sums_by_z[z_idx] = {
                        name: np.array(state[name], dtype=np.float64, copy=True)
                        for name in MICROSAM_DECODER_MAPS
                    }
                else:
                    for name in MICROSAM_DECODER_MAPS:
                        sums_by_z[z_idx][name] += np.asarray(state[name], dtype=np.float64)
                del image_embeddings
        finally:
            # Release this fold's GPU/CPU memory immediately before loading the next fold.
            del predictor
            del segmenter
            gc.collect()
            if effective_device == "cuda":
                torch.cuda.empty_cache()

    # Build one lightweight watershed-only segmenter (`predictor=None, decoder=None`, exact match to
    # `ensemble_test_predictions.py:make_watershed_segmenter`).
    watershed_segmenter = TiledInstanceSegmentationWithDecoder(predictor=None, decoder=None)

    ais_by_z: Dict[int, np.ndarray] = {}
    raw_by_z: Dict[int, np.ndarray] = {}

    for z_idx in target_planes:
        averaged_maps = average_decoder_map_sums(sums_by_z[z_idx], n_models)
        # 1. Binary thresholded raw ensemble prediction (BEFORE `generate()` modifies any array).
        if want_raw_binary:
            raw_scaled = (averaged_maps["foreground"] > float(foreground_threshold)).astype(np.uint8)
            raw_full = resize_labels_nearest(raw_scaled, orig_hw, out_dtype=np.uint8)
            raw_by_z[z_idx] = raw_full
            fg_pixels = int(np.count_nonzero(raw_full))
            print(
                f"[microsam] Plane {z_idx}: raw binary ensemble (threshold > {foreground_threshold:g}) "
                f"= {fg_pixels:,} foreground pixels.",
                flush=True,
            )

        # 2. AIS watershed-separated instance labels (hand `generate()` private float32 copies).
        state_copies = {
            name: np.array(averaged_maps[name], dtype=np.float32, copy=True)
            for name in MICROSAM_DECODER_MAPS
        }
        watershed_segmenter.set_state(state_copies)
        labels_scaled = watershed_segmenter.generate(
            tile_shape=tile_shape,
            halo=halo,
            foreground_threshold=float(foreground_threshold),
        )
        ais_full = resize_labels_nearest(labels_scaled, orig_hw, out_dtype=np.uint16)
        ais_by_z[z_idx] = ais_full
        n_cells = int(len(np.unique(ais_full)) - (1 if (ais_full == 0).any() else 0))
        print(f"[microsam] Plane {z_idx}: AIS watershed separated {n_cells:,} cell instance(s).", flush=True)

    return ais_by_z, raw_by_z


def main() -> None:
    """Parse CLI arguments, load MINC stack via SimpleITK, run native or 5-fold microSAM, write aligned MINC labels."""
    parser = build_parser()
    args = parser.parse_args()

    # Validate inputs before importing heavy PyTorch/micro-sam libraries so CLI errors fail instantly.
    if not os.path.isfile(args.in_name):
        print(f"ERROR: input MINC file not found: {args.in_name}", file=sys.stderr)
        sys.exit(2)
    if os.path.exists(args.out_name) and not args.overwrite:
        print(f"ERROR: output file already exists (pass --overwrite to replace): {args.out_name}", file=sys.stderr)
        sys.exit(2)
    out_raw_name = args.out_raw_name.strip()
    if out_raw_name and os.path.exists(out_raw_name) and not args.overwrite:
        print(f"ERROR: raw output file already exists (pass --overwrite to replace): {out_raw_name}", file=sys.stderr)
        sys.exit(2)
    if not (0.05 <= args.scale <= 4.0):
        print(f"ERROR: --scale must be between 0.05 and 4.0 (got {args.scale})", file=sys.stderr)
        sys.exit(2)
    if not (0.0 < args.foreground_threshold < 1.0):
        print(f"ERROR: --foreground_threshold must be between 0 and 1 (got {args.foreground_threshold})", file=sys.stderr)
        sys.exit(2)

    # Resolve checkpoint(s): explicit `--checkpoints`, `--folds_dir`, single `--checkpoint`, or `[None]` (released public).
    checkpoint_list: List[Optional[str]] = []
    if args.checkpoints:
        for raw_ckpt in args.checkpoints:
            real_ckpt = os.path.realpath(raw_ckpt)
            if not os.path.isfile(real_ckpt):
                print(f"ERROR: checkpoint file not found: {raw_ckpt}", file=sys.stderr)
                sys.exit(2)
            checkpoint_list.append(real_ckpt)
    elif args.folds_dir.strip():
        try:
            checkpoint_list = list(discover_fold_checkpoints(args.folds_dir.strip()))
        except ValueError as dir_err:
            print(f"ERROR: {dir_err}", file=sys.stderr)
            sys.exit(2)
    elif args.checkpoint.strip():
        real_ckpt = os.path.realpath(args.checkpoint.strip())
        if not os.path.isfile(real_ckpt):
            print(f"ERROR: checkpoint file not found: {args.checkpoint}", file=sys.stderr)
            sys.exit(2)
        checkpoint_list = [real_ckpt]
    else:
        checkpoint_list = [None]

    # Configure persistent cache directory BEFORE importing `micro_sam` / `torch` (critical under `--cleanenv`).
    cache_dir = args.cache_dir.strip()
    if cache_dir:
        os.makedirs(cache_dir, exist_ok=True)
        os.environ["MICROSAM_CACHEDIR"] = os.path.join(cache_dir, "micro_sam")
        os.environ["TORCH_HOME"] = os.path.join(cache_dir, "torch")
        os.makedirs(os.environ["MICROSAM_CACHEDIR"], exist_ok=True)
        os.makedirs(os.environ["TORCH_HOME"], exist_ok=True)

    # Import neuroimaging and deep-learning libraries lazily so `--help` stays instant.
    import SimpleITK as sitk
    import torch

    # Select GPU only when requested AND actually visible inside the container (`--nv`).
    effective_device = "cuda" if (args.device == "cuda" and torch.cuda.is_available()) else "cpu"
    if args.device == "cuda" and effective_device == "cpu":
        print("WARNING: CUDA requested but no GPU is visible inside the container; running on CPU.", flush=True)

    # Read input MINC image while keeping full SimpleITK spatial header (origin, spacing, RAS direction).
    input_image = sitk.ReadImage(args.in_name)
    # `GetArrayFromImage` returns `(Z, Y, X)` for 3D volumes or `(Y, X)` for 2D images.
    volume_zyx = sitk.GetArrayFromImage(input_image)
    print(
        f"[microsam] Loaded {args.in_name}: shape={volume_zyx.shape}, dtype={volume_zyx.dtype}, "
        f"spacing={input_image.GetSpacing()}, device={effective_device}, n_models={len(checkpoint_list)}",
        flush=True,
    )

    if volume_zyx.ndim == 2:
        volume_zyx = volume_zyx[np.newaxis, :, :]
        was_2d = True
    elif volume_zyx.ndim == 3:
        was_2d = False
    else:
        print(f"ERROR: expected 2D or 3D grayscale MINC volume, got shape {volume_zyx.shape}", file=sys.stderr)
        sys.exit(2)

    nz, ny, nx = volume_zyx.shape
    target_planes = [nz // 2] if args.plane_mode == "middle" else list(range(nz))

    # Pre-scale each requested focal plane once (reused identically across all folds in ensemble mode).
    scaled_planes = {
        z_idx: rescale_plane_to_uint8(volume_zyx[z_idx], args.scale)
        for z_idx in target_planes
    }

    tile_shape = (int(args.tile_size), int(args.tile_size))
    halo = (int(args.halo), int(args.halo))

    ais_by_z, raw_by_z = run_ensemble_or_dual_inference(
        scaled_planes=scaled_planes,
        target_planes=target_planes,
        orig_hw=(ny, nx),
        model_type=args.model_type,
        checkpoints=checkpoint_list,
        effective_device=effective_device,
        tile_shape=tile_shape,
        halo=halo,
        foreground_threshold=float(args.foreground_threshold),
        want_raw_binary=bool(out_raw_name),
    )

    # Assemble full 3D/2D label stacks matching the exact input voxel shape.
    out_ais_zyx = np.zeros((nz, ny, nx), dtype=np.uint16)
    for z_idx, plane_labels in ais_by_z.items():
        out_ais_zyx[z_idx] = plane_labels

    write_minc_like(out_ais_zyx, input_image, args.out_name, was_2d=was_2d)
    print(f"[microsam] Wrote AIS watershed labels: {args.out_name}", flush=True)

    if out_raw_name:
        out_raw_zyx = np.zeros((nz, ny, nx), dtype=np.uint8)
        for z_idx, plane_raw in raw_by_z.items():
            out_raw_zyx[z_idx] = plane_raw
        write_minc_like(out_raw_zyx, input_image, out_raw_name, was_2d=was_2d)
        print(f"[microsam] Wrote binary raw ensemble mask: {out_raw_name}", flush=True)


if __name__ == "__main__":
    main()
