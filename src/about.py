"""v4.2: the About tab (credit, licence, references, third-party notices).

Used by build.py. One source for two outputs:
  - the About tab's panel inside the page (about_panel(); the tab button and the styles are in page.html
    and css/app.css);
  - THIRD_PARTY_NOTICES.md for the repository (notices_md()).
The full licence texts are read from licenses/ (one file per component), so the page
carries every notice the bundled code and data require, also when the HTML file is
passed around on its own.
"""
import html
import os

HERE = os.path.dirname(os.path.abspath(__file__))
LIC = os.path.join(HERE, "licenses")

AUTHOR = "Walter Adame Gonzalez"
AFFILIATION = "VANDAlab and AGINGlab – Douglas Mental Health University Institute"
# MARVIN 1.0: the McGill address is the public contact
EMAIL = "walter.adamegonzalez@mail.mcgill.ca"
YEAR = "2026"


def _read(name):
    with open(os.path.join(LIC, name), encoding="utf-8") as f:
        return f.read().rstrip("\n")


# (name, version, what it does in MARVIN, licence, copyright, licence file(s))
THIRD_PARTY = [
    # MARVIN 1.0: compiled CSS instead of the Play CDN script. The CSS that the tailwindcss tool
    # writes includes Tailwind's Preflight base styles, which are based on modern-normalize (MIT).
    ("Tailwind CSS", "3.4.17, compiled CSS",
     "page layout and styling: CSS written at build time by the tailwindcss tool (the tool itself is not in this file); "
     "its Preflight base styles are based on modern-normalize",
     "MIT",
     "Copyright (c) Tailwind Labs, Inc.; modern-normalize: Copyright (c) Nicolas Gallagher, Jonathan Neal, Sindre Sorhus",
     ["tailwindcss.txt", "modern-normalize_MIT.txt"]),
    ("three.js", "r128", "the 3D view (surfaces, markers)", "MIT",
     "Copyright © 2010-2021 three.js authors", ["threejs.txt"]),
    ("pako", "2.1.0", "gzip reading and writing (.nii.gz, .mnc.gz, project ZIPs)", "MIT and Zlib",
     "Copyright (C) 2014-2017 Vitaly Puzrin and Andrei Tuputcyn; zlib Copyright (C) 1995-2013 Jean-loup Gailly and Mark Adler",
     ["pako.txt", "zlib.txt"]),
    # MARVIN 1.0 (F5): Lucide's ISC text names Feather's MIT portions, so Feather's own MIT text travels too
    ("Lucide", "0.469.0", "icons", "ISC (parts MIT, from Feather)",
     "Copyright (c) Lucide Contributors 2022; portions Copyright (c) Cole Bemis 2013-2023 (Feather)",
     ["lucide.txt", "feather_MIT.txt"]),
    # MARVIN 1.0 (F2, F3): jsfive (published by NIST) states that it is in the public domain, but it is a port of
    # pyfive, whose BSD 3-Clause licence asks for its notice, conditions and disclaimer in every copy
    ("jsfive", "0.4.2, modified for MARVIN",
     "reading HDF5, i.e. MINC 2 files. Modified for MARVIN: four patches (phase-change object headers, "
     "dense attribute storage as libminc writes it, typed-array reads of chunked and contiguous datasets); "
     "see src/jsfive_patch.py",
     "public domain (jsfive's own statement); contains code ported from pyfive (BSD 3-Clause)",
     "jsfive: published by the U.S. National Institute of Standards and Technology (github.com/usnistgov/jsfive); "
     "pyfive: Copyright (c) 2016 Jonathan J. Helmus",
     ["jsfive.txt", "pyfive_BSD-3.txt"]),
    ("Inter (font)", "Google Fonts, latin + latin-ext", "interface text", "SIL Open Font License 1.1",
     "Copyright 2016 The Inter Project Authors", ["font_inter_OFL.txt"]),
    ("JetBrains Mono (font)", "Google Fonts, latin + latin-ext", "numbers and code", "SIL Open Font License 1.1",
     "Copyright 2020 The JetBrains Mono Project Authors", ["font_jetbrains_mono_OFL.txt"]),
    # MARVIN 1.0 (LP3b, decision L4): the FreeSurfer colour table and the Freeview colour maps were removed, and
    # with them the row "FreeSurfer colour table and Freeview colour maps" (FreeSurfer Software License, Part B).
    ("bicpl colour maps (minc-toolkit)", "Volumes/colour_coding.c",
     "the MINC Display colour maps (hot metal, cold metal, spectral, green, red and purple metal, lime and their negatives)",
     "permission notice", "Copyright 1993-1995 David MacDonald, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University",
     ["bicpl.txt"]),
    # MARVIN 1.0: Matplotlib's licence asks for a brief summary of the changes. The tables were
    # checked on Nov 15 2026 against matplotlib/_cm_listed.py: every entry equals round(255 * value).
    # MARVIN 1.0 (LP3b, N3): jet = Matplotlib's _jet_data segments (matplotlib/_cm.py, 3.9.2) sampled at 256 levels.
    ("Matplotlib colour maps", "Matplotlib 3.7.5 (jet: 3.9.2)",
     "the viridis, magma, inferno, plasma and cividis maps: 256-entry tables from matplotlib/_cm_listed.py, "
     "rounded to 8-bit RGB; no other change. The jet map: the _jet_data segments of matplotlib/_cm.py sampled "
     "at 256 levels as Matplotlib does, rounded to 8-bit RGB; no other change. viridis, magma, inferno and plasma were made by Nathaniel J. Smith "
     "and Stéfan van der Walt (viridis with Eric Firing) and released by their authors under CC0 1.0; cividis was "
     "made by Jamie R. Nuñez, Christopher R. Anderton and Ryan S. Renslow (PNNL, cmaputil)",
     "Matplotlib License; cividis also under the cmaputil licence (Battelle)",
     "Copyright (c) 2012- Matplotlib Development Team; cividis: Copyright (c) 2017, Battelle Memorial Institute",
     ["matplotlib.txt", "cividis_cmaputil.txt"]),
    # MARVIN 1.0 (LP3b): re-sourced from Google's own file (was Freeview's copy; the values are identical).
    ("Turbo colour map", "turbo_colormap.c (2019)",
     "the Turbo colour map: the 256-entry 8-bit table turbo_srgb_bytes from Anton Mikhailov's "
     "\"Turbo Colormap Look-up Table\" (gist.github.com/mikhailov-work), written as hex; no other change",
     "Apache License 2.0", "Copyright 2019 Google LLC (Anton Mikhailov)", ["apache-2.0.txt"]),
]

# MARVIN 1.0 (LP1): every file in vendor/ must name the THIRD_PARTY row (by its first column) whose notices
# cover it. src/check_licences.py fails when a vendor file is missing here, so a new library cannot enter
# the page without its notice.
VENDOR_FILES = {
    "three_r128.min.js": "three.js",
    "pako_2.1.0.min.js": "pako",
    "lucide_0.469.0.min.js": "Lucide",
    "jsfive-0.4.2-hdf5.js": "jsfive",
    "inter_latin.woff2": "Inter (font)",
    "inter_latin-ext.woff2": "Inter (font)",
    "jetbrainsmono_latin.woff2": "JetBrains Mono (font)",
    "jetbrainsmono_latin-ext.woff2": "JetBrains Mono (font)",
}

# MARVIN 1.0 (LP2): the SPDX identifiers used in the header comments of src/js/*.js, and the licence file in
# licenses/ that each one refers to. src/check_licences.py fails when a source file uses an identifier
# that is not listed here, or whose licence text is not in the page.
LICENSE_REFS = {
    "MIT": "marvin_MIT.txt",
    "Apache-2.0": "apache-2.0.txt",
    "LicenseRef-Matplotlib": "matplotlib.txt",
    "LicenseRef-cmaputil-Battelle": "cividis_cmaputil.txt",
    "LicenseRef-MNI-bicpl": "bicpl.txt",
}

FREESURFER_REF = ("Fischl B. FreeSurfer. <i>NeuroImage</i>. 2012;62(2):774–781. "
                  '<a href="https://doi.org/10.1016/j.neuroimage.2012.01.021">doi:10.1016/j.neuroimage.2012.01.021</a>')
MINC_REF = ("Vincent RD, Neelin P, Khalili-Mahani N, Janke AL, Fonov VS, Robbins SM, Baghdadi L, Lerch J, Sled JG, "
            "Adalat R, MacDonald D, Zijdenbos AP, Collins DL, Evans AC. MINC 2.0: a flexible format for multi-modal images. "
            "<i>Frontiers in Neuroinformatics</i>. 2016;10:35. "
            '<a href="https://doi.org/10.3389/fninf.2016.00035">doi:10.3389/fninf.2016.00035</a>')
CIVIDIS_REF = ("Nuñez JR, Anderton CR, Renslow RS. Optimizing colormaps with consideration for color vision deficiency "
               "to enable accurate interpretation of scientific data. <i>PLoS ONE</i>. 2018;13(7):e0199239. "
               '<a href="https://doi.org/10.1371/journal.pone.0199239">doi:10.1371/journal.pone.0199239</a>')

# MARVIN 1.0 (LP5, F9): references for the methods and colour maps, each checked on Nov 16 2026 against
# Crossref (api.crossref.org/works/<doi>: authors, title, journal, volume, issue, pages, year) and, for
# Collins 1994, PubMed (PMID 8126267); the two web sources were opened (titles and date as shown there).
COLLINS_REF = ("Collins DL, Neelin P, Peters TM, Evans AC. Automatic 3D intersubject registration of MR volumetric "
               "data in standardized Talairach space. <i>Journal of Computer Assisted Tomography</i>. "
               "1994;18(2):192–205. "
               '<a href="https://doi.org/10.1097/00004728-199403000-00005">doi:10.1097/00004728-199403000-00005</a>')
BOOKSTEIN_REF = ("Bookstein FL. Principal warps: thin-plate splines and the decomposition of deformations. "
                 "<i>IEEE Transactions on Pattern Analysis and Machine Intelligence</i>. 1989;11(6):567–585. "
                 '<a href="https://doi.org/10.1109/34.24792">doi:10.1109/34.24792</a>')
LORENSEN_REF = ("Lorensen WE, Cline HE. Marching cubes: a high resolution 3D surface construction algorithm. "
                "<i>ACM SIGGRAPH Computer Graphics</i> (SIGGRAPH '87). 1987;21(4):163–169. "
                '<a href="https://doi.org/10.1145/37402.37422">doi:10.1145/37402.37422</a>')
HUNTER_REF = ("Hunter JD. Matplotlib: a 2D graphics environment. <i>Computing in Science &amp; Engineering</i>. "
              "2007;9(3):90–95. "
              '<a href="https://doi.org/10.1109/MCSE.2007.55">doi:10.1109/MCSE.2007.55</a>')
VIRIDIS_REF = ("Smith N, van der Walt S. A better default colormap for Matplotlib. Talk at SciPy 2015, Austin TX. "
               '<a href="https://bids.github.io/colormap/">bids.github.io/colormap</a>')
TURBO_REF = ("Mikhailov A. Turbo, an improved rainbow colormap for visualization. Google Research blog, "
             "20 August 2019. "
             '<a href="https://research.google/blog/turbo-an-improved-rainbow-colormap-for-visualization/">'
             "research.google/blog/turbo-an-improved-rainbow-colormap-for-visualization</a>")

def _pre(name):
    return "<pre>" + html.escape(_read(name)) + "</pre>"


def about_panel(version, date_text):
    rows = []
    for name, ver, what, lic, cr, _files in THIRD_PARTY:
        rows.append(
            f"<tr><td><b>{html.escape(name)}</b><br><span class=\"text-slate-500\">{html.escape(ver)}</span></td>"
            f"<td>{html.escape(what)}</td><td>{html.escape(lic)}<br><span class=\"text-slate-500\">{html.escape(cr)}</span></td></tr>"
        )
    details = []
    seen = set()
    for name, _ver, _what, lic, _cr, files in THIRD_PARTY:
        for fn in files:
            if fn in seen:
                continue
            seen.add(fn)
            details.append(f"<details><summary>{html.escape(name)}: {html.escape(lic)} (<code>{fn}</code>)</summary>{_pre(fn)}</details>")
    return f"""
    <!-- ===================================================================== -->
    <!-- v4.2: ABOUT TAB (credit, licence, references, third-party notices)    -->
    <!-- ===================================================================== -->
    <section id="aboutPanel" role="tabpanel" aria-labelledby="aboutTab" tabindex="0">
      <article class="guide dp-about">
        <h1>About MARVIN</h1>
        <p class="dp-about-longname">Walter's MAgnetic Resonance images Visualization INterface</p>
        <p class="dp-about-version">Version {html.escape(version)} · {html.escape(date_text)}</p>

        <h2>Author</h2>
        <p class="dp-credit">
          <b>{AUTHOR}</b><br>
          {html.escape(AFFILIATION)}<br>
          <a href="mailto:{EMAIL}">{EMAIL}</a>
        </p>
        <p>
          Copyright © {YEAR} {AUTHOR}. MARVIN was designed and developed by {AUTHOR},
          with coding assistance from Claude (Anthropic).
        </p>

        <h2>How to cite</h2>
        <p>
          {AUTHOR}. <i>MARVIN: Walter's MAgnetic Resonance images Visualization INterface</i>, version {html.escape(version)} [software]. {YEAR}.
          If you publish results obtained with MARVIN, please also cite the tools below whose
          file formats and methods it uses.
        </p>

        <h2>Licence</h2>
        <p>
          MARVIN's own code is released under the <b>MIT License</b> (full text below). The
          third-party code and data inside this file keep their own licences, listed further down.
        </p>
        <details open><summary>MIT License: MARVIN</summary>{_pre("marvin_MIT.txt")}</details>
        <div class="guide-note">
          <b>Research software.</b> MARVIN is not a medical device. It has not been reviewed or
          approved by any regulatory agency and must not be used for clinical diagnosis or treatment.
        </div>

        <h2>Tools it builds on</h2>
        <h3>MINC and minc-toolkit</h3>
        <p>
          McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University
          (<a href="https://github.com/BIC-MNI/minc-toolkit-v2">github.com/BIC-MNI/minc-toolkit-v2</a>).
        </p>
        <ul>
          <li>MARVIN reads and writes MINC 1 and MINC 2 volumes (<code>.mnc</code>, <code>.mnc.gz</code>) and MINC <code>.xfm</code> transforms.</li>
          <li>Its viewer, labelling and hand-alignment follow the minc-toolkit programs <b>Display</b> and <b>Register</b> by David MacDonald.</li>
          <li>The names of the six transform types in Register (for example "3 Rot'ns &amp; 3 Transl'ns") are those of MINC <b>register</b> (Copyright David MacDonald, McConnell Brain Imaging Centre).</li>
          <li>The MINC Display colour maps are copied from bicpl (<code>Volumes/colour_coding.c</code>), part of minc-toolkit.</li>
          <li>Tested against minc-toolkit 1.9.18 (<code>nii2mnc</code>, <code>mincresample</code>, <code>mincinfo</code>).</li>
          <li>The landmark fits (the six transform types and the thin-plate spline) follow the transform families of <code>tagtoxfm</code> (mni_autoreg) and were tested against its output.</li>
        </ul>
        <ul class="dp-refs"><li>{MINC_REF}</li><li>{COLLINS_REF}</li></ul>

        <h3>FreeSurfer and Freeview</h3>
        <p>
          Laboratory for Computational Neuroimaging, Athinoula A. Martinos Center for Biomedical
          Imaging, Massachusetts General Hospital
          (<a href="https://surfer.nmr.mgh.harvard.edu">surfer.nmr.mgh.harvard.edu</a>).
        </p>
        <ul>
          <li>MARVIN reads and writes FreeSurfer <code>.lta</code> transforms and colour tables in the <code>FreeSurferColorLUT.txt</code> format.</li>
          <li>It contains no FreeSurfer code or data. To see FreeSurfer's label names and colours, load your own <code>FreeSurferColorLUT.txt</code> once with "Load colour table…": the last table you loaded is remembered and used for label files opened without their own table.</li>
          <li>The Files list (drawing order, eye, opacity) follows <b>Freeview</b>.</li>
          <li>Tested against FreeSurfer 8.1.0 (<code>mri_vol2vol</code>, <code>lta_convert</code>, <code>mri_info</code>, <code>fspython</code>).</li>
        </ul>
        <ul class="dp-refs"><li>{FREESURFER_REF}</li></ul>

        <h3>Other formats and test tools</h3>
        <p>
          MARVIN also reads and writes NIfTI-1 (<code>.nii</code>, <code>.nii.gz</code>), FSL FLIRT
          <code>.mat</code> and ITK <code>.txt</code> transforms; it contains no code from FSL or ITK. Its
          results were also checked with NiBabel, SciPy and ANTs <code>antsApplyTransforms</code>
          (<a href="https://nipy.org/nibabel">nipy.org/nibabel</a>, <a href="https://scipy.org">scipy.org</a>,
          <a href="https://github.com/ANTsX/ANTs">github.com/ANTsX/ANTs</a>), which are not part of the app.
        </p>

        <h3>Optional external processing tools (terminal launcher)</h3>
        <p>
          When opened from the terminal launcher (<code>marvin</code>), MARVIN 1.6 can run external
          Apptainer/Singularity deep-learning containers installed or registered manually by the user
          (<b>FONDUE v1.6</b>, <b>RAVEN v1.6</b>, <b>GOUHFI</b>, <b>FastSurferVINN</b> with <code>--seg_only</code>,
          standalone Apache-2.0 <b>SynthSeg</b>, <b>BISON</b>, and <b>micro-sam</b> on <code>.mnc</code> stacks).
          MARVIN contains none of those containers, third-party code or model weights; each external container
          keeps its own authors, licence and citation, shown inside the Processing Tools tab and recorded in every
          output's <code>.marvin_proc.json</code> sidecar.
        </p>

        <h3>Methods and colour maps</h3>
        <ul>
          <li>Label surfaces in 3D are built with the marching-cubes method (Lorensen and Cline).</li>
          <li>The non-linear landmark fit is a thin-plate spline (Bookstein).</li>
          <li>The viridis, magma, inferno, plasma and jet maps come from Matplotlib (Hunter; viridis and its family by Smith and van der Walt); cividis is described by Nuñez et al.; Turbo by Mikhailov.</li>
        </ul>
        <ul class="dp-refs"><li>{LORENSEN_REF}</li><li>{BOOKSTEIN_REF}</li><li>{HUNTER_REF}</li><li>{VIRIDIS_REF}</li><li>{CIVIDIS_REF}</li><li>{TURBO_REF}</li></ul>
        <p class="text-slate-500">
          MARVIN is an independent research tool. It is not a product of, and is not endorsed
          by, the Montreal Neurological Institute, McGill University, the McConnell Brain Imaging Centre,
          The General Hospital Corporation or the FreeSurfer developers.
        </p>

        <h2>Third-party code and data inside this file</h2>
        <table>
          <thead><tr><th>Component</th><th>Used for</th><th>Licence</th></tr></thead>
          <tbody>
            {chr(10).join(rows)}
          </tbody>
        </table>
        <p>Full licence texts, as each licence requires:</p>
        {chr(10).join(details)}
      </article>
    </section>
"""


def notices_md(version):
    out = [
        "# Third-party notices",
        "",
        f"MARVIN {version} is one HTML file. Besides its own code (MIT License, see `LICENSE`),",
        "the file contains the third-party code and data below. Each keeps its own licence; the full",
        "texts follow and are also shown in the app's About tab. This file is written by `src/build.py`",
        "from `src/licenses/`.",
        "",
        "| Component | Version | Used for | Licence | Copyright |",
        "|---|---|---|---|---|",
    ]
    for name, ver, what, lic, cr, _files in THIRD_PARTY:
        out.append(f"| {name} | {ver} | {what} | {lic} | {cr} |")
    seen = set()
    for name, _ver, _what, lic, _cr, files in THIRD_PARTY:
        for fn in files:
            if fn in seen:
                continue
            seen.add(fn)
            out += ["", f"## {name}: {lic} (`{fn}`)", "", "```", _read(fn), "```"]
    return "\n".join(out) + "\n"
