#!/usr/bin/env python3
"""MARVIN 1.1 test data: synthetic files for the automatic "scan or label map" decision, the
launcher's per-file options, Save view / Open view and Save picture (browser suite tests_v11.js).

Usage (from src/, with the Python that has numpy and nibabel; DP_PYTHON of env.sh):
    "$DP_PYTHON" mkdata11.py                    # writes testdata/v11/ (refuses to replace files)
    "$DP_PYTHON" mkdata11.py --dry-run          # lists what it would write, writes nothing
    "$DP_PYTHON" mkdata11.py --overwrite        # replaces files that exist
    "$DP_PYTHON" mkdata11.py --out DIR --minc-bin /path/to/minc/bin

Example on a machine with environment modules (the .mnc copies need nii2mnc; `module load` must not be
inside a pipe, or the change of environment is lost):
    module load minc-toolkit-v2/1.9.18.2
    "$DP_PYTHON" mkdata11.py --overwrite

Outputs in <out>/v11/ (default testdata/v11/). Synthetic only: blobs and an ellipsoid defined in world
millimetres, uniform noise from numpy's generator with seed 11; no real scan, no participant data.
    parcels.nii.gz        int16, 48 x 52 x 40 voxels of 1.5 mm, RAS, centred on world (0, 0, 0): 8 parcels
                          (labels 1-8, nearest of 8 fixed centres) inside an ellipsoid, 0 outside. No label
                          word in the name, so the page must call it a label map from its values.
    parcels_LAS.nii.gz    the same voxels stored with the first axis reversed (LAS): the page reads them in a
                          flipped order, so this checks that the equal-neighbour fraction follows the FILE's
                          order exactly as reference_stats below does.
    parcels_scaled.nii.gz the parcels stored as int16 codes with scl_slope = 2 (values 2, 4, ... 16): stored
                          type integer, whole values after the scaling -> label map.
    anat_u8.nii.gz        uint8 on the same grid: a smooth ellipsoid with noise, 0 outside (0 is the most
                          frequent value, as in an 8-bit brain image with a black background) -> a scan,
                          because neighbouring voxels rarely have the same value.
    anat_u8_PSR.nii.gz    anat_u8 stored in PSR order (axes permuted and two reversed): file-order check again.
    seg_float.nii.gz      float32 with whole values 0-8 and the label word "seg" -> label map.
    mask_noise.nii.gz     float32 with the label word "mask" but values that are not whole -> a scan.
    parcels.mnc, anat_u8.mnc   MINC 2 copies (nii2mnc without -float: integer types kept, with the MINC
                          image-min / image-max scaling nii2mnc writes), so the rule is checked on MINC too.
                          Skipped with a message when nii2mnc is missing.
    parcels.lut.txt       colour table for labels 1-8 (number, name, R G B A), for the launcher's --lut.
    v11_view.json         a view file ("marvin-view", version 1) for the launcher's --view.
    v11_expected.json     the reference numbers of every image above, computed here with a copy of the
                          reference function (reference_stats below): dtype, distinct values, whole, most
                          frequent value, equal-neighbour fraction (mean over axes). tests_v11.js compares the
                          page's numbers with them.

Coordinate space: every image has the same world grid (RAS mm, MINC/NIfTI world), voxel centres from
-35.25 to +35.25 mm in x (48 voxels of 1.5 mm), -38.25 to +38.25 mm in y (52), -29.25 to +29.25 mm in z (40).
The LAS and PSR files hold the same world image in another voxel order (their affines differ, the world
positions of the values do not).

Requires numpy and nibabel; nii2mnc from minc-toolkit for the .mnc files (--minc-bin, default
$DP_MINC_BIN, else the folder of nii2mnc on the PATH). Exit status: 0 written (or dry run), 2 refused
because files exist (no --overwrite); a failing nii2mnc stops the script with its error.
Documentation level: ULTRA (AGENTS.md default for project scripts).
"""

# ---------------------------------------------------------------------------------------------------------
# Section 1. Imports
# ---------------------------------------------------------------------------------------------------------
# `import X` makes the standard-library module X usable as `X.something` in this file.
# argparse: reads the command-line options (--out, --minc-bin, --dry-run, --overwrite) and makes --help.
import argparse

# json: writes Python dictionaries as JSON text (v11_view.json, v11_expected.json).
import json

# os: file paths (os.path.join), existence checks, folder creation and file removal.
import os

# shutil: only `shutil.which`, which finds a program (nii2mnc) on the PATH.
import shutil

# subprocess: runs the external program nii2mnc and waits for it to finish.
import subprocess

# sys: the exit status (sys.exit) and the error stream (sys.stderr).
import sys

# numpy (third-party): n-dimensional arrays; `as np` gives it the usual short name.
import numpy as np

# nibabel (third-party): reads and writes NIfTI files and reads MINC 2 files; `nib` is its usual short name.
import nibabel as nib

# ---------------------------------------------------------------------------------------------------------
# Section 2. Constants of the synthetic images (changing them changes every expected number)
# ---------------------------------------------------------------------------------------------------------
# The grid shared by every image: a tuple (an unchangeable sequence) of voxel counts along x, y, z.
GRID_SHAPE = (48, 52, 40)

# The voxel size in mm, the same along every axis (isotropic).
VOXEL_MM = 1.5

# The 8 parcel centres in world mm (x, y, z): a list of tuples. Label n is given to the voxels nearest to
# centre n - 1, so the parcels are the 8 octants around (0, 0, 0) at +-12 mm in x, +-14 in y, +-8 in z.
PARCEL_CENTRES_MM = [
    (-12, -14, -8), (12, -14, -8), (-12, 14, -8), (12, 14, -8),
    (-12, -14, 8), (12, -14, 8), (-12, 14, 8), (12, 14, 8),
]

# The ellipsoid's half axes in mm along x, y, z (inside it: parcels / bright tissue; outside: 0).
ELLIPSOID_MM = (30.0, 34.0, 26.0)

# Seed of numpy's random generator, so every run writes byte-identical noise (reproducible test data).
NOISE_SEED = 11

# The file names this script writes, in the order they are listed by --dry-run.
OUTPUT_NAMES = ["parcels.nii.gz", "parcels_LAS.nii.gz", "parcels_scaled.nii.gz", "anat_u8.nii.gz",
                "anat_u8_PSR.nii.gz", "seg_float.nii.gz", "mask_noise.nii.gz", "parcels.mnc", "anat_u8.mnc",
                "parcels.lut.txt", "v11_view.json", "v11_expected.json"]

# The NIfTI files whose reference numbers go into v11_expected.json (the .mnc files are added when written).
NIFTI_NAMES = ["parcels.nii.gz", "parcels_LAS.nii.gz", "parcels_scaled.nii.gz", "anat_u8.nii.gz",
               "anat_u8_PSR.nii.gz", "seg_float.nii.gz", "mask_noise.nii.gz"]

# The 8 parcel colours of parcels.lut.txt as (R, G, B), 0-255 (a set of easily told-apart colours).
PARCEL_COLOURS = [(230, 25, 75), (60, 180, 75), (255, 225, 25), (0, 130, 200),
                  (245, 130, 48), (145, 30, 180), (70, 240, 240), (240, 50, 230)]


# ---------------------------------------------------------------------------------------------------------
# Section 3. The reference numbers (the label-map rule, computed in Python)
# ---------------------------------------------------------------------------------------------------------
def reference_stats(path):
    """The numbers of the automatic rule for one file, computed in Python.

    The same definitions as in the page (js/16_open.js). The return value has one extra item at its end (`fr`, the unrounded per-axis fractions) so that tests_v11.js can compare the
    page's mean with the unrounded value.

    Parameters
        path: a NIfTI or MINC 2 file nibabel can read.
    Returns
        a tuple (dtype text such as "int16", number of distinct values, whole (bool), most frequent value,
        share of the most frequent value (3 decimals), smallest per-axis equal-neighbour fraction
        (3 decimals), mean of them (3 decimals), list of the unrounded per-axis fractions).
    Example
        reference_stats("testdata/v11/parcels.nii.gz")[1]  ->  9 (labels 0-8)
    """
    # nib.load reads the header; np.asanyarray(img.dataobj) reads the voxels WITH the file's scaling applied
    # (scl_slope for NIfTI, image-min/max for MINC), in the FILE's own axis order (no reorientation).
    # `;` puts two statements on one line (the reference's own layout, kept unchanged).
    # DEBUG CHECK: a.shape is (48, 52, 40) for parcels.nii.gz; a different order for the LAS / PSR / MINC files.
    img = nib.load(path); a = np.asanyarray(img.dataobj)
    # A 4-D file keeps only its first volume: `a[..., 0]` means "all leading axes, index 0 of the last".
    if a.ndim > 3: a = a[..., 0]
    # Conditional expression `X if cond else Y`: axes of length 1 are removed only when all axes are > 1
    # (np.squeeze drops length-1 axes); for these files nothing changes.
    a = np.squeeze(a) if min(a.shape) > 1 else a
    # The STORED type of the voxels (before scaling), as text, e.g. "int16", "uint8", "float32".
    dt = str(img.get_data_dtype())
    # Whole: every value within 1e-3 of its rounded value. np.all gives one numpy bool; bool() makes it a
    # plain Python True / False (so json can write it).
    whole = bool(np.all(np.abs(a - np.round(a)) < 1e-3))
    # np.unique with return_counts=True: u = the sorted distinct values, c = how many voxels have each.
    u, c = np.unique(a, return_counts=True)
    # c.argmax() = the index of the largest count (the FIRST one on a tie, i.e. the smallest value, since u
    # is sorted); u[...] is that value.
    most = u[c.argmax()]
    # Unused in the reference too (kept so the copy stays line-for-line).
    nz = a != 0
    # fraction of non-zero voxels whose next voxel along each axis has the same value (mean over axes)
    fr = []
    # One fraction per file axis (0, 1, 2), walked in the file's own storage order.
    for ax in range(a.ndim):
        # An axis of length 1 has no neighbours along it: skipped (`continue` jumps to the next axis).
        if a.shape[ax] < 2: continue
        # Two index lists, one `slice(None)` (= ":", all of the axis) per axis.
        s0 = [slice(None)] * a.ndim; s1 = [slice(None)] * a.ndim
        # Along axis ax: s0 takes voxels 0 .. n-2, s1 takes voxels 1 .. n-1, so x[k] and y[k] are neighbours.
        # Small example along one axis of length 4: x = a[0:3], y = a[1:4]; pairs (0,1), (1,2), (2,3).
        s0[ax] = slice(0, -1); s1[ax] = slice(1, None)
        # Indexing with a tuple of slices gives two views of the same array, shifted by one voxel along ax.
        x, y = a[tuple(s0)], a[tuple(s1)]
        # Only pairs whose first voxel is non-zero count (the background would make every image look flat).
        m = x != 0
        # Share of counted pairs with equal values (a float 0-1); 1.0 when no voxel is non-zero.
        fr.append(float((x[m] == y[m]).mean()) if m.any() else 1.0)
    # The reference's return value, plus `fr` at the end (the one change, see the docstring).
    return dt, len(u), whole, most, round(float(c.max() / a.size), 3), round(min(fr), 3), round(float(np.mean(fr)), 3), fr


# ---------------------------------------------------------------------------------------------------------
# Section 4. The synthetic images
# ---------------------------------------------------------------------------------------------------------
def world_coordinates():
    """World mm of every voxel centre of the shared grid (RAS, centred on world (0, 0, 0)).

    Returns
        (x, y, z, affine): x, y, z are float64 arrays of shape GRID_SHAPE (48, 52, 40) holding the world
        coordinate in mm of each voxel centre along that world axis; affine is the 4 x 4 voxel -> world
        matrix (diagonal VOXEL_MM, translation so that the grid centre is at 0 mm).
    Example
        x[0, 0, 0] = -35.25 and x[47, 0, 0] = +35.25 (48 voxels of 1.5 mm).
    """
    # np.eye(4) is the 4 x 4 identity matrix (float64); it becomes the voxel -> world affine.
    affine = np.eye(4)
    # For each axis (0 = x, 1 = y, 2 = z): voxel size on the diagonal, and a translation so that the middle
    # voxel position (n - 1) / 2 lands on 0 mm.
    for axis in range(3):
        # Diagonal element: mm per voxel step along this axis (positive = R, A, S, i.e. RAS).
        affine[axis, axis] = VOXEL_MM
        # Translation column: world position of voxel 0 = -VOXEL_MM * (n - 1) / 2.
        affine[axis, 3] = -VOXEL_MM * (GRID_SHAPE[axis] - 1) / 2.0
    # np.indices(GRID_SHAPE) gives the voxel index of every voxel along each axis: shape (3, 48, 52, 40);
    # ijk[0][i, j, k] = i, ijk[1][i, j, k] = j, ijk[2][i, j, k] = k. astype(float64) for the multiplication.
    ijk = np.indices(GRID_SHAPE).astype(np.float64)
    # World x of every voxel: scale and shift the i index (the affine is diagonal, so no j or k term).
    x = affine[0, 0] * ijk[0] + affine[0, 3]
    # World y from the j index.
    y = affine[1, 1] * ijk[1] + affine[1, 3]
    # World z from the k index.
    z = affine[2, 2] * ijk[2] + affine[2, 3]
    # DEBUG CHECK: x.shape == (48, 52, 40); x.min() == -35.25; x.max() == 35.25.
    return x, y, z, affine


def make_arrays():
    """The four voxel arrays, all on the shared grid (numpy axes = world x, y, z of world_coordinates).

    Returns
        a dict (Python mapping) name -> array:
          "parcels"     int16, values 0-8 (0 outside the ellipsoid, label n = nearest parcel centre n - 1);
          "anat_u8"     uint8, 0 outside, 1-255 inside (smooth brightness + uniform noise);
          "seg_float"   float32 copy of parcels (whole values stored as floats);
          "mask_noise"  float32, 0 outside, 0.5-0.9 inside (not whole).
    """
    # The world coordinates of every voxel centre (the affine is not needed here: `_` ignores it).
    x, y, z, _ = world_coordinates()
    # Inside the ellipsoid: (x/a)^2 + (y/b)^2 + (z/c)^2 <= 1. `**` is the power operator; the comparison
    # gives a bool array of shape GRID_SHAPE (True inside).
    inside = (x / ELLIPSOID_MM[0]) ** 2 + (y / ELLIPSOID_MM[1]) ** 2 + (z / ELLIPSOID_MM[2]) ** 2 <= 1.0
    # Squared distance of every voxel to each of the 8 centres, one array per centre.
    distance_list = []
    # `for cx, cy, cz in ...` unpacks each (x, y, z) tuple of the centre list into three names.
    for cx, cy, cz in PARCEL_CENTRES_MM:
        # Squared distance in mm^2 (the square root is not needed to find the nearest centre).
        distance_list.append((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2)
    # np.stack puts the 8 arrays on a new first axis: shape (8, 48, 52, 40).
    distances = np.stack(distance_list)
    # np.argmin(axis=0): index (0-7) of the nearest centre for every voxel; + 1 gives labels 1-8.
    # DEBUG CHECK: nearest.min() == 1, nearest.max() == 8.
    nearest = np.argmin(distances, axis=0) + 1
    # np.where(cond, A, B): A where cond is True, B elsewhere -> labels inside, 0 outside; stored as int16.
    parcels = np.where(inside, nearest, 0).astype(np.int16)
    # The random generator with the fixed seed (numpy's recommended Generator API; reproducible).
    generator = np.random.default_rng(NOISE_SEED)
    # Normalised ellipsoid radius: 0 at the centre, 1 on the surface.
    radius = np.sqrt((x / ELLIPSOID_MM[0]) ** 2 + (y / ELLIPSOID_MM[1]) ** 2 + (z / ELLIPSOID_MM[2]) ** 2)
    # A smooth brightness: 200 at the centre falling to 110 at the surface (darker towards the edge).
    smooth = 200.0 - 90.0 * radius
    # Uniform noise in [-40, 40) for every voxel (the first draw of the generator).
    noise = generator.uniform(-40.0, 40.0, size=GRID_SHAPE)
    # Rounded, clipped to 1-255 inside (so inside is never 0), 0 outside; stored as uint8 (0-255).
    anat = np.where(inside, np.clip(np.round(smooth + noise), 1, 255), 0).astype(np.uint8)
    # Whole label values stored as 32-bit floats (the name word "seg" makes it a label map).
    seg_float = parcels.astype(np.float32)
    # Values 0.5-0.9 inside (second draw of the generator), 0 outside: never whole inside -> a scan.
    mask_noise = np.where(inside, 0.5 + generator.uniform(0.0, 0.4, size=GRID_SHAPE), 0.0).astype(np.float32)
    # DEBUG CHECK: parcels.dtype == int16, anat.dtype == uint8, len(np.unique(parcels)) == 9.
    return {"parcels": parcels, "anat_u8": anat, "seg_float": seg_float, "mask_noise": mask_noise}


# ---------------------------------------------------------------------------------------------------------
# Section 5. Writing the image files
# ---------------------------------------------------------------------------------------------------------
def write_nifti(path, array, affine, slope=None):
    """Writes one NIfTI-1 file (gzip-compressed when the name ends in .gz, chosen by nibabel).

    Parameters
        path:   the output file.
        array:  the voxel values to store, in their own dtype (no conversion).
        affine: the 4 x 4 voxel -> world matrix (RAS mm).
        slope:  scl_slope to store in the header (None = no scaling). With a slope, `array` holds the STORED
                codes: a reader that applies the scaling sees array * slope.
    Side effect: writes (or replaces) `path`.
    """
    # Nifti1Image wraps the array and the affine in an image object with a fresh header.
    image = nib.Nifti1Image(array, affine)
    # The header's stored type = the array's own type (int16, uint8 or float32), so nothing is converted.
    image.header.set_data_dtype(array.dtype)
    # `is not None` checks that a slope was given (0 would be a valid but meaningless number here).
    if slope is not None:
        # Store scl_slope = slope and scl_inter = 0 in the header.
        image.header.set_slope_inter(slope, 0.0)
        # A new image made from the same array with that header: nibabel writes the array's values as the
        # stored codes (it does not divide by the slope), so a reader sees code * slope.
        image = nib.Nifti1Image(array, affine, header=image.header)
        # Making the image can reset the scaling fields; set them again so they are written.
        image.header.set_slope_inter(slope, 0.0)
    # nib.save writes the header and voxels; the .gz ending makes it gzip-compressed.
    nib.save(image, path)


def reordered(array, affine, codes):
    """The same world image stored in another voxel axis order.

    Parameters
        array:  voxel array in the order of `affine` (here RAS).
        affine: its 4 x 4 voxel -> world matrix.
        codes:  the target axis codes, one letter per axis, e.g. ("L", "A", "S") = first axis runs to the
                Left, second to Anterior, third to Superior.
    Returns
        (new_array, new_affine): the voxels in the new order and the matching affine, so that every value
        keeps its world position (nibabel's orientation tools).
    Example
        reordered(a, aff, ("L", "A", "S")) flips the first axis; the shape stays (48, 52, 40).
        reordered(a, aff, ("P", "S", "R")) gives shape (52, 40, 48): first axis = y reversed (P),
        then z (S), then x (R).
    """
    # io_orientation: for each voxel axis, which world axis it follows and in which direction (an n x 2
    # "ornt" array of (world axis, +1 / -1)).
    start = nib.orientations.io_orientation(affine)
    # The same kind of array for the wanted letters.
    target = nib.orientations.axcodes2ornt(codes)
    # The permutation and flips that turn the start order into the target order.
    transform = nib.orientations.ornt_transform(start, target)
    # Apply them to the voxel array (axes swapped and reversed; a view, not yet a copy).
    new_array = nib.orientations.apply_orientation(array, transform)
    # The affine of the new order: old affine times the voxel-index change (`@` = matrix product).
    new_affine = affine @ nib.orientations.inv_ornt_aff(transform, array.shape)
    # np.ascontiguousarray makes a compact copy in memory order, which nibabel writes as is.
    # DEBUG CHECK: nib.aff2axcodes(new_affine) == codes.
    return np.ascontiguousarray(new_array), new_affine


def write_minc_copies(folder, arrays, affine, minc_bin):
    """MINC 2 copies of parcels and anat_u8 made with nii2mnc (kept integer: no -float).

    Parameters
        folder:   the output folder (v11/).
        arrays:   the dict of make_arrays().
        affine:   the shared RAS affine.
        minc_bin: folder that holds nii2mnc ("" = not known).
    Returns
        the list of .mnc names written ([] when nii2mnc is missing, with a message).
    Raises
        subprocess.CalledProcessError when nii2mnc fails (check=True).
    """
    # The names written, returned to main so that their reference numbers are computed too.
    minc_written = []
    # The full path of nii2mnc, or "" when no folder is known (the `X if cond else Y` form).
    nii2mnc = os.path.join(minc_bin, "nii2mnc") if minc_bin else ""
    # Without nii2mnc the two .mnc files are skipped; the browser suite skips them as well.
    if not (nii2mnc and os.path.exists(nii2mnc)):
        print("nii2mnc not found: parcels.mnc and anat_u8.mnc not written (the suite skips them)")
        return minc_written
    # One copy per base name.
    for base in ["parcels", "anat_u8"]:
        # nii2mnc reads an uncompressed .nii: a temporary file beside the outputs (f"..." = formatted text).
        plain = os.path.join(folder, f"{base}_tmp.nii")
        # The temporary NIfTI with the same voxels and affine.
        write_nifti(plain, arrays[base], affine)
        # Run nii2mnc: -quiet = no progress text, -clobber = replace the .mnc; check=True raises on failure.
        subprocess.run([nii2mnc, "-quiet", "-clobber", plain, os.path.join(folder, f"{base}.mnc")], check=True)
        # The temporary file is not needed any more.
        os.remove(plain)
        # nii2mnc writes the user name, the computer name and the full command line (with folders) into
        # the header attributes :ident and :history. The test data that is shared must carry neither, so
        # both are rewritten (make_minc_header_neutral, below; the voxel values are not touched).
        make_minc_header_neutral(minc_bin, os.path.join(folder, f"{base}.mnc"),
                                 f"nii2mnc {base}_tmp.nii {base}.mnc")
        # Record the name.
        minc_written.append(f"{base}.mnc")
    return minc_written


def make_minc_header_neutral(minc_bin, minc_path, neutral_history):
    """Empty the :ident attribute and set :history to `neutral_history` (bare file names only).

    Parameters
        minc_bin:        folder that holds the minc-toolkit programs ("" = look on the PATH).
        minc_path:       the .mnc file to change in place (MINC 1 or MINC 2).
        neutral_history: the text for :history, for example "nii2mnc parcels_tmp.nii parcels.mnc".
    Side effect
        the two header attributes of `minc_path` are replaced; the voxels and the other attributes stay.
    Raises
        subprocess.CalledProcessError when minc_modify_header fails (check=True).
    """
    # minc_modify_header is the minc-toolkit program that edits header attributes in place.
    # It is looked for in the folder of nii2mnc first (the same minc-toolkit), then on the PATH.
    modify_tool = os.path.join(minc_bin, "minc_modify_header") if minc_bin else ""
    # `os.path.exists` is False for "" too, so the PATH is searched when no folder is known.
    if not os.path.exists(modify_tool):
        # `shutil.which` returns the full path of a program on the PATH, or None.
        modify_tool = shutil.which("minc_modify_header")
    # Without the program the header keeps the user and computer names, so the script says so loudly.
    if not modify_tool:
        print(f"WARNING {minc_path}: minc_modify_header not found, so its header keeps the user, machine and paths")
        return
    # "-sinsert :name=value" sets the global attribute `name` to the text `value`.
    # DEBUG CHECK: `mincheader parcels.mnc | grep -E "ident|history"` shows ident = "" and the neutral history.
    subprocess.run([modify_tool, "-sinsert", ":ident=", "-sinsert", f":history={neutral_history}\n", minc_path],
                   check=True)


def write_colour_table(folder):
    """parcels.lut.txt: a FreeSurfer-style text table (number, name, R G B A), labels 0-8.

    Side effect: writes <folder>/parcels.lut.txt (read by the page's parseLabelTableText and the launcher's
    --lut). A = 0 means opaque in FreeSurfer tables.
    """
    # `with open(...) as table` opens the file for writing text ("w", replaces it) and closes it at the end.
    with open(os.path.join(folder, "parcels.lut.txt"), "w", encoding="utf-8") as table:
        # Label 0 = background, black.
        table.write("0  Unknown  0 0 0 0\n")
        # enumerate(..., start=1) gives (1, colour 1), (2, colour 2), ...; (r, g, b) unpacks the colour.
        for number, (r, g, b) in enumerate(PARCEL_COLOURS, start=1):
            table.write(f"{number}  parcel_{number}  {r} {g} {b} 0\n")


def write_view_file(folder):
    """v11_view.json: a view file for the launcher test (crosshair on parcel 8's centre, axial zoom 2).

    Format (js/36_viewstate.js): kind "marvin-view", version 1, crosshair_mm (world RAS mm), layout
    {large, fourth}, and per plane its zoom and centre_mm (the world point at the middle of the view).
    """
    # A plain Python dict; json.dump turns None into null.
    view = {"kind": "marvin-view", "version": 1, "app": "mkdata11.py", "saved": "2026-11-16T00:00:00Z",
            "crosshair_mm": [12.0, 14.0, 8.0], "layout": {"large": None, "fourth": "3d"},
            "views": [{"plane": "sagittal", "zoom": 1, "centre_mm": [12.0, 0.0, 0.0]},
                      {"plane": "coronal", "zoom": 1, "centre_mm": [0.0, 14.0, 0.0]},
                      {"plane": "axial", "zoom": 2, "centre_mm": [12.0, 14.0, 8.0]}]}
    # Write it as indented JSON text.
    with open(os.path.join(folder, "v11_view.json"), "w", encoding="utf-8") as view_file:
        json.dump(view, view_file, indent=2)


def write_expected_numbers(folder, names):
    """v11_expected.json: the reference numbers (reference_stats) of every image in `names`.

    Each entry: dtype, distinct, whole, most_frequent, most_share, fraction_min, fraction_mean_rounded (the
    reference's printed, rounded values), reference_mean (unrounded mean, compared by tests_v11.js to 1e-9)
    and fractions (per axis). Also prints one line per file.
    """
    # The dict that becomes the JSON file: file name -> its numbers.
    expected = {}
    for n in names:
        # Unpack the 8 items of reference_stats into named variables.
        dt, distinct, whole, most, most_share, fmin, fmean, fractions = reference_stats(os.path.join(folder, n))
        # int() / float() turn numpy numbers into plain Python numbers, which json can write.
        expected[n] = {"dtype": dt, "distinct": int(distinct), "whole": whole, "most_frequent": float(most),
                       "most_share": most_share, "fraction_min": fmin, "fraction_mean_rounded": fmean,
                       "reference_mean": float(np.mean(fractions)), "fractions": fractions}
        # DEBUG CHECK: parcels.nii.gz -> int16, 9 values, whole True, most frequent 0, mean about 0.924.
        print(f"{n}: {dt}, {distinct} values, whole {whole}, most frequent {most}, equal neighbours mean {np.mean(fractions):.6f}")
    with open(os.path.join(folder, "v11_expected.json"), "w", encoding="utf-8") as expected_file:
        json.dump(expected, expected_file, indent=2)


# ---------------------------------------------------------------------------------------------------------
# Section 6. Command line
# ---------------------------------------------------------------------------------------------------------
def main():
    """Reads the options, refuses to replace files without --overwrite, writes testdata/v11/. Returns the
    exit status (0 written or dry run, 2 refused)."""
    # The default nii2mnc folder: $DP_MINC_BIN, else the folder of nii2mnc on the PATH, else "".
    # shutil.which returns the program's path or None; `or ""` turns None into "".
    default_minc_bin = os.environ.get("DP_MINC_BIN") or os.path.dirname(shutil.which("nii2mnc") or "")
    # The parser: each add_argument is one option; --help is made from the help texts.
    parser = argparse.ArgumentParser(description="MARVIN 1.1 test data (see the top of this file).")
    parser.add_argument("--out", default="testdata", help="folder that gets v11/ (default testdata)")
    parser.add_argument("--minc-bin", default=default_minc_bin, help="folder of nii2mnc")
    # action="store_true": the option takes no value; it is True when given.
    parser.add_argument("--dry-run", action="store_true", help="list the files, write nothing")
    parser.add_argument("--overwrite", action="store_true", help="replace files that exist")
    # args.out, args.minc_bin (dash becomes underscore), args.dry_run, args.overwrite.
    args = parser.parse_args()
    # The output folder <out>/v11.
    folder = os.path.join(args.out, "v11")
    # The output files that exist already (a list comprehension: keep each name whose file exists).
    existing = [n for n in OUTPUT_NAMES if os.path.exists(os.path.join(folder, n))]
    # --dry-run: list what would be written and stop.
    if args.dry_run:
        for n in OUTPUT_NAMES:
            # The ' (exists)' note only for files already there.
            note = " (exists)" if n in existing else ""
            print(f"would write {os.path.join(folder, n)}{note}")
        return 0
    # Never replace files silently (AGENTS.md §7): refuse with status 2 unless --overwrite.
    if existing and not args.overwrite:
        print(f"refused: {len(existing)} files exist in {folder} ({', '.join(existing[:3])} ...); use --overwrite", file=sys.stderr)
        return 2
    # Create v11/ (and <out>/) if missing; exist_ok=True: no error when it exists.
    os.makedirs(folder, exist_ok=True)
    # The four synthetic arrays and the shared affine.
    arrays = make_arrays()
    _, _, _, affine = world_coordinates()
    # The NIfTI files: RAS copies, the LAS and PSR reorderings, and the scaled copy.
    write_nifti(os.path.join(folder, "parcels.nii.gz"), arrays["parcels"], affine)
    las_array, las_affine = reordered(arrays["parcels"], affine, ("L", "A", "S"))
    write_nifti(os.path.join(folder, "parcels_LAS.nii.gz"), las_array, las_affine)
    write_nifti(os.path.join(folder, "parcels_scaled.nii.gz"), arrays["parcels"], affine, slope=2.0)
    write_nifti(os.path.join(folder, "anat_u8.nii.gz"), arrays["anat_u8"], affine)
    psr_array, psr_affine = reordered(arrays["anat_u8"], affine, ("P", "S", "R"))
    write_nifti(os.path.join(folder, "anat_u8_PSR.nii.gz"), psr_array, psr_affine)
    write_nifti(os.path.join(folder, "seg_float.nii.gz"), arrays["seg_float"], affine)
    write_nifti(os.path.join(folder, "mask_noise.nii.gz"), arrays["mask_noise"], affine)
    # The MINC 2 copies (when nii2mnc is there).
    minc_written = write_minc_copies(folder, arrays, affine, args.minc_bin)
    # The colour table, the view file, and the reference numbers of every image written.
    write_colour_table(folder)
    write_view_file(folder)
    write_expected_numbers(folder, NIFTI_NAMES + minc_written)
    print(f"written: {folder}")
    return 0


# Runs main() only when the file is started as a program (not when it is imported); its return value
# becomes the exit status.
if __name__ == "__main__":
    sys.exit(main())
