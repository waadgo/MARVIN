# Changelog

Only MARVIN 1.7.1 is distributed. The earlier versions, under the name MNI DisplayPad and MARVIN 1.0–1.7.0, are
described here for reference; their pages are not part of this release.

## MARVIN 1.7.1 (2026-12-02)

Processing Tools stability fixes (SynthSeg, FastSurferVINN, microSAM) and live-verified paper DOIs + clickable GitHub links across all tools.

- **SynthSeg SimpleITK label conversion fix (`src/launcher/marvin_open.py`):**
  - Fixed `convert_volume_format()` (`simpleitk` bridge) calling `sitk.Round(img)` on integer label maps (which threw `Pixel type: 32-bit signed integer is not supported in 3D by RoundImageFilter` on SynthSeg's `int32` outputs). Now rounds only floating-point inputs (`sitkFloat32`/`sitkFloat64`) and checks min/max with `MinimumMaximumImageFilter` to choose `sitkUInt16` (`[0..65535]`) or `sitkInt32` cleanly without label corruption.
- **FastSurferVINN GPU OOM prevention & speed (`src/launcher/marvin_open.py`):**
  - Changed default `--viewagg_device` to `cpu` (runs all 3 2D CNN planes on GPU while aggregating the 3D float16 probability tensor in system RAM, preventing 21+ GB CUDA OOM crashes on sub-mm scans) and added explicit `--batch_size 1` plus UI controls for both.
  - Added `--no_biasfield --no_cereb --no_hypothal --no_cc` so FastSurferVINN skips slow N4 bias-field correction and unused sub-modules that MARVIN does not load.
  - Under default `vox_size = "min"`, reads NIfTI-1 `pixdim[1:4]` spacing and clamps scans below 0.7 mm (e.g. 0.5 mm RAVEN output) to FastSurferVINN's validated `0.7 mm` training limit with a clear notice (keeping explicit `Exact native (experimental < 0.7 mm)` opt-in via `min_native`).
  - Writes `.nii.gz` directly via `--asegdkt_segfile` + `--conformed_name` for NIfTI and bridged-MINC runs (avoiding `.mgz -> .nii.gz` host conversion failures), and guards against silent empty (`0.0 L`) or CUDA-OOM outputs with a clear diagnostic message (noting FastSurferVINN is T1w-only; use GOUHFI or SynthSeg for T2*/FLAIR).
  - Passed `dry_run=True` during `/api/proc/run` parameter pre-validation so validation never creates stray subdirectories in the output folder.
- **microSAM retired EBI Embassy URL fix & shared weights support (`src/launcher/marvin_open.py`, `recipes/microsam_minc_runner.py`):**
  - Migrated released public `micro-sam` LM weight downloads (`vit_b_lm`, `vit_l_lm`, `vit_t_lm` + decoders) from retired `uk1s3.embassy.ebi.ac.uk` (which resets TLS connections) to official BioImage.IO Hypha (`https://hypha.aicell.io/bioimage-io/artifacts/...`, identical `xxh128` hashes) with 3-attempt retry and live log progress before launching `microsam_minc.sif`.
  - Added zero-copy read-only shared `weights_dir` symlink support (`tools.microsam.weights_dir` in `site_tools.json`) and patched `recipes/microsam_minc_runner.py` for standalone container runs.
- **Triple-verified paper DOIs & clickable GitHub links (`src/launcher/marvin_open.py`, `src/js/42_processing.js`, `recipes/bison.def`, `recipes/bison_runner.py`):**
  - Resolved every DOI across all 8 Processing Tools and MARVIN's About/CITATION.cff references live against Crossref (`doi.org`).
  - Fixed **BISON**'s paper DOI from erroneous `10.1002/mrm.28502` (unrelated placenta QSM paper) to verified `10.1002/mrm.28547` (Dadar & Collins, *Magnetic Resonance in Medicine* 2021;85(4):1881–1894) and fixed its GitHub URL to `https://github.com/VANDAlab/BISON`.
  - Added **GOUHFI**'s published *Imaging Neuroscience* DOI (`10.1162/IMAG.a.960`) and GOUHFI 2.0 arXiv preprint DOI (`10.48550/arXiv.2601.09006`) alongside Zenodo (`10.5281/zenodo.15255556`).
  - Fixed **RAVEN**'s `repo_url` to `https://github.com/waadgo/RAVEN` (previously held the bioRxiv DOI).
  - Rendered clickable, theme-safe high-contrast GitHub repository links right alongside paper DOIs in the Processing Tools card (`src/js/42_processing.js`), `marvin --list-tools`, and `.marvin_proc.json` provenance sidecars.

## MARVIN 1.7.0 (2026-12-01)

Exact UI PNG capture, 3-axis QC montage PNG mode, 3D all-masks + Freeview-style MRI slice underlay, FONDUE v1.6.1 local affine intensity matching, Register visibility & opacity controls, and polished docked UI defaults across all four themes.

- **Exact PNG Capture (`src/js/41_pngexport.js`):**
  - Replaced independent tile clamping and `pad = 0` refitting with exact 1:1 projection of `computeViewMetrics(v)` and uniform grid scaling across both Display (2×2 and maximized single-panel) and Register (all rows, 1–2 collapsed rows, and custom row weights), matching live zoomed/panned views pixel-for-pixel (`meanRGBDiff = 0.00`).
  - Preserves live annotations (crop box, surface outlines, Display tags, Register landmarks) and fixes the fourth-panel intensity profile canvas ID (`#canvasProfilePlot`).
- **Clean View Toggle (`src/page.html`, `src/css/ui50.css`, `src/js/20_ui50.js`, `src/js/03_render.js`, `src/js/35_keys.js`):**
  - Added `#btnCleanView` (and `Shift+H` / `Esc`) to hide all surrounding UI chrome, headers, slice sliders, crosshairs, rulers, and orientation letters in both Display and Register, leaving only the slice/3D views plus a compact floating `#dpCleanRestoreBtn` restore button.
- **3-Axis QC-Style PNG Montage Mode (`src/js/43_qcmontage.js`, `src/page.html`, `src/js/41_pngexport.js`):**
  - Added tabbed `Current View | QC Montage (3-Axis Cuts)` inside `#pngExportModal` and `View ▸ Save QC montage (PNG)…`.
  - Defaults to the exact active **Register Merged** column overlay configuration (or Display layer stack), using strictly active open files (preserving rigid/affine transforms and thin-plate-spline nonlinear warps).
  - Supports Axial/Coronal/Sagittal cuts by either `N slices per axis` or `Every N slices` (with auto-trim of empty outer slices), multi-volume overlay modes (`Opacity overlay`, `Weighted blend`, `Checkerboard`, `Two colours`), and active mask/label/segmentation overlays as `Outline`, `Fill`, or `Fill + Outline` with custom colour (or label LUT) and resolution-independent vector contour linewidth (`0.5–8 px`).
- **3D All-Masks Rendering & Freeview-Style MRI Slice Underlay (`src/js/01d_scene3d.js`, `src/js/32_labelmesh.js`, `src/js/10_boot.js`, `src/js/03_render.js`, `src/js/42_processing.js`):**
  - Added `+ All masks` (3D viewport bar & Objects drawer) and `Render all in 3D` (Processing Tools & Files label details) to extract 3D surfaces for every non-zero mask in the active segmentation (after microSAM + manual editing) or an open label layer in a single O(N) bounding-box pass with worker progress, Cancel, `Show all`, `Hide all`, and `Clear`.
  - Added 3 orthogonal textured MRI underlay slice planes inside the 3D viewport synced live with crosshair, LUT, window/level, transforms, and view mask, with `Slices` toggle, per-axis Sag/Cor/Ax toggles, wire Frames toggle, and 0–100% opacity slider.
- **Register Eye Toggle & Column Opacity Sync (`src/js/24_register.js`):**
  - Added an eye visibility button next to each volume and label filename in Register column headers.
  - Per-file opacity sliders in `Files` now modulate both `Merged` and that volume's own Register column.
- **FONDUE v1.6.1 Integration (`src/launcher/marvin_open.py`):**
  - Updated the Processing Tools FONDUE entry to prefer `fondue_v1_6_1.sif` (with RAVEN v1.6 Step 2 local affine intensity matching enabled by default via `--intensity_matching local_affine` and `--affine_sigma_mm 2.0`, applied before optional `[0, 1]` or `[0, 255]` normalization; backward-compatible fallback with clear notice when running older `fondue_v1_6.sif`).
- **Defaults, Theme Tag Contrast, Docked Top Bar & 4-Position Tool Strip (`src/js/21_settings.js`, `src/js/18_leftbar.js`, `src/js/34_canvasplus.js`, `src/css/ui50.css`):**
  - Default configuration is now `L` text size, `dark` theme, and right bar showing `At the crosshair`, `Colour`, and `Files` collapsed by default.
  - Replaced low-contrast tag colours with semantic theme tokens achieving WCAG ≥ 4.5:1 across all 4 themes (Light theme Processing badges ≥ 7.00:1).
  - Docked `#topBar` full-width flush at the top of the canvas (0 px top/bottom margin, 0 px radius, flush workspace tabs).
  - Made `#toolStrip` dockable in 4 positions (`Top-Left vertical`, `Top-Right vertical`, `Top horizontal`, `Bottom horizontal`) and added a live Mode indicator sign (`DISP` / `SEG` / `REG` / `PROC`) with hover tooltip listing enabled vs unavailable tools.
- **Verification:** `build.py` checks OK; `check_processing.py` 93/93 pass; `check_launcher.py` 299/299 pass; `check_licences.py` 109/109 pass; headless Chrome suites `v17` (28/28), `v17proc` (3/3), `v16` (5/5), `v16proc` (34/34), `v15` (11/11), `v14` (13/13), `v50mesh` (41/41), `v42about` (61/61) all pass with 0 errors.

## MARVIN 1.6.2 (2026-12-01)

Safe, owner-verified discovery of shared read-only lab container hubs during `marvin --update` and first launch.

- **Shared lab container discovery (`src/launcher/marvin_open.py`):**
  - Added bounded, read-only `discover_shared_site_configs()` (zero hardcoded lab paths; scans standard POSIX
    shared roots `/data`, `/shared`, `/projects`, `/opt` depths 0–2 with a 2.5 s budget and <= 400 entries/dir,
    skipping symlinks and world-writable files) to locate readable `marvin_containers/site_tools.json` configs.
  - Wired into `marvin --update` (including invoking the newly installed version's `--sync-site-config` hook
    immediately after replacing files) and interactive `marvin` launch when no `site_config` is configured yet:
    displays the config path, OS `owner:group`, and ready tool count, asks `yes/no` before linking into
    `~/.config/marvin/tools.json`, and persists declined paths (`site_config_declined`) so it never nags twice.
  - `marvin --list-tools` prints a read-only linking tip if a shared lab config is detected and not yet linked.
  - Also checks standard system admin drop-ins `/etc/marvin/site_tools.json`,
    `/usr/local/share/marvin/site_tools.json`, and `/opt/marvin/site_tools.json`.
- **Verification:** `check_processing.py` 92/92 pass, `check_launcher.py` 299/299 pass, `check_licences.py`
  109/109 pass, public-tree `leak_scan.py` 0 leaks.

## MARVIN 1.6.1 (2026-12-01)

Container tag fixes, GOUHFI 2.0.1 runtime & dual-output support, portable shared-lab `site_config` container routing,
standalone BISON container recipe, and upgraded rootless GPU Apptainer recipes.

- **Fixed official upstream container tags & GOUHFI 2.0.1 runtime (`src/launcher/marvin_open.py`):**
  - Updated **GOUHFI** container URI from nonexistent `:latest` to `docker://mafortin30/gouhfi:2.0.1` and added
    automatic MD5-verified multi-archive weight downloads for GOUHFI 2.0 (`gouhfi_2p0_brain_seg.zip` +
    `gouhfi_2p0_parc.zip`, matching Zenodo `17920473`).
  - Fixed GOUHFI 2.0 invocation: `--cpu` (replacing `--device cpu`), `--reorder_labels` (FreeSurfer LUT),
    automatic detection of v2 vs v1 weight folders (`--v1` / `--skip_parc` fallback), and subfolder output discovery
    so MARVIN automatically opens **both** the subcortical segmentation and companion cortical parcellation (`_parc`).
  - Updated **FastSurferVINN** container URI from nonexistent `:gpu-latest` to `docker://deepmi/fastsurfer:cu126-v2.6.1`
    (broad driver >= 525 compatibility; still strictly `--seg_only`).
  - Added `--env PYTHONNOUSERSITE=1` to every Apptainer invocation so host `~/.local/lib/python*` packages cannot
    shadow container Python environments.
  - Corrected **BISON** citation DOI (`10.1002/mrm.28502`, matching `VANDAlab/BISON`), added `--overwrite`, and
    added direct HTTPS `.sif` + `all` target support to `marvin --download-tools`.
- **Portable read-only shared lab container routing (`src/launcher/marvin_open.py`, `src/launcher/install_marvin.sh`):**
  - Added `marvin --set-site-config <file>` (with single-hop pointer support and `site_config_source` tracking),
    `MARVIN_SITE_TOOLS_CONFIG` env override, beside-program `site_tools.json`, and `/etc/marvin/site_tools.json`
    discovery — keeping zero site-specific paths in public MARVIN.
  - `save_tools_config()` never copies shared site entries into `~/.config/marvin/tools.json`, so live updates to a
    shared `site_tools.json` take effect immediately for all lab members without reinstalling.
  - `install_marvin.sh` automatically links a co-located `site_tools.json` when installed from a shared lab folder,
    `marvin --update` keeps and refreshes pointer links via `sync_site_tools_on_update()`, and
    `marvin --download-tools` skips already-ready shared containers unless `--overwrite` is given.
- **Reproducible Apptainer recipes (`recipes/`):**
  - Added `recipes/bison.def` + `recipes/bison_runner.py` (two-stage `micromamba` + `nistmni/minc-toolkit:1.9.18` +
    upstream `VANDAlab/BISON` + `scikit-learn==1.0.2`).
  - Upgraded `recipes/microsam_minc.def` (`mambaorg/micromamba:2.0.5`, `CONDA_OVERRIDE_CUDA="12.6"`, PyTorch 2.7.1
    CUDA 12.6, `micro-sam 1.9`, SimpleITK 2.5) and `recipes/synthseg_apache.def` (`tensorflow/tensorflow:2.10.1-gpu`,
    `keras==2.10.0`) so all recipes build cleanly with `--fakeroot --ignore-fakeroot-command` and zero `apt-get`.
- **Verification:** `check_processing.py` 89/89 pass, `check_launcher.py` 299/299 pass, `check_licences.py` 109/109 pass,
  offline Chrome E2E 100/100 pass, public-tree `leak_scan.py` 0 leaks.

## MARVIN 1.6 (2026-12-01)

MARVIN 1.5 with a new **Processing Tools** workspace tab (beside Display and Register) for running local
deep-learning Apptainer/Singularity containers directly on open MRI and `.mnc` microscopy volumes, with
manual on-demand container management (`marvin --list-tools`, `marvin --download-tools`,
`marvin --register-tool`, `marvin --tools-dir`), automatic GPU detection (`--nv`) and CPU fallback,
transparent MINC 1 → MINC 2 conversion, automatic browser-dropped file staging, instant step-by-step chaining,
one-click **Fine-tune in Display**, and built-in licensing, citations, and provenance.

- **Processing Tools workspace tab (`42_processing.js`, `page.html`, `ui50.css`, `20_ui50.js`, `34_canvasplus.js`, `29_launcher.js`):**
  - Enabled **by default only when MARVIN is opened from the terminal launcher** (`marvin ...`); completely
    hidden when `marvin.html` is opened standalone (desktop offline or iPad), leaving Display and Register
    untouched.
  - Shares Display's slice viewports, open layer list, and segmentation engine with zero duplicate rendering.
  - Supports instant multi-step workflows without reopening MARVIN (for example: open MRI → denoise with
    **FONDUE v1.6** with UI `--axis` & `--batch_size` → **Use as next input** → upsample with **RAVEN v1.6**
    → segment with **GOUHFI**, **FastSurferVINN**, **SynthSeg**, or **BISON**, or segment `.mnc` microscopy
    stacks with native **microSAM** or 5-fold **microSAM_neun** → one-click **Fine-tune in Display** to
    refine masks with Brush/Eraser/Lasso).
  - Supports processing browser-dropped files automatically (`POST /api/proc/stage_input`, private mode-600
    session copy cleaned up on exit) and choosing any existing writable workstation output folder (unless
    `--strict-roots` is passed).
  - Streams finished outputs directly via `GET /api/proc/output?id=<job_id>&index=<k>` (with `/api/path_info`
    fallback for pasted paths), preventing browser tracker blockers (e.g. uBlock Origin Lite blocking
    `/api/stat?`) from causing false disconnects or blocking auto-open.
  - Displays authors, licence, paper DOI links, and one-click **Copy BibTeX** / **Copy all citations** for
    every method.
- **Hybrid, strictly manual container engine (`src/launcher/marvin_open.py` — 7-file updater contract preserved):**
  - **Zero forced or automatic downloads:** installing or running `marvin` never downloads containers; users
    explicitly inspect (`marvin --list-tools`), pull from official upstream registries with `yes/no` prompt
    (`marvin --download-tools [tool ...]`, supports `--dry-run`), or link local `.sif` files already on disk
    (`marvin --register-tool <tool> <path.sif>`, `marvin --tools-dir <dir>`, `$MARVIN_TOOLS_DIR`).
  - Covers 8 initial methods: **FONDUE v1.6** (`--axis`, `--batch_size`, intensity range mode, robust rescale,
    optional custom `.pt`), **RAVEN v1.6** (`--histogram_matching_mode none` enforced, default v1.6 blended
    per-patch + 2 mm smooth local affine), **GOUHFI** (`docker://mafortin30/gouhfi` + Zenodo weights),
    **FastSurferVINN** (`docker://deepmi/fastsurfer`, strictly `--seg_only` so no external license key is
    required), standalone Apache-2.0 **SynthSeg** (`recipes/synthseg_apache.def`), **BISON**, native
    **microSAM (`.mnc`)** (`recipes/microsam_minc.def` + `recipes/microsam_minc_runner.py` with persistent
    public weights cache and optional read-only `.pt` checkpoint), and **microSAM_neun (`.mnc`, 5-fold)**
    (averages all 5 fine-tuned fold UNETR decoder maps sequentially and automatically writes & opens **both**
    the binary thresholded raw ensemble mask `_raw.mnc` and AIS watershed instance mask `_ais.mnc`).
  - Runs containers via `subprocess.Popen(..., shell=False)` with `--cleanenv`, `--nv` when an NVIDIA GPU
    is detected via `nvidia-smi` (automatic CPU fallback otherwise), minimal deduplicated `-B` binds,
    transparent legacy **MINC 1 (NetCDF) → MINC 2 (HDF5)** conversion (preferring host `mincconvert -2` with
    verified RAS-preserving in-container Python `nibabel → SimpleITK` fallback, leaving the original MINC 1
    file untouched and surfacing prominent notices in the UI, live log, and provenance), transparent
    MINC↔NIfTI bridge for NIfTI-only segmenters, live log streaming (`/api/proc/job`), clean process-group
    cancel (`/api/proc/cancel`), overwrite guard (covering companion multi-outputs), and private mode-`600`
    outputs + `.marvin_proc.json` provenance sidecars.
- **Verification (`src/check_processing.py`, `src/tests_v16.js`, `src/serve.py`):**
  - Added 77 Python backend/security/CLI/ensemble checks (`check_processing.py`), standalone + launcher-connected
    offline Chrome E2E tests (`#v16`, `#v16proc` including uBlock Origin Lite compatibility & dual-output
    `microSAM_neun`), real CPU Apptainer smoke tests on both NIfTI and native MINC 1 inputs, and reproducible
    open-source recipes under `recipes/`.

## MARVIN 1.5 (2026-11-27)

MARVIN 1.4 with a comprehensive Registration & Undo/Redo reliability overhaul, explicit separation of Display tag
points (`Tags_for_MarvinDisplay.tag`) vs Register landmarks (`Landmarks_for_MarvinRegister.tag`), live moved/warped
preview inside the moving volume's own Register column, simultaneous N-volume Merged opacity overlays with clear
Active Moving distinction, fixed right-menu per-file opacity sliders, and redesigned high-contrast Inspector
accordion headers with sticky **Collapse all** and **Show all** controls.

- **Robust post-edit automatic saving & lossless `Ctrl+Z` / `Ctrl+Shift+Z` / `Ctrl+Y` Undo/Redo (`27_record.js`, `39_reghistory.js`, `14_align.js`, `25_landmarks.js`, `marvin_open.py`):**
  - Every gesture (drag, slider burst, nudge, landmark place/drag/delete, transform-type switch, Display tag add/drag/rename/delete) commits its exact **post-edit** state to disk automatically (`recCommitStep` + 350 ms slider debounce + synchronous `recFlushPending` before Undo/Redo, pair/workspace switches, and tab unload).
  - Fixed off-by-one `step_count` in `registration.json`, stale `.tag` file resurrection when landmarks are cleared (new safe `mode="delete"` in `/api/history_write`), HTTP 403 after continuing a custom-folder session (`history_session_is_allowed`), and session folder collisions (automatically bumps to `_session2_marvin_reg` if an unresumed session exists).
  - Full `xfm_state`, `warp_state` (including live TPS `follow: true`), `landmarks_state` (including unpaired points, disabled flags, and transform kind), and pair-aware `undo_history` are saved and restored on **Continue** so `Ctrl+Z` works immediately even across reloads.
  - Added a top-level non-overlapping **Resume / Continue** bar (`#sessionResumeBar`) visible even when the Inspector dock is closed, strict volume-fingerprint matching, Draft isolation (Draft starts at identity and shows its own matrix), automatic chain propagation (`#3 → #2 → #1` moves `#3` when `#2` moves and reverses on Undo), and TPS persistence across pair switches.
  - Fixed `safeSaveFile` pre-flight (`38_safesave.js`) to check all sidecar `extraFiles` before writing and added editable folder + `Browse…` in the Save moved volume dialog.
- **Explicit separation of Display Tag Points vs Register Landmarks (`16_open.js`, `08_io.js`, `03_render.js`, `05_input.js`, `01e_ui.js`, `39_reghistory.js`):**
  - 1-volume `.tag` files (`Tags_for_MarvinDisplay.tag`) route automatically to **Display** with visible 2D slice text labels, drag-to-move with the Tag tool (`P`), inline Rename (`✎`) / Delete (`✕`), and automatic disk history in `<scan>_marvin_tags/` (`Tags_for_MarvinDisplay.tag`, `tags.json`, `steps.jsonl`) with full Undo/Redo and Continue restore.
  - 2-volume `.tag` files (`Landmarks_for_MarvinRegister.tag`) route automatically to **Register** (with backward-compatible reading of legacy `landmarks.tag`).
- **Live moved/warped column view, N-volume Merged overlay & working Inspector opacity sliders (`24_register.js`, `12_layers.js`):**
  - When a volume is translated, rotated, or TPS-warped, its own Register column now visibly shows the moved/warped anatomy (with exact native-mm landmark and readout coordinate mapping plus a **Moved / Native** toggle pill on the column header).
  - **Merged** overlays any number of volumes simultaneously (one-click **All (N)** button or **Mix…** `Show all` with true bottom-to-top per-volume **Opacity overlay** or **Weighted %** modes) and clearly identifies which single volume edits move via an amber **MOVING** badge + column highlight, **Set moving** buttons on other volumes, and an **Editing: #M → #T** banner in Merged.
  - Fixed right-Inspector **Files** opacity sliders (live `%` readout + both `input` and `change` listeners) so adjusting per-file opacity immediately updates both **Display** and **Register** (Merged overlays & label columns).
- **Right Inspector accordion redesign (`18_leftbar.js`, `34_canvasplus.js`, `ui50.css`):**
  - Removed single-tab section hiding so every pinned dropdown menu header (`Readout`, `Files`, `Colour`, `Labels`, `Segmentation`, `Numbers`, `Landmarks`, `Steps`) stays visible at all times with a fixed, high-contrast header fill and title colour clearly distinct from inner body text across all four themes (Dark, Light, Dim, High contrast).
  - Pinned a sticky **Collapse all** / **Show all** header bar (`#dpcInsBar`) permanently at the top of the right menu for fast one-click navigation.

## MARVIN 1.4 (2026-11-26)

> **Important safety notice for MARVIN 1.0–1.3 users:** In versions earlier than 1.4, registration steps
> (landmarks, manual alignment nudges, transforms) were kept only in browser memory and were NOT saved
> automatically to disk. Upgrade immediately to MARVIN 1.4.

MARVIN 1.3 with verified automatic on-disk Registration & Segmentation history, non-overlapping yellow
failed-checkpoint warnings, selectable/copyable paths, explicit collapsible multi-volume Registration cards with
extension-preserving filenames, a Global View-Only Foreground/Background Mask, overhauled theme-independent
high-DPI PNG export, fully independent draggable Register label columns, multi-volume Register Merged controls,
and Worked Example 6.

- **Automatic verified on-disk Registration & Segmentation history (`39_reghistory.js`, `09_history.js`, `marvin_open.py`):**
  - `marvin_open.py` now prefers stable port `18765` (stepping up only if busy) so browser origin storage stays
    consistent across launches, and adds verified on-disk history endpoints (`/api/history_probe` performing a real
    atomic write+fsync+unlink test, `/api/history_write` with atomic replace and NDJSON append, mode `700`/`600`,
    byte-count verification, `/api/history_discover` + `~/.config/marvin/history_index.json`, and `/api/history_read`).
  - Every registration step (landmark edit, transform nudge, fit, undo/redo) automatically checkpoints
    `registration.json`, checksummed append-only `steps.jsonl`, `latest.xfm`, `landmarks.tag`, and
    `checkpoints/step_NNNN.json` into `<moving>_to_<target>_marvin_reg/` (via `marvin_open.py` automatically, or via
    a verified Chrome/Edge `showDirectoryPicker` folder). Reopening the scans offers one-click **Continue** restore.
  - Launcher-connected segmentations now also initialize an automatic disk-backed `*_marvin_seg/` folder without
    requiring Chrome's folder picker.
- **Explicit collapsible Registration cards & unambiguous extension-preserving naming (3+ volume support):**
  - The Register Inspector (**Align** tab) displays one collapsible card per **Moving → Target** pair showing Moving,
    Target, transform summary, landmark count, step count, copyable history path, **+ New pair…**, and **Applied /
    Draft** status.
  - Landmarks are strictly pair-scoped (creating a second pair in a 3+ volume session never contaminates the first),
    with a one-click **Copy points from…** helper for shared volumes, chain notes (`#3 → #1` while `#1 → #2`),
    cycle detection & refusal, and safe shared-moving Draft/Applied switching.
  - Default registration filenames preserve extensions unambiguously (for example `volume_ukbb.mnc` →
    `volume_target.nii.gz` writes `volume_ukbb_mnc_to_volume_target_nii_gz.xfm`,
    `volume_ukbb_mnc_to_volume_target_nii_gz_rigid.xfm`, `volume_ukbb_mnc_to_volume_target_nii_gz.tag`,
    `volume_ukbb_mnc_to_volume_target_nii_gz_resampled.nii.gz`, and `volume_ukbb_mnc_to_volume_target_nii_gz_marvin_reg/`).
- **Non-overlapping high-contrast yellow failed-checkpoint warning stack (`#historyWarnBar`):**
  - Whenever ANY Registration or Segmentation disk checkpoint fails or cannot write to disk, a bright yellow alert
    bar appears in normal flex flow directly above `#workspacePanel` (0 px overlap with any slice viewport) with
    attempt counter, timestamp, exact reason, **Choose folder…**, **Save manually…**, and an explicit **Close (`✕`)**
    button per message. Dismissing a message never suppresses future reminders: every subsequent failed checkpoint
    re-pops the warning automatically.
- **Selectable & copyable paths everywhere:**
  - Status toast announcements (`#toastBanner`, now pausing auto-hide while hovered or selected), header path,
    Files paths, Safe Save readouts, Registration cards, and the Versions modal (**Recent saved paths** list) allow
    direct drag-selection (`user-select: text`) and one-click SVG **Copy** buttons.
- **Global View-Only Foreground/Background Render Mask (`40_viewmask.js`):**
  - Inside **Colour ▸ Foreground mask**, choose any open label map or mask volume (even while its visibility eye is
    **OFF**) and set the background across ALL opened volumes, labels, segmentations, Register columns, Merged view,
    and PNG exports to any fixed colour (for example pure white `#ffffff`), without ever modifying voxel data on disk
    or in memory. Orientation letters (`L/R/A/P/S/I`) automatically switch to dark ink on light backgrounds.
- **Overhauled theme-independent high-DPI PNG saving mode (`41_pngexport.js`, `#pngExportModal`):**
  - Dedicated offscreen high-DPI compositor with live preview modal (**View ▸ Save picture (PNG)…**):
    - Uniform logical scaling (`1×`–`4×`, default `2×`) so text height, padding, and colorbar proportions remain
      strictly identical at every resolution.
    - Configurable toggles: **Colourbar & ranges** (default ON), **Histogram per volume** (default OFF),
      **Slice location** (default ON), **Crosshair lines** (default OFF), **Flush zero-gap tiles** (default ON),
      **Row/column filenames** (default ON), **Full paths footer** (`- Volume 1: /path/…`, default ON),
      **Merged mix recipe** (default ON), and **PNG Theme (Dark / Light)** completely independent of the app UI
      theme (never white text on white background).
- **Independent draggable Register `LABELS` columns:**
  - Every visible label map in Register is a first-class column with its own `⠿` drag grip (freely movable to any
    position, including before Target `#1`), independent transform `L.T`, independent **Underlay volume** selector
    (any open volume or Off), and optional **Overlay on host** toggle.
- **Multi-volume Register Merged view (`Mix…` popover):**
  - Click **Mix…** in the Merged header to enable/disable individual volumes and label overlays, adjust `%` weights
    with **Equal %** / **Normalize 100%** / **Target + Moving** buttons, perform true N-volume RGB **Blend**, step
    through all enabled volumes in **Toggle/Flicker** (`1/N … N/N` + **Next ▸** button), and display N-volume
    **Checkerboard** (2, 3, 4+ volumes with adjustable tile size).
- **Critical update support & Worked Example 6:**
  - `make_release.py` adds `--urgency` (`normal` / `critical`) and `--message` fields to `marvin_update.json`;
    `marvin_open.py` surfaces critical banners, re-prompts even if previously declined, and supports `--auto-update` /
    `"auto_update": true` for opted-in lab copies.
  - Added **Example 6: Register two scans with landmarks and automatic history** (`src/examples/ex6_register.jpg`)
    to the built-in **Examples** tab.
- New browser suites `v14` (13 checks) and `v14save` (8 launcher checks + on-disk mode `600` CLI check), expanded
  `check_launcher.py` (294 checks), `check_licences.py` (107 checks), and targeted regression suites passing offline.

## MARVIN 1.3 (2026-11-22)

MARVIN 1.2 with verified safe file saving, the fixed View menu, synchronized Crosshair / Pointer / Both readouts,
workstation path browsing, the Inspector redesign and dedicated Register label columns.

- **View menu fixed & unified verified safe file saving (`safeSaveFile`):** the top-right **View ▾** dropdown now
  renders as a viewport-clamped floating menu (no longer clipped by `#topBar`) and `Save view…` is enabled in
  Register as well as Display. Every file-saving action across MARVIN (PNG picture, view JSON, volume calculator
  outputs, NIfTI/MINC exports, transforms, moved/resampled volumes, landmarks, 3D meshes, colour tables, settings,
  keys and segmentation exports) goes through one confirmation workflow:
  - *Launcher-connected (`marvin_open.py`):* live pre-flight `/api/save_check` (folder existence, allowed root,
    write permission, free disk space, overwrite guard with explicit checkbox), inline `/api/browse` folder picker,
    and atomic temp-file write + `fsync` + mode `600` + post-write byte-count verification.
  - *Standalone Chrome/Edge:* OS Save-As picker (`showSaveFilePicker`) or verified project folder handle with
    post-write byte verification.
  - *Unverified browsers (`file://`, Firefox, Safari/iPad):* explicit warning banner explaining that destination
    and write permissions cannot be verified, copy-ready Local and SSH-tunnel `marvin_open.py` launch commands, and
    an explicit "Download anyway (unverified)" confirmation.
- **Synchronized `Crosshair | Pointer | Both` readout & Register drag fix:** one `Cross | Ptr | Both` toggle
  (default **Both**, persisted in settings) synchronizes the Inspector Readout card, the bottom readout strip and
  the Register column headers. Dragging the crosshair in any Register column now dynamically updates all linked
  columns (including the dragged column itself); hovering projects the pointer across all linked columns when
  *Link crosshairs* is on, and displays `—` on unlinked columns when off.
- **File management, Paste paths & workstation browser:** `marvin_open.py` auto-allows parent folders of CLI files
  when `--root` is omitted (unless `--strict-roots`), adds persistent saved roots (`~/.config/marvin/roots.json`),
  safe folder browsing (`GET /api/browse`), `host:/path` (`workstation:/…`) and escaped-space (`\ `) path normalization,
  and fixes two `NameError` bugs in `serve_root_list` and `handle_open`. The Open Files dialog adds an inline
  **Browse workstation…** picker, content-based label detection, a sticky `Open (N)` footer, fixes the `(name, size)`
  dedup collision, clears stale pasted-path state on reopen, and shows an upfront standalone Paste Paths notice with
  copy-ready Local and SSH `marvin_open.py` commands.
- **Right-bar Inspector redesign & 9 right-bar fixes:** clean flat-hairline Inspector surface (no
  3 px rainbow borders, flattened nested cards, monochrome SVG icons replacing raw emojis), compact `Inspector`
  header (`All` toggle + `Hide`) with workspace tabs (`Files | Colour | Seg | Steps` in Display; `Files | Align |
  Landmarks | Steps` in Register) and `Readout` pinned at the top. Fixes all 9 right-bar bugs: `sec_cross` and
  `sec_labels` registered in `leftBar` with `aria-expanded` and auto-unfold on popover open; `"Bake to base (in memory)"`;
  Display-only `Compare` hidden in Register Columns; Threshold Lock in real file units; `"View Interpolation"`
  tooltip; `Mmin`/`Mmax` moved cleanly below the histogram; deduplicated `#layerValues` and `#btnOverTrans`/`#btnUnderTrans`
  in Mouse layout; `"inspector bar"` wording; reduced bottom margin (`4 px`); crisp tabular-nums readout.
- **Dedicated label columns in Register:** every visible label map opens in its own dedicated Register column
  immediately to the right of its host volume, rendered over a dimmed (~36 % luminance) grayscale copy of the host
  by default, with inline `Underlay: Dimmed / Off`, `Overlay #H: Off / On` (default off so the host scan stays clean),
  and opacity slider controls.
- **Carryover fixes:** signed Register colour-card histograms now start at bin 0; Move/Rotate tooltips reflect
  custom keyboard shortcuts dynamically; Register readout accents use CSS theme tokens.
- **The command `marvin` (2026-11-25/26, launcher only; the page is unchanged):** `src/launcher/install_marvin.sh`
  copies the 7 MARVIN files into `~/.local/share/marvin` (or `--install-dir DIR`; a folder holding other files is
  refused), links `~/.local/bin/marvin` to the copy's `marvin_open.sh`, adds that folder at the end of the PATH
  only when it is missing, and, when no Python 3.8+ is found on x86_64 Linux, shows the commands for a private
  Python and asks yes/no (SHA-256 checked before unpacking). Run with its own folder as `--install-dir` (a git
  clone), it only makes the link. `marvin --help` speaks of `marvin`; `marvin --version` prints the version.
- **Updates from GitHub:** a copy made by the installer asks the GitHub releases at most once a day, only in a
  terminal, whether a newer MARVIN exists, and asks yes/no before downloading it. The archive's size and SHA-256
  are checked, only the 7 known file names are unpacked, and the new `marvin_open.py` is checked before any file
  is replaced; a "no" is remembered for that version. `marvin --update` checks at once. No check with `--png`,
  `--dry-run`, without a terminal, with `--no-update-check`, `MARVIN_NO_UPDATE_CHECK=1` or
  `"check_for_updates": false`; git clones and shared folders are never changed. A `marvin` that links into a
  shared folder this user may only read makes the user's own copy (with the shared `install_marvin.sh`, no
  question) the first time it runs in a terminal, and that copy then updates itself. `src/make_release.py` builds
  the release files (`marvin-<version>.tar.gz`, reproducible; `marvin_update.json`; `marvin.html`).
- New browser suites `v13` (27 checks) and `v13save` (10 launcher checks + on-disk byte/mode `600` CLI check),
  expanded `check_launcher.py` (282 checks, with the installer and the updater in fake home folders against a
  test server on 127.0.0.1), and all earlier browser & CLI suites passing offline.

## MARVIN 1.2 (2026-11-21)

MARVIN 1.1 with fixes and new features.

- **Register, Link zoom on and Link crosshairs off:** moving the crosshair or panning in one view no longer moves
  the other rows or columns; a double-click (zoom reset) does not either.
- **Register starts with Link zoom and Link crosshairs both on.**
- **"Use these colours for all volumes" works from any volume**, also from a Register column's colour card (Same
  numbers, Same percentiles): the colour map, its range, Inv and the colours below Mmin, above Mmax and for NaN go
  to every other intensity volume.
- **Volumes with NaN open** (NIfTI, MINC 1, MINC 2; full and 8-bit mode). NaN is transparent by default or gets a
  colour of your choice; the readouts show "NaN"; histograms and Auto 2–98 % leave NaN out.
- **Colours below Mmin, above Mmax and for NaN** in one place (the Colour card and each Register colour card): the
  end colour, transparent, or a colour of your choice.
- **Volume calculator** (Calc in the top bar): threshold masks (for example `q_fdr < 0.05`), arithmetic with a
  number, volume with volume (for example a map times a mask) and minccalc-style expressions (`A[0] * A[1]`). The
  result opens as the next volume. Opened through `marvin_open.py`, it is saved next to the source file (an
  existing file is replaced only with Overwrite; readable only by you, like `--png` pictures); otherwise it is
  downloaded.
- **Register rows:** choose which planes are shown (one, two or all three).
- **Status box:** messages show in a small box in a strip at the bottom of the window, with the hint and the
  readout, never over a picture (it was a banner at the top centre).
- **Calmer look:** neutral grey surfaces with one steel-blue accent; no pulsing dot, no blur behind dialogs, no
  glow on sliders; section and card titles in normal case.
- **Fixes:** a narrow window (for example 0 to 0.05) is no longer widened; a Register colour card refuses a
  minimum at or above the maximum; Auto 2–98 % and Same percentiles leave out the zero background of signed maps
  (for example −1 to 1).
- New browser suite `v12`, with a save through the launcher checked on disk; the earlier suites pass.

## MARVIN 1.1 (2026-11-16)

MARVIN 1.0 with launcher options and saved pictures and views.

- **Launcher options per file** (`marvin_open.py`): `-v` scan, `-l` label map, `-s` segmentation to edit, each
  before its file; `--lut <table>` for the label map before it, `--colormap <name>` and `--opacity <0-1>` for the
  file before them. See `marvin_open.py --help`.
- **Label maps found by themselves:** a file given without `-v`, `-l` or `-s` opens as a label map when its name
  has a label word (seg, segmentation, label(s), mask(s), aseg, aparc, dseg, parc, atlas; whole words, "roi" is no
  longer one) and its values are whole numbers, or, with no such word, when its contents look like a label map:
  stored as integers, whole values, at most 1,000 values, 0 the most frequent, and at least 60 % of neighbouring
  voxels equal. In 8-bit mode only the name decides. If only label maps are opened and no scan is open, the first
  one is opened as the scan, with a note.
- **`--view <file>`** opens a saved view (crosshair, zoom and framing in world mm, layout) after the files.
- **`--png <file>`** writes a picture of the views, as on screen, then the launcher stops (no click needed). It
  exits with an error when no picture comes within 120 s; an existing file is replaced only with `--overwrite`.
- **View menu** (top bar, and the menu of each view): **Save picture (PNG)…** (the views, crosshair, letters,
  label maps and a colour bar of the scan), **Save view…** and **Open view…** (a small `_view.json` file).
- New browser suite `v11` (two window sizes and the launcher) and `check_launcher.py`; the earlier suites pass.

## MARVIN 1.0 (2026-11-16)

MARVIN 1.0 is the successor of MNI DisplayPad 5.0d: the same app under a new name, with the version numbers
starting again at 1.0. Earlier versions keep the name MNI DisplayPad. The app works as 5.0d did, except for the
points below.

- **New name:** MARVIN ("Walter's MAgnetic Resonance images Visualization INterface") on the page, in the About
  tab, in saved files (`marvin_settings.json`, `marvin_keys.json`) and in the launcher (`marvin_open.py`, `.sh`).
  Settings, keys, pen choice and layout made with 5.0d in the same browser are copied once; 5.0d projects,
  versions and remembered folders keep working. The 5.0d launcher (`displaypad_open.py`) and pages of the old
  name (`mni_displaypad*.html`) are not recognised: replace them by hand with `marvin_open.py` and `marvin.html`.
- **No FreeSurfer data inside:** the built-in FreeSurfer label table and the Freeview colour maps Heat, GE color,
  NIH and PET are removed. Load your own `FreeSurferColorLUT.txt` once: MARVIN remembers the last colour table
  you loaded. Colour maps saved by 5.0d switch to the nearest one left, with a note.
- **Jet and Turbo** (menu group "Other"): Jet is Matplotlib's table, Turbo Google's (the same colours as before).
- **Styling compiled at build time** (Tailwind CSS 3.4.17): the page looks the same and no longer carries the
  407 KB Tailwind script.
- **Licences and citations:** every third-party notice in the About tab and in `THIRD_PARTY_NOTICES.md`;
  references for the methods and colour maps; `CITATION.cff`.
- 42 browser suites and the command-line checks pass offline (on a Linux workstation).

## 5.0d (2026-11-15)

Stage D of version 5.0: a cleaner interface and the four requests of Nov 12; the final 5.0 still comes after a try
on a real iPad.

- **Register follows the Files list and the colour map** (the two 5.0c known issues are fixed): the columns stand in
  file-number order and change at once with a new order, colour map or window; a grip ⠿ on each column head
  reorders the files everywhere; T and M buttons pick the target and the moving volume.
- **File numbers everywhere:** "#2 rB.nii.gz" in the Files list, chips, value list, status line, Steps and Register;
  #1 is the bottom row of the Files list. Register's values are live at each column's crosshair and under the
  pointer.
- **Label files in Register:** each label file sits on its scan (same grid, or chosen with "Sits on"), is drawn on
  that column and in Merged with its own colours, and moves with the scan's transform; a ⚠ and "Give … the
  transform of …" when the two transforms differ. The host is a new optional key in `project.json`.
- **Pasted full paths:** Windows `K:\…`, `\\server\share`, WSL `/mnt/k/…`, `file:///`, quotes and `.csv` columns;
  "Allow a folder…" once, then every listed file below it opens; a Details fold with "Copy details".
- **Launcher** `launcher/displaypad_open.py` and `.sh` (Python 3.8+, standard library): opens the page with the files
  named in a terminal or in a `.txt` / `.csv` list, with no folder question, also over an ssh tunnel; loopback
  only, with a random key. (In MARVIN 1.0: `launcher/marvin_open.py` and `.sh`.)
- **The transform types of MNI `register`:** a Type menu with 6, 7, 9, 10 and 12 parameters and the thin-plate
  spline, `tagtoxfm`'s flag for each, greyed types with the reason, and a Parameters fold.
- **Thin-plate spline, full:** the moving volume is shown warped in Display and Merged and follows the landmarks
  after Apply; leave-one-out errors; the `.xfm` is MINC's own spline (read by `mincresample`); Resample & save.
- **Your own keys:** Settings ▸ Keys for all 64 keyboard actions (Swap / Replace / Cancel, refused browser keys,
  reset, export and import as `displaypad_keys.json`); new tool keys H, D, P, E, O, F, Shift+F, W, R; every 5.0c key
  keeps its meaning. (In MARVIN 1.0 the file is `marvin_keys.json`.)
- **New look of the Mouse layout (style D "Canvas+"):** file chips in a top bar, a tool rail with key badges, cards
  that pin into a column at the right (presets Minimal and Everything, `\` hides them, a drawer below 1,000 px), a
  hint and a readout at the bottom, view buttons on hover, Help ▸ What is what, a five-card start screen. Display
  with three volumes shows 61 words (5.0c: about 300). The Touch layout keeps the 5.0c look.
- **Colour cards per Register column** and **Use these colours for all volumes** (same numbers in the file's units,
  or same percentiles), undone in one step.
- 41 browser suites (1,786 checks) and the command-line checks pass offline (on a Linux workstation); the spline
  matches `mincresample` (correlation 1.00000000).

Known issues (to check at the try-out):

- Not tried on a real iPad, a Mac or a non-US keyboard; the pasted `K:\…` test and the launcher over an ssh tunnel
  are still to be repeated by hand.
- `project.json` does not keep landmarks, the crop box, warps or surfaces; the tips of Move and Rotate do not follow
  changed keys.

## 5.0c (2026-11-12)

Stage C of version 5.0 and the fixes and features asked for after 5.0b; the final 5.0 comes after a try on a
real iPad.

- **Fixes and features asked for after 5.0b:** a section header only folds its section (Display: Segmentation; Register: Transform and
  Landmarks); Fine-tune by hand works (drag in Merged); one **Steps** record of transform, landmark and tag-point
  steps with Undo / Redo and a click to go back or forward; tips say what cannot be undone (removing a landmark
  or a tag point now can be); Open ▸ Paste a list of paths… (or a `.txt` / `.csv` file); Settings ▸ Register
  columns (1 to 12, default 6); new volumes keep their background voxels and "ignore zeros" starts off.
- **3D view in world mm:** camera with Fit, zoom towards the pointer, pan and pinch; smooth, closed label
  surfaces by marching cubes in a worker, rebuilt after each saved version; export as MNI `.obj`, FreeSurfer
  surface or STL.
- **Surface files:** FreeSurfer, GIFTI and `.obj` surfaces in 3D and as outlines on the slices, placed with their
  footer, transform or VolGeom (or a chosen volume); curvature, thickness and `.annot` colours. `.mgh` / `.mgz`
  volumes open too.
- **Intensity profile:** the stretches of the line inside the current label are shaded in its colour.
- **`.tag` export** readable by MINC's tools.
- 28 browser suites (1,077 checks) and the command-line checks pass offline (on a Linux workstation).

Known issues (from the hand test of Nov 12; both fixed in 5.0d):

- Register does not follow a new order of the Files list, and a column's colour bar does not follow a colour
  map change, until you switch to Display and back.
- Open ▸ Paste a list of paths asks for a folder; on a Windows PC a `K:\…` path did not open.

## 5.0b (2026-11-12)

Stages A and B of version 5.0; stage C is still to come.

- **New interface.** Display | Register switch (T), one tool strip with one active tool, a hint line, a slice
  bar beside each picture, right-click / long-press menus, a shortcut sheet (`?`), a start screen, Touch and
  Mouse layouts, and Settings (themes, text size, crosshair, colour map of new volumes, mouse wheel).
  New volumes open gray at 100 %.
- **Display grid:** without a segmentation, the finest voxel step of the visible volumes, so a 1 mm and a
  0.3 mm scan are both sharp in either opening order (Settings ▸ Display grid; "First or chosen file" = 4.6).
- **Register columns:** one column per volume on its own voxels plus Merged (blend, checkerboard, two colours,
  flicker); per-volume colour bar; Link crosshairs and Link zoom; rows can be resized by dragging their gap;
  Columns | 2 × 2 switch.
- **Landmarks** (K): point pairs, rigid / 7 / 9 / 12-parameter fits with leave-one-out errors, Apply, .tag and
  .xfm read and save.
- **Crop box** in the views only (no voxel changes, with undo); **intensity profile** with values and positions.
- **Removed:** the Oblique Plane and the features that only acted on the demo phantom.
- 25 browser suites (923 checks) and the command-line checks pass offline.

## 4.6 (2026-11-10)

- **Every transform is seen on screen.** While the Transform section is open the views are fixed in the world
  (Transform view): − / +, sliders, typed numbers, arrow buttons and hand drags move the selected file on
  screen, and the other files stay where they are.
  - This holds for the segmented volume too: it moves together with its labels. Before, with a segmentation
    open, the views followed the segmented volume, so moving it changed nothing on screen.
  - Closing Transform brings back the painting view (the views follow the segmented volume, so the brush lines
    up with the label voxels). The move is kept, and a message says so.
  - While the segmented volume is shown moved, the brush, eraser, fills, lasso and Clone / Clear slice pause,
    with a message. Edits that do not use the screen (relabel, dilate / erode, clear all) still work.
- The Oblique panel shows a moved view-grid volume and its labels moved. The status bar's label value follows
  the moved labels.
- New test suite `v46` (checks the canvas pixels). All 18 browser suites and the command-line checks pass
  offline.

## 4.5 (2026-11-10)

- **Numbered labels:** a new segmentation on a real scan starts with Label 1 … Label 6 (the same colours, no
  anatomical names), also when it starts from a labels file without a colour table. A table you changed, a
  label map's colours or a colour table that came with the file is still used as before. The demo volume keeps
  its example names.
- **X** switches between the brush and the eraser (from any other tool it picks the eraser).
- New test suite `v45`. All 17 browser suites and the command-line checks pass offline.

## 4.4 (2026-11-10)

- **A project folder is never created quietly.** If a project folder was renamed, moved or deleted in
  Explorer, DisplayPad stops writing to disk and says "Project folder not found"; edits stay in browser storage.
  - **Find project folder…** accepts a folder only if its `project.json` belongs to the segmentation.
  - Before, the next save created a new folder with the old name, so the project was split in two.
- **Rename…** (Segmentation section and Versions) renames the project folder, the labels file, the colour table
  and the name together; version files keep their names; `history.jsonl` records it.
  - Chrome has no `move()` for folders, so the folder is copied, every file is checked byte for byte, and only
    then the old folder is removed.
- **Default name** of a new segmentation: the scan's name + `_seg`, also when it starts from a labels file.
- The Segmentation section shows the project folder's full path, with Copy path. Versions shows the folder of
  every other segmentation.
- **Typed Mmin / Mmax:** click, type, Enter; ↑ / ↓ step to the next round value (Shift: ×10); Esc cancels.
  Values beyond the scan's range are allowed, and the colour bar widens.
- New **Examples** tab: 5 step-by-step examples with screenshots of synthetic volumes.
- `v4.4 · © 2026 Walter Adame Gonzalez` beside the version; a small **Memory** text (DisplayPad's own count, in GB).
- New test suite `v44`. All 16 browser suites and the command-line checks pass offline.

## 4.3 (2026-11-10)

- **Mouse wheel = zoom.** The wheel and two-finger trackpad scroll now zoom around the pointer and never change
  the slice.
  - One notch zooms exactly ×1.25, at once, with no smoothing.
  - The fading "momentum" tail that trackpads send after the fingers stop is dropped, so the zoom stops at once.
- **Slices with the keys only:** ↑ / ↓ (Shift: 10 slices) and + / −. ← → and Page Up / Page Down no longer change
  the slice (they still move a layer during hand alignment).
- **Full paths.** A browser never tells a page where a folder is, so DisplayPad asks once for a folder's full
  path and keeps it.
  - Every file inside that folder, and every folder above it, then shows its full path.
  - Full paths are shown in the version-saved message, Versions (with Copy path), the status chip, the New
    segmentation dialog, the Files section, transform saves and Save moved volume.
  - Downloads say they went to the browser's download folder.
- Long messages wrap and stay on screen longer.
- New test suite `v43`. All 15 browser suites and the command-line checks pass offline.

## 4.2 (2026-11-10)

- New **About** tab, next to Workstation and Instructions. It holds:
  - the author, copyright and how to cite;
  - the MIT License;
  - the references for MINC / minc-toolkit and FreeSurfer;
  - a table of the third-party parts inside the page, with their full licence texts.
- `THIRD_PARTY_NOTICES.md` is written by the build from the same source as the tab.
- Shortcuts pause while the About tab is open.
- New test suite `v42about`. All 14 browser suites and the command-line checks pass offline.

## 4.1 (2026-11-10)

- **Orientation:** every file is shown in standard neurological orientation, by axis swaps and flips only.
  - Orientation letters at the view edges.
  - Plane names: Sagittal · YZ, Coronal · XZ, Axial · XY.
- **Left bar:** a resizable left bar with Files, Visualization, Transform and Segmentation sections. The Files
  list follows Freeview's order.
- **Controls:**
  - − / + step buttons beside every slider;
  - a view frame fixed in the world;
  - automatic slots #1, #2, … for each open file.
- **Save moved volume:** saves a moved file in three modes. The default is resampled onto the reference grid.
- Workstation and Instructions are now real tabs, with a shared outline.

## 4 (2026-11-10)

- Label maps with colour tables: FreeSurfer, ITK-SNAP, BIDS, CSV, JSON.
- Affine transforms: move and rotate by hand, the 4×4 matrix, undo / redo.
  - Load and save MINC `.xfm`, FreeSurfer `.lta`, ITK/ANTs `.txt`, FSL `.mat`.
- Several files at once, shown as layers. The Open dialog lists each file's role and memory.
- Opens as a viewer. A new segmentation creates a project folder next to the scan, with autosave every 1–30 min.
- 8-bit compact mode for large volumes on mobile devices.
- One self-contained file that works offline: the libraries and fonts are inside the page.
- The Instructions tab was rewritten.

## 3.1 (2026-11-10)

- Any number of labels:
  - a Labels window with search and filters;
  - label tables in four formats;
  - 32-bit label IDs;
  - a scrolling quick bar.
- 25 colour palettes.
- Inputs no longer overlap.
- Fix for the "Array buffer allocation" error.
- Version history and backups.

## 3.0

The original page.
