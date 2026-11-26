"""The Examples tab of MARVIN (since v4.4), used by build.py.

- examples_panel(): five
  worked examples, each a <details> block with numbered steps and screenshots. The screenshots
  come from examples/*.jpg (made from the synthetic test volumes with shot_live.sh, never from
  real scans) and are embedded as data: URIs, so the page stays one offline file.
"""
import base64
import html
import os

# (id, title, when to use it, steps html, [(image file, caption)], note html)
EXAMPLES = [
    (
        "ex-new",
        "1. Segment a scan from scratch",
        "You have a scan and no labels yet.",
        """
          <li><b>Open the scan</b>: <b>Open files…</b> (Ctrl/⌘+O) or drag it onto the window. In Chrome or Edge,
            <b>Open folder…</b> is better: MARVIN then knows the scan's folder and suggests it for the project.
            The first time you pick a folder, MARVIN asks once for its full path (paste it from the
            Explorer address bar), so that every message can show full paths.
            <!-- v5.0d (stage D, WP7): the two new ways to open files by their paths (WP2, WP3) -->
            With the paths in a terminal or a list: <b>Paste a list of paths…</b> in the Open dialog, or
            <code>marvin_open.py</code> (Instructions, section 3).</li>
          <li><b>Set the contrast</b> (the <b>Colour</b> card: click the file's chip in the top bar; in the Touch layout
            the Colour section): drag on the colour bar, or click <b>Mmax</b> or
            <b>Mmin</b>, type a value and press Enter.</li>
          <li>Segmentation card (the rail's <b>New segmentation</b> button, or the Segmentation section of the Touch
            layout) ▸ <b>New segmentation…</b>
            <ul>
              <li><b>Name</b>: by default the scan's name + <code>_seg</code> (for <code>sub01_T1w.nii.gz</code>:
                <code>sub01_T1w_seg</code>). The project folder, the labels file and the colour table get this name.</li>
              <li><b>Labels file format</b>: by default the scan's own format.</li>
              <li><b>Start from</b>: empty.</li>
              <li><b>Colour table</b>: numbered labels (Label 1 … Label 6). Give them names later in the
                All labels window (Space ▸ F ▸ L).</li>
              <li><b>Where</b>: Project folder on disk, then <b>Choose the scan's folder…</b> (the dialog shows the full
                path of the folder it will create).</li>
            </ul></li>
          <li>Press <b>Create segmentation</b>. The Segmentation section now shows the project folder's full
            path, with the buttons <b>Rename…</b> and <b>Copy path</b>.</li>
          <li><b>Paint</b>: pick a label in the palette at the bottom, paint with the brush, erase with the right button or Shift
            (or press <b>X</b> to switch between the brush and the eraser).
            Every edit is stored at once; a full version is saved every 10 minutes (set in Versions). Ctrl/⌘+S saves a named
            version (a checkpoint).</li>
          <li><b>Finish</b>: ✕ in the Segmentation section saves a version and closes the segmentation. Your result is
            the labels file <code>sub01_T1w_seg.nii.gz</code> in the project folder, with the same header as the scan.</li>
        """,
        [("ex1_newseg.jpg", "New segmentation… for ref.nii.gz (a synthetic test volume): the default name ref_seg and the folder it creates.")],
        "",
    ),
    (
        "ex-edit",
        "2. Edit an existing label file (no project yet)",
        "You have a scan and a labels file made elsewhere (FreeSurfer, FSL, a colleague), and want to correct it.",
        """
          <li><b>Open both files at once</b> (Open files… or Open folder…, tick the scan and the labels file). In the
            list, give the labels file the role <b>Segmentation (edit)</b>; add its colour table file
            (<code>…LUT.txt</code>, <code>.tsv</code>) if it has one.</li>
          <li>The <b>New segmentation</b> dialog opens with <b>Start from: the file …</b>. The name is again the
            scan's name + <code>_seg</code>; change it if you like.</li>
          <li>Press <b>Create segmentation</b> and edit. <b>Your original labels file is never changed</b>: the
            edits go to the new project folder, which holds the corrected labels file under the new name.</li>
        """,
        [("ex2_fromfile.jpg", "New segmentation… started from a labels file opened as Segmentation (edit), on ref.nii.gz (synthetic).")],
        """<p>A labels file opened as <b>Label map + colour table</b> (read-only, drawn on top) can become
          editable later with <b>Edit as segmentation…</b> in its details (tap it in the Files section). A labels
          file on another voxel grid is copied onto the scan's grid with nearest-neighbour resampling.</p>""",
    ),
    (
        "ex-continue",
        "3. Continue a segmentation",
        "You stopped yesterday and want to go on.",
        """
          <li><b>Open the same scan</b>. MARVIN recognises it (by its grid and a sample of its voxel values) and
            shows <b>Segmentation found</b> with <b>Continue it</b>, in a banner and in Versions.</li>
          <li>Press <b>Continue it</b>. The labels, the colour table and the layer transforms come back, and
            MARVIN checks that the project folder is still where it was.</li>
          <li>If it says <b>Project folder not found</b>, the folder was renamed or moved: see example 4.</li>
        """,
        [("ex3_continue.jpg", "Versions after opening the scan again: the saved segmentation, ready to continue.")],
        """<p><b>Another computer, or a browser whose storage was cleared</b>: Versions ▸ <b>Open project
          folder…</b> (pick the project folder) or <b>Import project ZIP</b>, then open the scan.</p>""",
    ),
    (
        "ex-rename",
        "4. Rename or move a project",
        "The name no longer fits, or you renamed or moved the folder in Explorer.",
        """
          <li><b>Rename in MARVIN</b> (recommended): with the segmentation open, Segmentation section (or
            Versions) ▸ <b>Rename…</b>, type the new name. The project folder, the labels file and the colour table
            get the new name together; the version files keep their numbered names, and
            <code>history.jsonl</code> records the rename. The first time, MARVIN may ask for the folder that
            holds the project folder (one level up).</li>
          <li><b>Renamed or moved in Explorer</b>: MARVIN notices at the next save (or when you come back to
            its window) and shows <b>Project folder not found</b>. It then writes nothing to disk, so no second
            folder appears; your edits are safe in the browser.</li>
          <li>Press <b>Find project folder…</b> and pick the folder where it is now (or the folder that holds it).
            MARVIN accepts it only if its <code>project.json</code> belongs to this segmentation.</li>
          <li>If the folder's new name differs from the segmentation's name, MARVIN offers to give the
            segmentation, its labels file and colour table the folder's name.</li>
        """,
        [("ex4_missing.jpg", "The Segmentation section after the project folder was renamed in Explorer.")],
        """<p>To move a project to another disk: close the segmentation, move the folder in Explorer, open the scan,
          <b>Continue it</b>, then <b>Find project folder…</b>.</p>""",
    ),
    (
        "ex-restore",
        "5. Find and restore a version",
        "You want an earlier state back, or the file of a checkpoint.",
        """
          <li>Open <b>Versions</b>: 🕘 in the Segmentation section, or the save-state chip in the top bar.</li>
          <li>The <b>Versions</b> table lists every version: time, kind (auto, manual, …), name, and under the name
            the full path of its file. ⧉ copies that path.</li>
          <li><b>Restore</b> puts that version's labels back. A restore is itself an edit: Ctrl/⌘+Z undoes it, so
            nothing is lost.</li>
          <li>To go back to a single edit, use the <b>Edit journal</b> below: <b>Restore to here</b>.</li>
          <li>Each version file (<code>versions/v0008_….labels.nii.gz</code>) is an ordinary labels file that other
            programs open as it is.</li>
        """,
        [("ex5_versions.jpg", "Versions of a segmentation of ref.nii.gz (synthetic): each version with the full path of its file.")],
        "",
    ),
    (
        "ex-register",
        "6. Register two scans with landmarks and automatic history",
        "You want to align a moving scan onto a target scan, keep every step saved on disk, and export an unambiguous .xfm or resampled scan.",
        """
          <li><b>Open the scans with <code>marvin</code></b> (recommended: <code>marvin target.mnc moving.nii.gz</code>)
            so automatic disk checkpoints start immediately with zero pop-ups. In standalone Chrome or Edge, click
            <b>Folder…</b> inside the Registration card to pick a writable folder once.</li>
          <li><b>Switch to Register</b> in the top bar. Each scan opens in its own column (drag any column's <code>⠿</code>
            grip — including independent <b>LABELS</b> columns — to reorder), with the <b>Merged</b> view on the right.
            Use <b>Mix…</b> in the Merged header to choose which volumes participate, adjust percentages, toggle through
            all enabled views, or switch to multi-volume <b>Checkerboard</b>.</li>
          <li><b>Check the Registration card</b> in the right Inspector (<b>Align</b> tab): each <b>Moving → Target</b> pair
            gets its own collapsible card showing its unambiguous history folder
            (for example <code>rB_nii_gz_to_rA_nii_gz_marvin_reg/</code>), landmark count, applied transform, and
            one-click <b>Copy</b> path button. When working with 3 or more scans, click <b>+ New pair…</b> to create
            a second card with its own isolated landmarks (and optional <b>Copy points from…</b> for shared volumes).</li>
          <li><b>Place landmarks and fit</b>: select tool <b>K</b> (Landmarks), click matching anatomical points in Target
            and Moving, choose the transform type (rigid 6, similarity 7, 9, 10, affine 12, or thin-plate spline), and
            press <b>Apply</b>. Every landmark edit, manual nudge, and fit automatically writes a verified checkpoint
            (<code>registration.json</code>, append-only <code>steps.jsonl</code>, <code>latest.xfm</code>, and
            <code>landmarks.tag</code>) to disk — or pops a visible, non-overlapping yellow warning banner above the
            views if disk writing is unavailable.</li>
          <li><b>Export</b>: click <b>Save .xfm/.tag…</b> or <b>Save moved volume…</b> for extension-preserving names
            (<code>rB_nii_gz_to_rA_nii_gz_rigid.xfm</code>, <code>rB_nii_gz_to_rA_nii_gz_resampled.nii.gz</code>), or open
            <b>View ▸ Save picture (PNG)…</b> for a theme-independent high-DPI figure with colourbars, bottom paths, and
            Merged mix details.</li>
        """,
        [("ex6_register.jpg", "Register mode on rA.nii.gz and rB.nii.gz (synthetic): 6 landmarks, fitted rigid transform, collapsible Registration card with automatic history, and Merged blend.")],
        """<p><b>Resuming later:</b> reopening the same scans through <code>marvin</code> automatically discovers the
          matching <code>*_marvin_reg</code> folder and offers a one-click <b>Continue</b> button in the Registration
          card to restore both the transform and landmarks.</p>""",
    ),
]


MISSING = []  # screenshots not found (build.py reports them as problems)


def _img(fn):
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "examples", fn)
    if not os.path.exists(p):
        MISSING.append(fn)
        return ""
    with open(p, "rb") as f:
        return "data:image/jpeg;base64," + base64.b64encode(f.read()).decode("ascii")


def examples_panel():
    blocks = []
    for n, (eid, title, when, steps, imgs, note) in enumerate(EXAMPLES):
        figs = "".join(
            f'<figure><img src="{_img(fn)}" alt="{html.escape(cap)}"><figcaption>{html.escape(cap)}</figcaption></figure>'
            for fn, cap in imgs
        )
        blocks.append(
            f"""
        <details id="{eid}"{" open" if n == 0 else ""}>
          <summary>{html.escape(title)}<span class="dp-ex-when">{html.escape(when)}</span></summary>
          <div class="dp-ex-body">
            <ol>{steps}</ol>
            {note}
            {figs}
          </div>
        </details>"""
        )
    return f"""
    <!-- ===================================================================== -->
    <!-- v4.4: EXAMPLES TAB (worked examples, screenshots of synthetic data)   -->
    <!-- ===================================================================== -->
    <section id="examplesPanel" role="tabpanel" aria-labelledby="examplesTab" tabindex="0">
      <article class="guide dp-examples">
        <h1>Examples</h1>
        <p>Step-by-step examples of the common tasks. Click an example to open or close it. The
          Instructions tab explains every part in full. The screenshots show synthetic test volumes.</p>
        <!-- v5.0d (stage D, WP6, step 11): the names of the places in style D (the Mouse layout) -->
        <p>In the Mouse layout the sections of the left bar are <b>cards</b>: each opens from its chip or button
          (a file's chip in the top bar opens its Colour card; Show at the bottom of the tool rail lists them all)
          and its pin keeps it open at the right. The steps below name the section; the card has the same name.
          Help ▸ <b>What is what</b> shows where each group is. The screenshots of the dialogs are from
          version 4.5, before the Mouse layout; the dialogs and their buttons have kept their names.</p>
        {"".join(blocks)}
      </article>
    </section>"""
