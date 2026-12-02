# MARVIN

**MARVIN: Walter's MAgnetic Resonance images Visualization INterface.** MARVIN 1.0 is the successor of
*MNI DisplayPad* 5.0d: the same app under a new name, with the version numbers starting again at 1.0.

A neuroimaging viewer and segmentation tool in **one HTML file**, made for the iPad with Apple Pencil and
also working in desktop browsers. It works offline, with no installation.

- Opens NIfTI (`.nii`, `.nii.gz`) and MINC (`.mnc`, `.mnc.gz`, MINC 1 and 2) volumes, up to about 500³ voxels.
- Opens label maps with colour tables (FreeSurfer `…ColorLUT.txt`, ITK-SNAP, BIDS `dseg.tsv`, CSV, JSON).
- Handles affine transforms: MINC `.xfm`, FreeSurfer `.lta`, ITK/ANTs `.txt`, FSL `.mat`.
- Segmentation with any number of labels, in project folders with autosave and version history.
- Its way of working follows the MINC Display and Register programs.

**Latest version: 1.7.0 (2026-12-01).** The app is [`marvin.html`](marvin.html).
Only MARVIN 1.7.0 is distributed; the earlier versions (MNI DisplayPad 3.0 to 5.0d and MARVIN 1.0–1.6.2) are listed below for reference.
> **New in MARVIN 1.7.0:** exact pixel-for-pixel PNG capture of zoomed/panned/collapsed views; Clean View toggle (`Shift+H`); 3-axis QC montage PNG mode with multi-volume overlays (defaulting to Register Merged) and custom vector mask outlines (colour, linewidth, fill/outline); 3D all-masks rendering (after microSAM + manual editing) and Freeview-style orthogonal 3D MRI slice underlay planes; Register eye visibility button and per-column opacity slider sync; FONDUE v1.6.1 integration (default RAVEN v1.6 local affine intensity matching); `L`-text / dark-mode / collapsed `At the crosshair` + `Colour` + `Files` defaults; WCAG-verified tag contrast across all 4 themes; flush docked top workspace tab bar; and 4-position dockable tool strip with live mode sign and tooltip.

## Opening the app

- **Desktop:** open `marvin.html` in Chrome, Edge, Firefox or Safari.
- **iPad:** Safari and Chrome on the iPad will not run an HTML file opened from the Files app. They
  show a preview without the program. So serve the file on the iPad itself (not yet tested on a real iPad):
  1. Install **a-Shell** (free, App Store).
  2. Copy the HTML into a folder `marvin` in Files ▸ On My iPad ▸ a-Shell.
  3. In a-Shell: `cd marvin`, then `python3 -m http.server 8000 --bind 127.0.0.1`.
  4. Keep a-Shell open beside Safari (Split View). In Safari open `http://127.0.0.1:8000/` and tap the file.

  Always use the same address. The browser keeps unsaved segmentation work per address.

## The command `marvin` (Linux, WSL)

The launcher opens files from a terminal without any file dialog: `marvin scan.mnc` starts a small web server on
127.0.0.1 (only your own browser can reach it, with a random key) and opens the files in MARVIN.

Install it once, for you only (no admin rights), from the release archive:

```bash
curl -LO https://github.com/waadgo/MARVIN/releases/download/v1.7.0/marvin-1.7.0.tar.gz
tar -xzf marvin-1.7.0.tar.gz
bash marvin-1.7.0/install_marvin.sh    # copies MARVIN into ~/.local/share/marvin, makes ~/.local/bin/marvin
marvin                                 # open MARVIN, then choose files in it
marvin -v scan.mnc -l labels.mnc --lut colours.txt
marvin --list-tools                    # show optional local deep-learning containers (never auto-downloaded)
marvin --download-tools gouhfi         # manually pull an official upstream container (asks yes/no)
```

The unpacked folder `marvin-1.7.0` can be deleted afterwards. From a clone, `bash MARVIN/src/launcher/install_marvin.sh`
makes the same copy (`git clone https://github.com/waadgo/MARVIN.git` first).

- `-v` = a scan, `-l` = a label map, `--lut` = the colour table of the label map before it. `marvin --help` lists
  every option; `--dry-run` checks the files without opening them. Stop it with Ctrl+C.
- **Files on a remote server (SSH):** see [Running MARVIN remotely over SSH](#running-marvin-remotely-over-ssh) below.
- It needs Python 3.8 or higher (standard library only). When none is found on an x86_64 Linux computer, the
  installer shows the commands that would install one for you only (in `~/.local/share/marvin`) and asks yes/no.
- Updates: at most once a day, and only when `marvin` runs in a terminal, the copy asks GitHub whether a newer
  release exists. If one does, it asks yes/no before it downloads anything; the download's SHA-256 checksum is
  checked before any file is replaced. `marvin --update` checks at once; `marvin --version` prints the version.
  No check with `--png`, `--dry-run`, in scripts and batch jobs, or with `MARVIN_NO_UPDATE_CHECK=1`; turn the checks
  off for good with `install_marvin.sh --no-update-check`.
- A `marvin` that links into a shared folder you may only read (for example a lab folder) makes your own copy in
  `~/.local/share/marvin` the first time it runs in a terminal, with no question, so that it can update itself.
- `install_marvin.sh --install-dir DIR` copies into another folder; `--dry-run` shows what it would do;
  `--uninstall` removes the command; `--help` lists every option. Run it from a clone with
  `--install-dir <the clone's src/launcher>` to link the clone instead of copying (update it with `git pull`).
  Without Bash: `python3 src/launcher/marvin_open.py scan.mnc`.
- More in [`src/launcher/README.md`](src/launcher/README.md) (the README inside the release archive).

Settings, keys, pen choice and layout made with MNI DisplayPad 5.0d in the same browser (same address) are
copied once to MARVIN at its first start; projects, versions and remembered folders are kept as they were.

## Running MARVIN remotely over SSH

You can keep your neuroimaging files on a remote Linux workstation or cluster and open MARVIN smoothly in your **local** Chrome/Edge browser over an encrypted SSH tunnel. Unlike X11 forwarding (`ssh -X`), MARVIN transfers each compressed scan once into your local browser's RAM so slice scrolling, zooming, contrast adjustment, and registration run at full local speed with zero network lag — while saved transforms, landmarks, PNGs, and history checkpoints are written directly back to the remote server's disk (mode `600`).

Starting in **MARVIN 1.4**, `marvin` listens on a stable default loopback port (**`18765`**, stepping up to `18766`, `18767`, … if busy) so SSH port forwarding works out of the box.

### Option 1: One-time `~/.ssh/config` setup (recommended)

1. **On your local computer**, add `LocalForward` lines to your `~/.ssh/config` (on Windows: `%USERPROFILE%\.ssh\config`; on WSL/Linux/macOS: `~/.ssh/config`):

   ```sshconfig
   Host my-workstation
       HostName my-workstation.example.edu
       User myuser
       LocalForward 18765 127.0.0.1:18765
       LocalForward 18766 127.0.0.1:18766
       LocalForward 18767 127.0.0.1:18767
   ```

   *(Including `18766` and `18767` lets MARVIN step up automatically if another user or session is already using `18765`. On a busy multi-user server, you can also choose your own dedicated port — for example `LocalForward 18788 127.0.0.1:18788` together with `marvin --port 18788`.)*

2. **On the remote workstation (optional convenience):** add a small shell wrapper to `~/.bashrc` so `marvin` automatically passes `--no-browser` whenever you are connected over SSH (preventing it from trying to launch a browser on the remote display):

   ```bash
   marvin() {
     if [ -n "$SSH_CONNECTION" ]; then
       command marvin --no-browser "$@"
     else
       command marvin "$@"
     fi
   }
   ```

3. **Daily workflow:**

   ```bash
   # On your local computer:
   ssh my-workstation

   # On the remote workstation:
   marvin /path/to/scan1.mnc /path/to/scan2.nii.gz
   # (or run `marvin` with no arguments and use "Browse workstation…" or "Paste paths…")
   ```

   MARVIN prints a private loopback URL such as:

   ```text
   Address (keep it private: it gives access to the files above):
     http://127.0.0.1:18765/?launcher=<random-key>
   ```

   **Ctrl+Click** (Windows/Linux) or **Cmd+Click** (macOS) that link — or paste it into your local browser — to open MARVIN with the remote files. Press `Ctrl+C` in the SSH terminal when finished to stop the server and invalidate the key.

### Option 2: Ad-hoc SSH tunnel (without editing `~/.ssh/config`)

Forward the port for a single SSH session (the **same port number must be used on both ends**, because MARVIN verifies the HTTP `Host: 127.0.0.1:<port>` header):

```bash
ssh -L 18765:127.0.0.1:18765 my-workstation
```

Then run `marvin --no-browser --port 18765 /path/to/scan.nii.gz` on the remote machine and open the printed `http://127.0.0.1:18765/?launcher=...` URL in your local browser.

### Option 3: VS Code / Remote-SSH IDE terminals

Remote-SSH IDEs typically forward `127.0.0.1:18765` automatically when `marvin --no-browser` starts. Just confirm in the IDE's **Ports** view that the local forwarded port matches the remote port (`18765 → 18765`); if the IDE remaps it to a different local port, MARVIN's `Host` check will reject the connection with HTTP `403`.

### Privacy and data-governance notes for remote use

- **Encrypted loopback transport & no HTTP disk cache:** Traffic travels strictly inside your SSH tunnel on `127.0.0.1`, and `marvin` sends `Cache-Control: no-store` on every response so your browser does not cache MRI files to disk. Keep the printed `?launcher=<key>` URL private; stopping `marvin` (`Ctrl+C`) ends access immediately.
- **Use a private / Incognito browser window for sensitive participant data:** While Display and Register keep MRI volumes only in volatile RAM, **Segmentation mode** also keeps a crash-recovery copy of painted labels and scan metadata in browser `IndexedDB`. Opening the MARVIN URL in an **Incognito / Private** window still auto-saves all Registration and Segmentation files safely onto the **remote server** (mode `600`), while leaving zero `IndexedDB`, `localStorage`, or URL history on your local computer once closed.
- **Device & DUA/REB compliance:** Always use a computer with full-disk encryption (BitLocker, FileVault, or LUKS). If a study's Data Use Agreement (DUA) or REB protocol prohibits streaming raw 3D scan bytes off an institutional server (even transiently into RAM), run `marvin` and Chrome **directly inside the remote workstation** via an approved remote desktop (such as VNC or NoMachine) instead of SSH port-forwarding.

## Versions

MARVIN 1.7.1 is the version distributed. The earlier versions (MARVIN 1.0–1.7.0 and MNI DisplayPad 3.0–5.0d) are not
part of this release (the SHA-256 lets you recognise a copy you already have).

| Version | Date | Main changes | SHA-256 of the page |
|---|---|---|---|
| **MARVIN 1.7.1** | 2026-12-02 | Processing Tools reliability & attribution fixes: fixed **SynthSeg** SimpleITK `int32` label conversion (`RoundImageFilter` crash on integer volumes); prevented **FastSurferVINN** GPU OOM on sub-mm scans (`--viewagg_device cpu` default, `--batch_size 1`, automatic < 0.7 mm clamping to 0.7 mm under `min`, `--no_biasfield --no_cereb --no_hypothal --no_cc`, direct `.nii.gz` output via `--asegdkt_segfile` + `--conformed_name`, and post-run OOM / empty-segmentation guard); fixed **microSAM** public weight downloads by migrating retired `uk1s3.embassy.ebi.ac.uk` URLs to official BioImage.IO Hypha (`hypha.aicell.io`) with retry + shared read-only `weights_dir` zero-copy symlink staging; triple-verified every paper DOI across all tools & About (fixing BISON DOI to `10.1002/mrm.28547`, adding GOUHFI *Imaging Neuroscience* `10.1162/IMAG.a.960` + GOUHFI 2.0 `10.48550/arXiv.2601.09006`, fixing RAVEN & BISON GitHub URLs) and added clickable high-contrast GitHub links beside DOIs in Processing Tools UI, `marvin --list-tools`, and provenance sidecars | `9afc3772…` |
| MARVIN 1.7.0 | 2026-12-01 | exact zoomed/panned/collapsed UI PNG capture; Clean View toggle (`Shift+H`); 3-axis QC montage PNG mode (defaults to Register Merged, active files only, custom vector outline colour & linewidth); 3D all-masks rendering & Freeview-style 3D orthogonal MRI slice underlay; Register eye button & per-column opacity sync; FONDUE v1.6.1 local affine matching integration; `L` text / dark / collapsed `At the crosshair` + `Colour` + `Files` defaults; WCAG-verified tag contrast in all 4 themes; flush docked top tab bar; 4-position dockable tool strip with live mode sign & tooltip | `7ded1b4e…` |
| MARVIN 1.6.2 | 2026-12-01 | safe, owner-verified discovery of read-only shared `marvin_containers/site_tools.json` lab folders during `marvin --update`, interactive first launch after updating, and `marvin --list-tools` (shows path, OS owner/group, and ready count, asks yes/no before linking, ignores world-writable configs, remembers decline); `marvin --update` runs the newly installed version's `--sync-site-config` hook automatically | `a079faf0…` |
| MARVIN 1.6.1 | 2026-12-01 | fixed official container tags & runtime support for **GOUHFI 2.0.1** (`docker://mafortin30/gouhfi:2.0.1`, MD5-verified GOUHFI 2.0 subcortical + cortical parcellation weights, `--cpu`, `--reorder_labels`, automatic dual `_parc` output open) and **FastSurferVINN** (`docker://deepmi/fastsurfer:cu126-v2.6.1`); global `--env PYTHONNOUSERSITE=1` container isolation; portable read-only lab container routing (`marvin --set-site-config`, automatic `site_tools.json` linking in `install_marvin.sh`, pointer sync on `marvin --update`, and shared-folder skip in `--download-tools`); standalone **BISON** container recipe (`recipes/bison.def` + `recipes/bison_runner.py`, corrected DOI `10.1002/mrm.28502`); upgraded `recipes/microsam_minc.def` (CUDA 12.6 PyTorch) and `recipes/synthseg_apache.def` (`tensorflow:2.10.1-gpu`) for rootless Apptainer builds | `aac0e0b0…` |
| MARVIN 1.6 | 2026-12-01 | dedicated **Processing Tools** workspace tab (launcher-only by default, sharing Display's viewer and segmentation engine) for running local GPU/CPU Apptainer deep-learning containers (**FONDUE v1.6** with `--axis`/`--batch_size`, **RAVEN v1.6**, **GOUHFI**, **FastSurferVINN `--seg_only`**, standalone Apache-2.0 **SynthSeg**, **BISON**, native **microSAM**, and 5-fold **microSAM_neun** opening both binary raw ensemble `_raw` and AIS watershed `_ais` masks); strictly manual on-demand container CLI (`marvin --list-tools`, `--download-tools`, `--register-tool`, `--tools-dir`), transparent legacy MINC 1 → MINC 2 conversion, browser-dropped file staging, direct `/api/proc/output` streaming (immune to `/api/stat` tracker blockers), live log streaming & cancel, automatic output loading, instant pipeline chaining, one-click **Fine-tune in Display**, BibTeX/DOI attribution, `.marvin_proc.json` provenance sidecars, and reproducible `.def` recipes (`recipes/`) | `be81b143…` |
| MARVIN 1.5 | 2026-11-27 | post-edit automatic disk checkpoints with exact `step_count`, stale `.tag` cleanup on clear, persisted `Ctrl+Z` / `Ctrl+Shift+Z` Undo/Redo across `Continue`, top-level Resume bar & strict fingerprint matching, Draft isolation & multi-volume chain propagation, safe-save sidecar pre-flight; explicit separation of Display tags (`Tags_for_MarvinDisplay.tag`, 2D slice labels, draggable, auto-saved) vs Register landmarks (`Landmarks_for_MarvinRegister.tag`); live movement & TPS warps shown directly inside each moving column (with `Moved`/`Native` toggle); simultaneous N-volume Merged opacity overlays with unmistakable Active Moving distinction; fixed right-menu `Files` opacity sliders; redesigned high-contrast always-visible Inspector accordion headers with sticky **Collapse all** / **Show all** | `6641bc5b…` |
| MARVIN 1.4 | 2026-11-26 | automatic verified on-disk Register & Segmentation history (`marvin_open.py` `/api/history_*` on stable port 18765 + Chrome/Edge verified folder), non-overlapping yellow failed-checkpoint warning stack with Close & re-pop; selectable & copyable paths everywhere; explicit collapsible multi-volume Registration cards with pair-scoped landmarks & unambiguous extension-preserving filenames; Global View-Only Foreground/Background Mask (non-destructive, auto-contrast letters); overhauled theme-independent high-DPI PNG export (`1×`–`4×` uniform scaling, flush tiles, colorbars, optional histograms, bottom paths & Merged mix); independent draggable Register `LABELS` columns; multi-volume Register Merged (`Mix…`, N-volume Blend / Checkerboard / Toggle); critical update support & Worked Example 6 | `1e084433…` |
| MARVIN 1.3 | 2026-11-22 | fixed View menu & unified verified safe file saving across all 16 exports (`marvin_open.py` `/api/save_check` + atomic mode-600 verified write, OS picker verification, honest unverified warning with Local/SSH launcher commands); synchronized `Cross \| Ptr \| Both` readout toggle & Register crosshair drag fix; workstation folder browser (`/api/browse`), auto-roots & `host:/path` Paste paths normalization; right-bar Inspector redesign (tabs, flat hairlines, SVG icons, 9 right-bar bug fixes); dedicated Register label columns with dimmed host underlay & overlay toggle | `b6227412…` |
| MARVIN 1.2 | 2026-11-21 | Register with Link zoom alone no longer moves other views; both links on at the start; "Use these colours for all volumes" from any volume; volumes with NaN (transparent or a colour); colours below Mmin, above Mmax and for NaN; volume calculator (masks such as `q_fdr < 0.05`, saved next to the source through the launcher); choose the Register rows; messages in a strip at the bottom, never over a picture; calmer look | `b4e04cad…` |
| MARVIN 1.1 | 2026-11-16 | launcher options per file (`-v` / `-l` / `-s`, `--lut`, `--colormap`, `--opacity`), `--view` and `--png` (a picture written with no window to click); files without a role flag become label maps by name and contents; Save picture (PNG), Save view and Open view (View menu) | `287836c6…` |
| MARVIN 1.0 | 2026-11-16 | new name (settings, keys and layout of 5.0d copied once); no FreeSurfer data inside (load your own colour table once, it is remembered); Jet from Matplotlib and Turbo from Google; styling compiled at build time; every third-party licence notice and the references in the About tab | `a2c9964a…` |
| 5.0d | 2026-11-15 | Register follows the Files list and the colour map; file numbers everywhere; label files in Register; pasted full paths (Windows, network, WSL); the launcher; the transform types of MNI `register` and the full thin-plate spline; your own keys; new look of the Mouse layout | `fb616eb5…` |
| 5.0c | 2026-11-12 | fixes and features asked for after 5.0b (section headers fold only their section, Fine-tune by hand, one Steps record with Undo / Redo, paste a list of paths, Register columns setting); 3D view in world mm; label surfaces (marching cubes) and surface files (FreeSurfer, GIFTI, .obj) in 3D and on the slices; .mgh / .mgz; .tag export for MINC tools | `4d2e7b68…` |
| 5.0b | 2026-11-12 | new interface (Display / Register, one tool strip, menus, settings, themes, touch layout); Display grid at the finest voxel step; Register columns with Merged views; landmark fitting; view-only crop box; intensity profile; demo-only features and the Oblique Plane removed | `5b823064…` |
| 4.6 | 2026-11-10 | every transform is seen on screen: while Transform is open the views are fixed in the world, so a moved file (also the segmented one, with its labels) moves; painting pauses while the segmented file is shown moved | `1652e22e…` |
| 4.5 | 2026-11-10 | new segmentations start with numbered labels (Label 1 … Label 6, no anatomical names); X = brush or eraser | `dd7594de…` |
| 4.4 | 2026-11-10 | a project folder renamed or moved outside the app is never created again (Find project folder…); Rename… for folder, files and name together; typed Mmin / Mmax, also beyond the scan's range; Examples tab; copyright and memory text | `7421bb40…` |
| 4.3 | 2026-11-10 | mouse wheel = zoom (no inertia), slices with ↑ ↓ + −; full paths of files and folders shown everywhere | `04f331b3…` |
| 4.2 | 2026-11-10 | About tab: author, licence, references, all third-party notices | `5344187d…` |
| 4.1 | 2026-11-10 | standard neurological orientation and orientation letters; left bar with Files, Visualization, Transform and Segmentation sections; − / + step buttons; automatic slots; Save moved volume | `4986099f…` |
| 4   | 2026-11-10 | label maps with colour tables; affine transforms (load, edit, save); several files as layers; project folders with autosave; 8-bit mode; works offline | `7f1ff7b7…` |
| 3.1 | 2026-11-10 | any number of labels and a Labels window; 25 colour palettes; no overlapping inputs; fix for the "array buffer allocation" error; version history and backups | `8057a634…` |
| 3.0 | before 2026-11-10 | the original page | `6d5e9d50…` |

Details: [`CHANGELOG.md`](CHANGELOG.md).

## Building from source

The sources of the latest version are in [`src/`](src). The build needs Python 3 and, for the styling step,
Node.js with npm (Tailwind CSS 3.4.17 is installed once into `src/tailwind/`; build time only, the app does not use it).

```bash
cd src
(cd tailwind && npm ci --ignore-scripts)   # once: installs tailwindcss 3.4.17 into src/tailwind/node_modules
python3 build.py     # writes dist.html (the app) and THIRD_PARTY_NOTICES.md
```

`dist.html` is byte for byte the same as `marvin.html`. [`src/README.md`](src/README.md)
lists the source files and explains the tests.

A new version: change the sources in `src/`; set the new number in `VERSION` and `VERSION_DATE` (`src/build.py`),
in `APP_VERSION` (`src/js/01_core.js`) and in the version check at the start of the About test
(`src/tests_v42.js`); build and run the tests; copy `src/dist.html` to `marvin.html` and
`src/THIRD_PARTY_NOTICES.md` to the top folder; add the version to `CHANGELOG.md`, to the table above and to
`CITATION.cff`; set `MARVIN_VERSION` in `src/launcher/marvin_open.py` to the same number, and the archive name
in the install lines above.

A release: `python3 src/make_release.py --output <new folder>` writes `marvin-<version>.tar.gz`,
`marvin_update.json` and `marvin.html`; attach all three to the GitHub release `v<version>`
(`gh release create v<version> <folder>/*`). Installed copies read `marvin_update.json` of the newest release
only: when the newest release lacks it, no copy is offered any update.

## Templates and data

No images or templates are kept here; the test volumes in `src/testdata/` are synthetic.

## Author and citation

**Walter Adame Gonzalez**, VANDAlab and AGINGlab – Douglas Mental Health University Institute
([walter.adamegonzalez@mail.mcgill.ca](mailto:walter.adamegonzalez@mail.mcgill.ca)). Coding assistance from Claude (Anthropic).

How to cite (also in [`CITATION.cff`](CITATION.cff)):

> Walter Adame Gonzalez. *MARVIN: Walter's MAgnetic Resonance images Visualization INterface*, version 1.3 [software]. 2026.

If you publish results obtained with MARVIN, please also cite the tools below whose file formats and methods
it uses (the full list, with the methods and colour maps, is in the app's **About** tab).

## Tools it builds on

- **MINC and minc-toolkit** (McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University).
  - The viewer, labelling and hand alignment follow the minc-toolkit programs Display and Register by David MacDonald.
  - The MINC Display colour maps come from bicpl.
  - MINC files are read and written; results were tested against minc-toolkit 1.9.18.
  - The landmark fits follow the transform families of `tagtoxfm` (mni_autoreg).
  - References: Vincent RD, Neelin P, Khalili-Mahani N, et al. MINC 2.0: a flexible format for multi-modal images.
    *Frontiers in Neuroinformatics*. 2016;10:35. [doi:10.3389/fninf.2016.00035](https://doi.org/10.3389/fninf.2016.00035)
    · Collins DL, Neelin P, Peters TM, Evans AC. Automatic 3D intersubject registration of MR volumetric data in
    standardized Talairach space. *Journal of Computer Assisted Tomography*. 1994;18(2):192–205.
    [doi:10.1097/00004728-199403000-00005](https://doi.org/10.1097/00004728-199403000-00005)
- **FreeSurfer and Freeview** (Laboratory for Computational Neuroimaging, Athinoula A. Martinos Center, Massachusetts General Hospital).
  - MARVIN reads and writes `.lta` transforms and FreeSurfer colour tables.
  - It contains no FreeSurfer code or data: load your own `FreeSurferColorLUT.txt` once ("Load colour table…") and it is remembered as the default for label files opened without their own table.
  - The Files list follows Freeview.
  - Results were tested against FreeSurfer 8.1.0.
  - Reference: Fischl B. FreeSurfer. *NeuroImage*. 2012;62(2):774–781.
    [doi:10.1016/j.neuroimage.2012.01.021](https://doi.org/10.1016/j.neuroimage.2012.01.021)

- **Methods and colour maps:** marching cubes (Lorensen WE, Cline HE, 1987,
  [doi:10.1145/37402.37422](https://doi.org/10.1145/37402.37422)); thin-plate splines (Bookstein FL, 1989,
  [doi:10.1109/34.24792](https://doi.org/10.1109/34.24792)); Matplotlib colour maps (Hunter JD, 2007,
  [doi:10.1109/MCSE.2007.55](https://doi.org/10.1109/MCSE.2007.55); viridis family by Smith N and van der Walt S,
  SciPy 2015); cividis (Nuñez JR et al., 2018, [doi:10.1371/journal.pone.0199239](https://doi.org/10.1371/journal.pone.0199239));
  Turbo (Mikhailov A, Google Research blog, 2019).

The tests also used NiBabel, SciPy and ANTs (`antsApplyTransforms`). These are not part of the app.

MARVIN is an independent research tool. It is not a product of, and is not endorsed by:
- the Montreal Neurological Institute, McGill University or the McConnell Brain Imaging Centre;
- The General Hospital Corporation or the FreeSurfer developers.

## Licence

- **MARVIN's own code:** MIT License, see [`LICENSE`](LICENSE).
- **Third-party parts inside the page** (code, fonts and colour-map data): each keeps its own licence. The parts
  and their full licence texts are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and in the
  app's **About** tab.

This is research software, not a medical device. Do not use it for diagnosis or treatment.
