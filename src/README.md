# MARVIN 1.0 (successor of MNI DisplayPad 5.0d): build sources and tests

The app is one HTML file, `dist.html`, made by `build.py` from `page.html`, `css/` and `js/`. The file has
no outside dependencies: the libraries and fonts in `vendor/` are copied into it, so it opens without internet.
Since v5.0 the page is edited directly (no more v3.0 page patched by text replacements).

## Rebuild

Needs Python 3 and nothing else.

```
cd <this folder>
python3 build.py          # writes dist.html (self-contained, about 4.3 MB) and THIRD_PARTY_NOTICES.md
python3 build.py --cdn    # the same, but loads the libraries from their CDNs
python3 mktest.py         # test.html and test_ipad.html (dist.html + the test files)
```

`build.py` stops with "PROBLEMS:" when a function is defined twice, an id or function is used but not
defined, or a vendor file's SHA-256 differs from the one recorded in `vendor_inline.py`.

## What is where

| Path | What |
|---|---|
| `page.html` | the page: head, markup of every panel and dialog, the Instructions text. Markers: `<!--@@include css/…@@-->`, `<!--@@include js/*.js@@-->`, `<!--@@themes@@-->`, `<!--@@jsfive@@-->`, `<!--@@examples_panel@@-->`, `<!--@@about_panel@@-->`, `@@VERSION@@` |
| `css/app.css` | the styles up to v4.6 (colours as theme variables since v5.0) |
| `css/ui50.css` | v5.0 interface: workspaces, top bar, tool strip, slice bar beside the picture, start screen, menus, status line, Settings, Touch layout |
| `themes.py` | Tailwind colour scales as CSS variables, and the four themes (Dark, Light, Dim, High contrast) computed from the dark palette in OKLab with text-contrast floors; `python3 themes.py --check` prints a few values |
| `js/00_head.js` … `js/01f_lut_tables.js` | the v3.0 code that is still used (state, demo phantom, views, 3D scene, small UI functions, colour tables). MARVIN 1.0: `01g_fs_lut_subset.js` (FreeSurfer label table) was removed; `01f_lut_tables.js` has Matplotlib's jet and Google's Turbo |
| `js/00a_storage_names.js` | MARVIN 1.0 (rename to MARVIN): the browser-storage names `marvin-*` and the one-time copy of the 5.0d entries `mni-displaypad-*` |
| `tailwind_css.py`, `tailwind/` | MARVIN 1.0: compiles the page's Tailwind classes into CSS at build time (tailwindcss 3.4.17, `cd tailwind && npm ci --ignore-scripts` once); replaces the Play CDN script |
| `check_licences.py` | MARVIN 1.0: checks that a built page and `THIRD_PARTY_NOTICES.md` carry every licence notice, and that no FreeSurfer data is left |
| `js/01_core.js` … `js/10_boot.js` | v3.1 modules: labels, palettes, rendering, editing, input (v5.0: one input table, Ctrl + drag pans with either button, two-finger pan), menu, file reading, history (versions), start-up |
| `js/11_xfm_math.js` | 4×4 matrices; MINC `.xfm`, FreeSurfer `.lta`, ITK `.txt`, FSL `.mat` reading and writing |
| `js/12_layers.js` | the Files list (v5.0: drag handle, drop line, Esc cancels, order saved in `project.json`), opacity, checkerboard, label maps with colour tables; every volume opens in gray. v5.0d: file numbers by place (`layerSlot`: #1 = the bottom row, D12), `fileTag` / `fileTagText` for every name on screen, the value list `valueRows` shared by the Files list, the At the crosshair card and the readout (WP1c), "Sits on" and the WARPED / ⚠ badges, `L.givenPath` in the tip |
| `js/13_volwrite.js` | NIfTI and MINC 1 writers, resampling |
| `js/14_align.js` | the Transform tools (Register workspace in v5.0): Move / Rotate, numbers, undo, command lines, Save moved volume; v5.0d: the Numbers card of style D, spline `.xfm` files, Resample & save onto a warp's target |
| `js/15_project.js` | New segmentation dialog, project folders |
| `js/16_open.js` | Open dialog: file roles, memory estimate, 8-bit compact mode |
| `js/17_pencil.js` | Apple Pencil: hold-to-erase, pressure |
| `js/18_leftbar.js` | left bar (Touch layout) and dock of pinned cards (Mouse layout, v5.0d): its sections, resizable width (220–560 px, 292 px at first) |
| `js/19_window.js` | typed Mmin / Mmax, colour bar drag, memory text |
| `js/20_ui50.js` | v5.0: Display / Register workspaces, tool strip, hint line, start screen, Help menu, shortcut sheet (`?`), right-click / long-press menus (v5.0d: Remove the warp), large view, Touch / Mouse layouts |
| `js/21_settings.js` | v5.0 Settings: theme, text size, layout, crosshair, slice background, Display grid, colour map of new volumes, wheel, minutes between versions, volumes side by side in Register; reset, export / import (one JSON file); v5.0d: the tabs General / Keys and Layout ▸ Pinned cards |
| `js/22_lm_math.js` | v5.0 stage B: landmark fits (rigid 6, rigid + one scale 7, rigid + three scales 9, affine 12) with leave-one-out errors; MNI `.tag` reading and writing (Volumes = 2: target in volume 1, moving in volume 2, as `tagtoxfm` reads it). v5.0d (WP4, WP5): the 10-number fit (`tagtoxfm -lsq10`), the thin-plate spline (`lmFitTps`, `tagtoxfm -tps`), `LM_KIND_INFO` / `LM_KIND_ORDER` (register's six types in its order), `LM_MIN_POINTS`, the parameters of a fit; `check_lm.py` |
| `js/23_warp.js` | v5.0d (stage D, WP5): warped layers. A thin-plate spline (fitted from the landmarks with `lmFitTps` of `js/22_lm_math.js`, or read from a MINC `.xfm`) drawn on the target's grid in Display and Register (`L.warp`, `L.warpMap`; the 3D view stays unwarped), Undo / Redo through the step record, Remove the warp, the warp refitted while the landmarks change, its inverse for the Merged landmark dots; resampled with `resampleSpec` (`js/13_volwrite.js`); `check_tps.py` compares the page's resampled file with `mincresample` |
| `js/24_register.js` | v5.0 stage B: the Register columns (one per visible volume on its own voxels, plus Merged: blend, checkerboard, two colours, flicker), colour bar and popover per column, target badge, Link crosshairs, Link zoom, row order, profile row, row heights (drag the gap between two rows), fixed column heads, redraw on resize (ResizeObserver), Columns / 2 × 2 switch (in the tool strip). v5.0d: columns in the Files order with a grip and Move left / right (WP1), one moving volume everywhere, T / M on the heads, column colour cards, label files on their host volume (`L.hostId`, WP1b) |
| `js/25_landmarks.js` | v5.0 stage B: tool K (place and drag points in the columns), the landmark table (errors, leave-one-out, worst row, on / off, names), Apply into the Transform machinery, Read / Save `.tag`, Save `.xfm`. v5.0d: the Transform type menu (register's six types, greyed with the reason, the 3-pair note), the Parameters fold, Apply of a spline as a warp |
| `js/26_crop.js` | v5.0 stage B: the crop box, in the views only (no voxel changes, nothing saved contains it), moved and resized in any view, undoable, the same world box in every space |
| `js/27_record.js` | v5.0c (the 5.0c request list): one record of the transform, landmark and Display tag-point steps, with Undo / Redo and a click on a step to go back or forward to it; v5.0d: the warp in a transform step, the area "colours" |
| `js/28_pathlist.js` | v5.0c (the 5.0c request list): Open dialog ▸ Paste a list of paths… (new lines, commas, semicolons, tabs or spaces; or a `.txt` / `.csv` file), resolved inside folders picked once. v5.0d (WP2): any folder above the files can be allowed (no typed path), UNC / `file://server/` / WSL `/mnt/k/` paths, csv / tsv header lines, `#` comments, Allow … again, the Details fold and Copy details |
| `js/29_launcher.js` | v5.0d (stage D, WP3): the page side of the launcher: with `launcher=<key>` in the address, the files of `/api/list` opened at start (their real paths as `L.givenPath`), pasted paths asked from the launcher (`/api/stat`, `/api/path`) before any folder question, a sentence when the launcher is gone, refuses the key or is another program |
| `launcher/marvin_open.py`, `launcher/marvin_open.sh` | v5.0d (stage D, WP3): the launcher (standard-library Python and its Bash wrapper); `check_launcher.py` tests it on the command line |
| `js/30_mcubes.js` | v5.0c (plan 6.3): marching cubes of one label (0/1 mask at level 0.5, optional Gaussian smoothing), closed and outward-facing, run in a worker; pure functions; `check_mcubes.py`, and in node `stagec_modules/test_mcubes_node.js` |
| `js/31_surf_io.js` | v5.0c (plan 6.5): readers and writers for FreeSurfer surfaces (with the volume-geometry footer and c_ras), curv / thickness, `.annot`, GIFTI, MNI and Wavefront `.obj`, binary STL, `.mgh` / `.mgz`; pure functions; `check_surf_io.py`, and in node `stagec_modules/test_surf_io_node.js` |
| `js/32_labelmesh.js` | v5.0c (plan 6.3, 6.4): "+ Label surface" in 3D, automatic update after each saved version, export as MNI `.obj`, FreeSurfer surface (scanner RAS through the footer) and STL |
| `js/33_surfaces.js` | v5.0c (plan 6.5): surface files in 3D (world mm) and as outlines on the slices, placement (footer, scanner transform, VolGeom, a chosen volume when there is no footer), colours from curv / scalar maps / `.annot`, the Objects rows and ⋯ menu |
| `js/34_canvasplus.js` | v5.0d (stage D, WP6): style D "Canvas+" of the Mouse layout: file chips in the top bar, tool rail with key badges, cards (`DPC_CARDS`) as pop-overs or pinned in the dock, the Show menu and its presets (storage key `mni-displaypad-layout`), the drawer below 1,000 px, the palette and readout of the bottom band, the At the crosshair card, Save ▾ of Register, "Use these colours for all volumes" (`dpcUseColoursForAll`), Help ▸ What is what |
| `js/35_keys.js` | v5.0d (stage D, WP1d): one table of 64 keyboard actions (`ACTIONS`; 63 in WP1d, then `layout.dock` of WP6) with their default keys, Settings ▸ Keys (change, add, reset, Swap / Replace / Cancel, refused keys, search, export / import `displaypad_keys.json`; storage key `mni-displaypad-keys`); every place that shows a key reads the keymap |
| `js/36_viewstate.js` | MARVIN 1.1: the View menu: Save view / Open view (`_view.json`, kind "marvin-view" version 1: crosshair, zoom and framing of each view in world mm, layout; `collectViewState`, `applyViewState`) and Save picture (PNG) (`composePicture`: the visible view canvases, the 3D view drawn just before, a colour bar of the scan; also sent to the launcher for `--png`) |
| `examples.py`, `examples/` | the Examples tab (text and screenshots made from synthetic volumes; the screenshots date from v4.5) |
| `about.py`, `licenses/` | the About tab: author, licence, references, third-party table and every licence text; also writes `THIRD_PARTY_NOTICES.md` |
| `jsfive_patch.py`, `vendor/jsfive-0.4.2-hdf5.js` | HDF5 reader for MINC 2, patched for libminc files |
| `vendor/`, `vendor_inline.py` | Tailwind 3.4.17, three.js r128, pako 2.1.0, Lucide 0.469.0, Inter and JetBrains Mono fonts, with their hashes and licences |
| `jsstrip.py` | helper for the "called but defined nowhere" check |
| `env.sh` | platform settings for the test, screenshot and check scripts (sourced): Windows Chrome from WSL, or Google Chrome on Linux; Python, FreeSurfer, MINC and ANTs paths (found on the PATH; a machine's own paths go in a private `env.local.sh` beside it, which git ignores); `DP_XL_SIZE` |

## Tests

The tests run on Windows Chrome from WSL or on Google Chrome on Linux.
`env.sh` picks the platform and gives `runtest.sh`, `shot.sh`, `shot_live.sh` and the check scripts their paths;
each value can be overridden before a run (see the comments at the top of `env.sh`).

```
python3 mktest.py                       # test.html and test_ipad.html from dist.html
fspython mkdata.py testdata             # synthetic volumes (add --big for the 500³ volume, 80 MB)
fspython mkdata41.py testdata           # v4.1: the same volumes in LIA, PSR, LAS, oblique and MINC voxel orders
fspython mkdata50.py testdata           # v5.0 stage B: g1mm / g03mm (Display grid), rA / rB / rC + true .xfm + landmarks (Register); 5.0c: rB.mgz
"$DP_PYTHON" mkdata50d.py                # v5.0d: testdata/launcher/ (a name with space # & + %), tps_target / tps_moving (.nii.gz, .mnc) + tps_landmarks.json (a known bend)
"$DP_PYTHON" mkdata11.py                # MARVIN 1.1: testdata/v11/ (label maps and scans in several voxel orders and types, .mnc copies with nii2mnc, a colour table, a view file, v11_expected.json = the label-rule numbers of the reference function)
FRESH=x ./runtest.sh basic 150          # one suite (after build.py and mktest.py); the result is in test_log.txt
FRESH=x OFFLINE=1 ./runtest.sh v50d 300 # one suite with the network blocked, as the full run does
./run_all_offline.sh                    # every suite with the network blocked, then the CLI checks (about 30 min on a Linux workstation)
```

The CLI checks need a Python with nibabel, NumPy and SciPy: `export DP_PYTHON=/path/to/that/python3`
before `./run_all_offline.sh` (otherwise they stop with "No module named nibabel"). Each suite writes one line
`<name>: <n> pass, <f> fail` into `all_results_offline.txt`, each CLI check one line `cli_<name>: …`; the last line is
`ALLDONE`.

- **Server.** `serve.py` listens on 127.0.0.1 only. It serves this folder and `testdata/`, and saves the files the page uploads under `testout/`; v5.0d: it also answers the launcher's `/api/*` routes with `launcher/marvin_open.py`'s own `respond()` (files rA, rB; `--root testdata/`; key `TEST_LAUNCHER_KEY`) for `#v50d=launcher` on `test.html?launcher=<key>`.
- **Chrome profiles.** Each run uses a temporary profile named `dp_test_profile_*`. Only Chrome processes with that name in their command line are stopped.
- **Suites:** `basic`, `v4xfm`, `v4xfmload`, `v4proj=nii.gz`, `v4proj=mnc`, `v4mnc`, `v4big=big500.nii.gz`, `v4ipad` and `v41ipad` (with `PAGE=test_ipad.html` and an iPad user agent); v4.1: `v41orient` (orientation, letters), `v41ui` (slots, sections, resizer, tabs, − / +, view frame), `v41moved` (Save moved volume), `v41seg` (segmentation on an LIA reference); v4.2: `v42about` (the About tab); v4.3: `v43` (wheel zoom, slice keys, full paths); v4.4: `v44` (missing project folder, Rename…, default name, typed Mmin / Mmax, memory text, copyright, Examples tab); v4.5: `v45` (numbered labels, X key); v4.6: `v46` (Transform view: every control moves the file on screen, with a segmentation open too; labels move with their volume; painting pause; two files; checked on the canvas pixels); v5.0: `v50ui` (every command within 2 taps, tool strip, old shortcuts, clicks beside the slice bar, Ctrl + left / right drag pan with every tool, two-finger pan, gray defaults, menus, Files drag and `project.json`, Esc, Touch layout, the right button in Register, the intensity profile), `v50settings` (each theme: no colour left from another theme, text contrast ≥ 4.5 : 1; text sizes, every setting, export / import / reset), `v50xl` (XL text at 1024 × 768 in each theme and layout: nothing clipped or overlapping; needs `SIZE=1040,919` because headless Chrome's window frame takes 16 × 151 px).
- **Stage B suites:** `v50grid` (5.2 Display grid: 1 mm + 0.3 mm give the same sharp picture in both opening orders, values under the crosshair for `check_v50.py`; then the crop box: on → off pixel-equal views, byte-equal data and saved files, drags, Undo, the same box in each space), `v50reg` (5.3 Register columns: own voxels, linked crosshairs within half a voxel, Link zoom, colour bars, Merged modes, > 6 columns, row order, profile row, one volume, 2 × 2), `v50lm` (5.4 landmarks: K, known transforms recovered to 1e-6, table, on / off, Apply, Undo, `.tag` round trip, mouse placement and drags, files for `tagtoxfm` and `mincresample`), `v50stable` (Walter's hand test: the views keep their size and place when something opens or changes, in Display, Display with a segmentation and Register; no stretched picture while the left bar's edge is dragged; row heights by dragging the gap; the Columns button stays on screen in 2 × 2). The suites written before stage B run with Settings ▸ Display grid = first file and the 2 × 2 Register layout (set in `tests.js`), as they were written for v4.6.
- **Stage C suites (5.0c):** `v50c` (the 5.0c request list: section headers only collapse, Display / Register sections, Fine-tune by hand, the step record with Undo / Redo, "cannot be undone" tips, the pasted path list, Register columns setting, background voxels kept, `.tag` export), `v50mesh` (3D scene in world mm, camera: Fit, zoom to the pointer, pan, pinch, limits; marching cubes in the worker, smoothing, automatic update after a saved version, export as `.obj`, FreeSurfer surface and STL), `v50surf` (surface files: roles, one sphere written as FreeSurfer with and without footer, GIFTI with a scanner transform and with VolGeom metadata, MNI `.obj`, all at the same world mm; outlines on the slices; curv / thickness / `.annot` colours; Objects rows and menu; `rB.mgz`; the label shadow on the 1D profile).
- **Stage D suites (5.0d).** A check whose text starts with `[new in 5.0d]` describes behaviour that 5.0c does
  not have and fails on the 5.0c page; every other check passes on both.
  - `v50d` (`tests_v50d.js`): `#v50d` runs WP1 parts 1–2 (Register columns in the Files order, the grip,
    Move left / right, one moving volume; the connection matrix of every display control), part 5 (label files
    on their host volume, WP1b), part 6 (file numbers by place, the number before every name, live values;
    WP1c), part 3 (pasted paths, WP2) and part 7 (the transform types of register, WP4). Variants:
    `#v50d=labels`, `=numbers`, `=paths`, `=kinds` (one part alone); `=launcher` (part 4, the files sent by the
    launcher; run on `test.html?launcher=<key>`); `=tps` (part 8, thin-plate splines; it writes the files
    `check_tps.py` reads); `=narrow` (five volumes in a 1180 px window); `=text` (words and controls on screen,
    lines TEXTLOAD, no pass / fail); `=diag` (a pixel measurement, not in the full run); `=labshot`,
    `=kindshot`, `=kindshot3` (screenshot states, no checks).
  - `marvin` (`tests_marvin.js`, MARVIN 1.0): no FreeSurfer data, Jet and Turbo tables, 5.0d colour-map keys mapped with a note, the last loaded colour table remembered (N2), the 5.0d storage copied once, a 5.0d settings file and project ZIP still open.
  - `v11` (`tests_v11.js`, MARVIN 1.1): the label-word rule; the content rule on every file of testdata/v11/ (page numbers = v11_expected.json) and the role chosen (also in 8-bit mode); the safety net (only label maps opened); per-file colour map, opacity and colour table; Save view / Open view round trip in world mm; Save picture (size, and crosshair, letters, label maps, colour bar each seen in the pixels); the View menus. Run at two window sizes. `=launcher` (page `test.html?launcher=dp-test-launcher-key-v11`): serve.py's second test launcher: roles from flags and contents, `--opacity`, `--lut`, `--colormap`, `--view`, and `--png` written once to testout/v11_launcher_picture.png (a second one refused, 409).
  - `v50dkeys` (`tests_v50dkeys.js`, WP1d): part A = every 5.0c key still does what the 5.0c sheet says; part B
    (18 checks `[new in 5.0d]`) = the action table, a spy on every default key, Settings ▸ Keys (change, Swap /
    Replace / Cancel, refused keys, +, ↺, search, storage, export / import, reset). `=shot`, `=sheet`: screenshot
    states.
  - `v50dui` (`tests_v50dui.js`, WP6, style D): `#v50dui` runs inv (every id of the 5.0c control inventory
    is still in the page), theme, canvas, rail, dock, cards,
    reg, heads, foot and regfoot. Separate run lines: `=rule11` (nothing covers anything, at 1180 × 963 and at
    1024 × 911 with XL text), `=limits` (words and controls on screen below the limits), `=drawer` (990 px
    page), `=extras` (Numbers card, Settings ▸ Layout, column card pins), `=ipad` (the iPad page). `=histtime`
    (a timing, not in the full run) and `=shot,…` (screenshot states, see `shotState`).
  - The run lines of `run_all_offline.sh` give each variant its window size (`SIZE=…`), page and user agent.
- **Screenshots of stage D.** `./shots50d.sh [all|parts|ws|d]` (default all) writes `shots50d/` (40 PNG files,
  about 8.5 MB) one after another with `shot_live.sh`: the parts sheet in four themes, both workspaces in the
  presets Minimal and Everything in four themes, XL text, the iPad size, the help layer, the drawer, the Numbers
  card. Never during a test run (it stops the other test Chromes).
- **Launcher (`launcher/`).** `python3 launcher/marvin_open.py [--list FILE] [--root DIR] [--page FILE]
  [--port N] [--skip-missing] [--dry-run] [--no-browser | --browser CMD] [PATH …]` starts a small web server on
  127.0.0.1 with a random key, serves the page and the listed files, and opens the browser at
  `…/?launcher=<key>`; `launcher/marvin_open.sh` is the same through Bash. `--page` defaults to
  `marvin.html` beside the program, else the newest `marvin*.html` there (pages of the old name `mni_displaypad*.html` are not used), so copy the program
  next to the page. Exit status 0 (Ctrl+C or a good `--dry-run`), 2 (input problem), 1 (internal error). From
  another computer: `ssh -L 8765:127.0.0.1:8765 <workstation> python3 marvin_open.py --port 8765 --no-browser
  /path/*.mnc`, then open the printed address locally (the same port on both ends). `--help` has the details.
- **Window size.** `runtest.sh` opens a 1600 × 1000 window unless `SIZE=W,H` is given.
- **CLI checks:**
  - `check_xfm.sh` compares the transforms and resampled files with FreeSurfer 8.1, MINC 1.9.18 and ANTs;
  - `check_proj.py` checks the project folders;
  - `check_lm.py` (`check_lm.sh`) checks `js/22_lm_math.js` against SciPy and `tagtoxfm` (its own Chrome profile, `lm_check_profile`);
  - `check_launcher.py` (v5.0d, WP3; line `cli_launcher`) tests `launcher/marvin_open.py` and `.sh` with
    synthetic files in a temporary folder: list readers, exit statuses, the wrapper, WSL paths, and the server's
    rules (key, Host, methods, roots, `..` and symbolic links, byte ranges, no CORS); last line
    `cli_launcher: <n> checks, <f> failed`;
  - `check_tps.py` (v5.0d, WP5) checks the thin-plate spline of the page: it reads the `.xfm` and the resampled moving volume that `#v50d=tps` saved under `testout/`, runs `mincresample -transformation <that .xfm> -like <target>` and compares the two volumes (correlation > 0.999, mean absolute difference < 1 % of the range); it skips with a message when the MINC tools are missing;
  - `check_v50.py` checks the stage B suites: values under the crosshair and Register pixels against nibabel, the page's `.tag` / `.xfm` against `tagtoxfm -lsq6/7/9/12`, and its Save moved volume against `mincresample` with the saved `.xfm`; since 5.0c also the `v50mesh` exports (`--mesh`): each `.obj` / FreeSurfer / STL file against scikit-image's marching cubes of the saved segmentation (vertices within 1e-3 mm, closed, outward, volume), and the FreeSurfer file against `mris_convert --to-scanner`;
  - `check_mcubes.py` runs `js/30_mcubes.js` in headless Chrome (also in a worker) and checks it against scikit-image's marching cubes and SciPy on synthetic shapes (closed, volume, vertex positions, speed);
  - `check_surf_io.py` runs `js/31_surf_io.js` in headless Chrome and checks it against nibabel, FreeSurfer (`mris_convert`, `mri_info`) and minc-toolkit (`create_tetra`, `bicobj2vtk`, `convert_object`): surfaces, footers, curv, `.annot`, GIFTI, MNI `.obj`, STL, `.mgh` / `.mgz`, refusals;
  - `check_v41.py` checks the v4.1 files: shown values against nibabel by world position, the moved volumes against nibabel/scipy and `mri_vol2vol`, and the voxel order and header of files written for an LIA reference.
- **Screenshots.** `shot.sh` takes them in Chrome's virtual time (fast, for pages that only draw). `shot_live.sh <hash> <WxH> <out.png> [seconds]` takes them in real time, for states that need browser storage or folders (virtual time stalls OPFS and IndexedDB): it opens `shot_live.html`, which loads `test.html#<hash>` in a frame and holds the page's load event with the server's `/wait?ms=` address. The `shots43/` pictures come from `shot_live.sh ui43=versions`, `ui43=newseg` and `ui43=toast`; `shots44/` from `ui44=examples`, `lut`, `newseg`, `fromfile`, `versions`, `missing` and `continue` (cropped into `examples/`); `shots45/` from `ui44=newseg` and `ui44=fromfile` again for v4.5 (the new Colour table choice; `examples/ex1_newseg.jpg` and `ex2_fromfile.jpg` are cropped from them). `shots50/` (v5.0) from `ui50=<view>[;theme=…][;ts=S|M|L|XL][;layout=touch|mouse]` with view = start, viewer, display, register, settings, shortcuts, help, viewmenu, filemenu, maxed, left, profile; `sim=demo` shows the demo phantom without the start screen. `sim_fake.png` and the `_v46.png` pictures record the demo-only features removed on 2026-11-12 (atlas outline, cortical hull and its colours, sulcal tracing, T1 + FLAIR fusion, 4D frames, V1 / V2).
- **Results** of the last runs: `all_results*.txt`, `res_*.txt` and `cli_*.txt`. Screenshots are in `shots4/` … `shots45/`, `shots50/`, `shots50b/` (stage B: `shots50b.sh`, states `ui50b=grid`, `gridzoom`, `reg`, `merged=blend|checker|two|flicker`, `lm`, `crop`), `shots50c/` (`shots50c.sh`), `shots50d/` (`shots50d.sh`) and `shots_off/`.

Not included, to keep the folder small:
- `testdata/big500.nii.gz` (remake it with `mkdata.py --big`);
- `testout/` (written by the tests);
- the generated `test*.html`.
