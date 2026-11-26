// MARVIN 1.1 tests:
//   #v11            part 1  the name rule (whole label words, "roi" no longer one)
//                   part 2  the content rule on every file of testdata/v11/ (numbers against
//                           v11_expected.json, made by mkdata11.py with the reference function), and the
//                           role decided for each file (full and 8-bit mode)
//                   part 3  the safety net: a batch with only a label map opens it as the scan, with a note
//                   part 4  per-file options: colour map, opacity, a colour table that beats the batch's table
//                   part 5  Save view / Open view: round trip (crosshair, zoom, framing in world mm, layout)
//                   part 6  Save picture: size, and crosshair, labels, orientation letters and colour bar each
//                           in the pixels (on and off); the View menu and the view menu items
//   #v11=launcher   on test.html?launcher=dp-test-launcher-key-v11 (serve.py's second test launcher): roles
//                   from the flags and from the contents, --opacity / --lut / --colormap, --view, and the
//                   picture sent once to POST /api/png (written to testout/v11_launcher_picture.png)
// Run at two window sizes (run_all_offline.sh lines v11 and v11_small): the view checks are in world mm, so
// they must hold at any size.
// Synthetic test data only (mkdata11.py: blobs and noise, no scan of a person); pixel checks compare
// numbers, no picture is looked at.
(function () {
  const T = window.V4TESTS;
  const H = () => window.__T;
  const out = (s) => H().out(s);
  const expect = (c, w) => H().expect(c, w);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = (f, ms) => H().waitFor(f, ms);
  const toastText = () => document.getElementById("toastBanner").textContent;
  // a v11 test file (testdata/v11/<name>) as a File, as a file picker gives it
  async function v11File(name) {
    const r = await fetch(`/testdata/v11/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!r.ok) throw new Error(`fetch ${name}: ${r.status}`);
    return new File([await r.blob()], name);
  }
  // the toasts shown while fn runs (showToast is replaced for that time)
  async function withToasts(fn) {
    const real = window.showToast;
    const seen = [];
    window.showToast = (m) => {
      seen.push(String(m));
      return real(m);
    };
    try {
      await fn();
    } finally {
      window.showToast = real;
    }
    return seen;
  }
  // number of pixels whose RGB differs by more than `tolerance` between two canvases of the same size,
  // inside the rectangle r = { x, y, w, h } in device pixels (default: everything)
  function pixelDifference(a, b, r = null, tolerance = 8) {
    if (a.width !== b.width || a.height !== b.height) return -1;
    const box = r || { x: 0, y: 0, w: a.width, h: a.height };
    const da = a.getContext("2d").getImageData(box.x, box.y, box.w, box.h).data;
    const db = b.getContext("2d").getImageData(box.x, box.y, box.w, box.h).data;
    let n = 0;
    for (let p = 0; p < da.length; p += 4) {
      if (Math.abs(da[p] - db[p]) > tolerance || Math.abs(da[p + 1] - db[p + 1]) > tolerance || Math.abs(da[p + 2] - db[p + 2]) > tolerance) n++;
    }
    return n;
  }
  // number of different colours (RGB) in a rectangle of a canvas (device pixels), counted up to `cap`
  function colourCount(canvas, r, cap = 64) {
    const d = canvas.getContext("2d").getImageData(r.x, r.y, r.w, r.h).data;
    const seen = new Set();
    for (let p = 0; p < d.length && seen.size < cap; p += 4) seen.add((d[p] << 16) | (d[p + 1] << 8) | d[p + 2]);
    return seen.size;
  }
  // the device-pixel rectangle of an element inside the picture of composePicture (same scale and origin)
  function rectInPicture(element, picture) {
    const { root } = pictureSources();
    const rr = root.getBoundingClientRect();
    const er = element.getBoundingClientRect();
    const scale = picture.width / rr.width;
    return { x: Math.round((er.left - rr.left) * scale), y: Math.round((er.top - rr.top) * scale), w: Math.round(er.width * scale), h: Math.round(er.height * scale) };
  }
  // the world point at the middle of Display view `axis`, in mm (the definition of centre_mm)
  function worldAtCentre(axis) {
    const v = views[axis];
    return m4Apply(anchorToWorld(), viewPointToGridVoxel(v, v.cssW / 2, v.cssH / 2));
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const fmt3 = (p) => p.map((x) => x.toFixed(2)).join(", ");

  // ---------------------------------------------------------------------------------------------
  // Part 1. The name rule
  // ---------------------------------------------------------------------------------------------
  function nameRulePart() {
    const cases = {
      "aseg.mgz": "labels",
      "aparc+aseg.mgz": "labels",
      "aparc.a2009s+aseg.mgz": "labels",
      "case-01_dseg.nii.gz": "labels",
      "mov_labels.nii.gz": "labels",
      "brain_mask.mnc": "labels",
      "lesion-seg.nii": "labels",
      "atlas_v3.mnc": "labels",
      "T1.mgz": "volume",
      "brainmask.mgz": "volume", // one word, not "mask"
      "wmparc.mgz": "volume", // not a label word by name (the contents decide for launcher files)
      "sample_crop_roi.mnc": "volume", // "roi" is no label word any more
      "ROI_crop.nii.gz": "volume",
      "segment_test.nii.gz": "volume", // "segment" is not "seg"
      "labelled_T2.mnc": "volume",
    };
    const got = Object.keys(cases).map((n) => [n, guessRole(n)]);
    const wrong = got.filter(([n, g]) => g !== cases[n]);
    expect(!wrong.length, `[new in 1.1] name rule, whole words only: ${got.map(([n, g]) => `${n} → ${g}`).join(", ")}${wrong.length ? ` · WRONG: ${wrong.map(([n]) => n).join(", ")}` : ""}`);
    expect(nameWords("case-01_aparc+aseg.nii.gz").join(",") === "case,01,aparc,aseg,nii,gz", `[new in 1.1] words of a name: ${nameWords("case-01_aparc+aseg.nii.gz").join(",")}`);
  }

  // ---------------------------------------------------------------------------------------------
  // Part 2. The content rule, file by file, against the reference numbers
  // ---------------------------------------------------------------------------------------------
  const EXPECTED_ROLE = {
    "parcels.nii.gz": "labels",
    "parcels_LAS.nii.gz": "labels",
    "parcels_scaled.nii.gz": "labels",
    "anat_u8.nii.gz": "volume",
    "anat_u8_PSR.nii.gz": "volume",
    "seg_float.nii.gz": "labels",
    "mask_noise.nii.gz": "volume",
    "parcels.mnc": "labels",
    "anat_u8.mnc": "volume",
  };
  async function contentRulePart() {
    const r = await fetch("/testdata/v11/v11_expected.json", { cache: "no-store" });
    expect(r.ok, `testdata/v11/v11_expected.json is there (run mkdata11.py) (status ${r.status})`);
    if (!r.ok) return;
    const expected = await r.json();
    for (const name of Object.keys(EXPECTED_ROLE)) {
      const ref = expected[name];
      if (!ref) {
        out(`SKIP ${name}: not in v11_expected.json (no nii2mnc when the data were made?)`);
        continue;
      }
      const file = await v11File(name);
      const got = await readValuesForRole(file, false);
      const stats = labelContentStats(got.values, got.dims, got.placement);
      const wholeOk = stats.whole === ref.whole;
      // the page stops counting values when a value is not whole; then only `whole` is compared
      const distinctOk = !ref.whole || (ref.distinct > LABEL_RULE_MAX_VALUES ? stats.distinctCapped : stats.distinct === ref.distinct);
      const mostOk = !ref.whole || ref.distinct > LABEL_RULE_MAX_VALUES || stats.mostFrequent === ref.most_frequent;
      const fractionOk = !ref.whole || ref.distinct > LABEL_RULE_MAX_VALUES || Math.abs(stats.equalNeighbourFraction - ref.reference_mean) < 1e-9;
      expect(
        wholeOk && distinctOk && mostOk && fractionOk,
        `[new in 1.1] ${name} (${ref.dtype}): whole ${stats.whole}/${ref.whole}, values ${stats.distinctCapped ? ">" + LABEL_RULE_MAX_VALUES : stats.distinct}/${ref.distinct}, most frequent ${stats.mostFrequent}/${ref.most_frequent}, equal neighbours ${stats.equalNeighbourFraction === null ? "–" : stats.equalNeighbourFraction.toFixed(9)}/${ref.reference_mean.toFixed(9)} (page/reference)`,
      );
      const decided = await decideAutoImageRole(file, "full");
      expect(decided.role === EXPECTED_ROLE[name], `[new in 1.1] ${name} opens as ${decided.role} (expected ${EXPECTED_ROLE[name]}; ${decided.reason})`);
    }
    // 8-bit compact mode: the name only (no voxel statistics)
    const compact = await decideAutoImageRole(await v11File("parcels.nii.gz"), "compact");
    expect(compact.role === "volume", `[new in 1.1] in 8-bit mode the name alone decides: parcels.nii.gz → ${compact.role} (${compact.reason})`);
    const compactSeg = await decideAutoImageRole(await v11File("seg_float.nii.gz"), "compact");
    expect(compactSeg.role === "labels", `[new in 1.1] in 8-bit mode seg_float.nii.gz → ${compactSeg.role} (${compactSeg.reason})`);
    // the threshold is in one place
    expect(LABEL_RULE_MIN_EQUAL_NEIGHBOURS === 0.6 && LABEL_RULE_MAX_VALUES === 1000, `[new in 1.1] rule constants: equal neighbours ≥ ${LABEL_RULE_MIN_EQUAL_NEIGHBOURS}, at most ${LABEL_RULE_MAX_VALUES} values`);
  }

  // ---------------------------------------------------------------------------------------------
  // Part 3. Safety net: a batch with label maps only
  // ---------------------------------------------------------------------------------------------
  async function safetyNetPart() {
    // back to the demo phantom: no scan is open
    if (!isDemo) {
      releaseWorkspaceMemory();
      restoreDemoAfterFailedLoad();
    }
    expect(isDemo, `the demo phantom is shown before the test (isDemo ${isDemo})`);
    const file = await v11File("parcels.nii.gz");
    const toasts = await withToasts(() => openFiles([{ file, role: "labels", mode: "full" }], { replace: true }));
    const opened = anchorLayer && !isDemo && anchorLayer.name === "parcels.nii.gz" && anchorLayer.kind === "volume";
    expect(opened, `[new in 1.1] a batch with only a label map opens it as the scan (anchor ${anchorLayer ? anchorLayer.name : "none"}, demo ${isDemo})`);
    expect(toasts.some((t) => /parcels\.nii\.gz opened as the scan/.test(t)), `[new in 1.1] …with a note (${toasts.slice(-1)[0] || "no message"})`);
  }

  // ---------------------------------------------------------------------------------------------
  // Part 4. Per-file options (as the launcher gives them)
  // ---------------------------------------------------------------------------------------------
  async function optionsPart() {
    const lutText = await (await fetch("/testdata/v11/parcels.lut.txt", { cache: "no-store" })).text();
    const fileRows = parseLabelTableText(lutText, "parcels.lut.txt").filter((r) => r.id > 0);
    const otherRows = parseLabelTableText("1 other_one 10 20 30 0\n2 other_two 40 50 60 0\n", "other.lut.txt");
    const otherFile = new File(["1 other_one 10 20 30 0\n2 other_two 40 50 60 0\n"], "other.lut.txt");
    expect(fileRows.length === 8 && otherRows.length === 2, `colour tables read (${fileRows.length}, ${otherRows.length} rows)`);
    const items = [
      { file: await v11File("anat_u8.nii.gz"), role: "volume", mode: "full", colormap: "hot" },
      { file: await v11File("anat_u8_PSR.nii.gz"), role: "volume", mode: "full", colormap: "viridis", opacity: 0.4 },
      { file: otherFile, role: "lut", mode: "full" },
      { file: await v11File("parcels.nii.gz"), role: "labels", mode: "full", opacity: 0.3, lutTable: { rows: fileRows, name: "parcels.lut.txt" } },
      { file: await v11File("parcels_LAS.nii.gz"), role: "labels", mode: "full" },
    ];
    await openFiles(items, { replace: true });
    const byName = (n) => layers.find((L) => L.name === n);
    const anat = byName("anat_u8.nii.gz"),
      psr = byName("anat_u8_PSR.nii.gz"),
      parcels = byName("parcels.nii.gz"),
      las = byName("parcels_LAS.nii.gz");
    expect(anat === anchorLayer && layerDisp(anat).lutName === "hot", `[new in 1.1] --colormap hot on the scan (${anat ? layerDisp(anat).lutName : "not open"})`);
    expect(psr && layerDisp(psr).lutName === "viridis" && Math.abs(psr.opacity - 0.4) < 1e-9, `[new in 1.1] --colormap viridis and --opacity 0.4 on a second volume (${psr ? `${layerDisp(psr).lutName}, ${psr.opacity}` : "not open"})`);
    expect(parcels && Math.abs(parcels.opacity - 0.3) < 1e-9 && parcels.lut && parcels.lut.map.has(8) && !parcels.lut.map.has(9), `[new in 1.1] the file's own colour table (8 parcels) beats the batch's table, opacity 0.3 (${parcels ? `${parcels.opacity}, ${parcels.lut && parcels.lut.map.size} colours` : "not open"})`);
    expect(las && las.lut && las.lut.map.has(2) && !las.lut.map.has(3) && Math.abs(las.opacity - 0.5) < 1e-9, `the label map without its own table gets the batch's table and 50 % (${las ? `${las.lut && las.lut.map.size} colours, ${las.opacity}` : "not open"})`);
    // the launcher's colour-map names: key or shown name, any case
    expect(launcherColormapKey("Viridis") === "viridis" && launcherColormapKey("hot metal") === "hot" && launcherColormapKey("fs_jet") === "jet" && launcherColormapKey("nope") === null, `[new in 1.1] --colormap names: Viridis → ${launcherColormapKey("Viridis")}, hot metal → ${launcherColormapKey("hot metal")}, fs_jet → ${launcherColormapKey("fs_jet")}, nope → ${launcherColormapKey("nope")}`);
  }

  // ---------------------------------------------------------------------------------------------
  // Part 5. Save view / Open view
  // ---------------------------------------------------------------------------------------------
  async function viewPart() {
    if (typeof regActive === "function" && regActive()) setWorkspaceMode("display");
    if (ui50.maxPanel) toggleViewMax(null);
    drawViewsNow();
    // a view to save: crosshair on parcel 8 (world 12, 14, 8), axial zoom 3 moved to one side, coronal 1.5
    const toGrid = m4Inv(anchorToWorld());
    setCursor(m4Apply(toGrid, [12, 14, 8]));
    zoomView(views[2], 3, views[2].cssW * 0.3, views[2].cssH * 0.6);
    zoomView(views[1], 1.5, views[1].cssW * 0.5, views[1].cssH * 0.5);
    panViewBy(views[1], 17, -9);
    drawViewsNow();
    const saved = collectViewState();
    expect(saved.kind === "marvin-view" && saved.version === 1 && saved.views.length === 3, `[new in 1.1] collectViewState: kind ${saved.kind}, version ${saved.version}, ${saved.views.length} views`);
    const crossBefore = state.cursor.slice();
    const centresBefore = [0, 1, 2].map(worldAtCentre);
    // the file as Save view writes it
    let downloaded = null;
    const realDownload = window.downloadBlob;
    window.downloadBlob = (blob, name) => (downloaded = { blob, name });
    saveViewFile();
    window.downloadBlob = realDownload;
    const text = downloaded ? await downloaded.blob.text() : "";
    expect(downloaded && /_view\.json$/.test(downloaded.name) && JSON.parse(text).kind === "marvin-view", `[new in 1.1] Save view writes ${downloaded ? downloaded.name : "nothing"} (${text.length} characters)`);
    // change everything: crosshair, zoom, pan, layout
    setCursor([1, 1, 1]);
    resetViewZoom();
    toggleViewMax(VIEW_IDS[0].panelId);
    drawViewsNow();
    const r = applyViewState(JSON.parse(text));
    expect(r.ok, `[new in 1.1] Open view: ${r.text}`);
    const crossAfter = state.cursor.slice();
    expect(crossAfter.join(",") === crossBefore.join(","), `[new in 1.1] crosshair back on the same voxel (${crossAfter.join(",")} / ${crossBefore.join(",")})`);
    expect(!ui50.maxPanel, `[new in 1.1] layout back to four views (large: ${ui50.maxPanel || "none"})`);
    for (let axis = 0; axis < 3; axis++) {
      const c = worldAtCentre(axis);
      const zoomOk = Math.abs(views[axis].zoom - saved.views[axis].zoom) < 1e-6;
      expect(zoomOk && dist(c, saved.views[axis].centre_mm) < 0.01 && dist(c, centresBefore[axis]) < 0.01, `[new in 1.1] ${VIEWSTATE_PLANES[axis]}: zoom ${views[axis].zoom.toFixed(3)} (saved ${saved.views[axis].zoom}), middle of the view at ${fmt3(c)} mm (saved ${fmt3(saved.views[axis].centre_mm)})`);
    }
    // a view saved with the axial view large comes back large
    toggleViewMax(VIEW_IDS[2].panelId);
    drawViewsNow();
    const large = collectViewState();
    toggleViewMax(null);
    applyViewState(large);
    expect(ui50.maxPanel === VIEW_IDS[2].panelId && large.layout.large === "axial", `[new in 1.1] a view saved with the axial view large opens it large (${ui50.maxPanel})`);
    toggleViewMax(null);
    // refusals
    const bad = applyViewState({ kind: "something", version: 1, crosshair_mm: [0, 0, 0] });
    const badVersion = applyViewState({ kind: "marvin-view", version: 2, crosshair_mm: [0, 0, 0] });
    expect(!bad.ok && !badVersion.ok && /kind/.test(bad.text) && /version 2/.test(badVersion.text), `[new in 1.1] other files are refused: "${bad.text}" · "${badVersion.text}"`);
    resetViewZoom();
    drawViewsNow();
  }

  // ---------------------------------------------------------------------------------------------
  // Part 6. Save picture
  // ---------------------------------------------------------------------------------------------
  async function picturePart() {
    if (ui50.maxPanel) toggleViewMax(null);
    // crosshair on parcel 8 again, so the axial view shows parcels under the crosshair
    setCursor(m4Apply(m4Inv(anchorToWorld()), [12, 14, 8]));
    drawViewsNow();
    const { root, canvases } = pictureSources();
    const rr = root.getBoundingClientRect();
    const base = composePicture();
    const scale = base.width / rr.width;
    const sizeOk = Math.abs(base.width - Math.round(rr.width * scale)) <= 1 && Math.abs(base.height - Math.round((rr.height + PICTURE_BAR_HEIGHT) * scale)) <= 1;
    expect(sizeOk && scale >= 1, `[new in 1.1] picture ${base.width} × ${base.height} px = the view grid ${rr.width.toFixed(0)} × ${rr.height.toFixed(0)} CSS px + colour bar ${PICTURE_BAR_HEIGHT}, at ${scale.toFixed(2)} device px per CSS px; ${canvases.length} canvases`);
    const axialRect = rectInPicture(views[2].canvas, base);
    expect(colourCount(base, axialRect) > 8, `[new in 1.1] the axial view is in the picture (${colourCount(base, axialRect)} colours there)`);
    // crosshair: off = opacity 0
    const crossOpacity = dpSettings.crossOpacity;
    dpSettings.crossOpacity = 0;
    const noCross = composePicture();
    dpSettings.crossOpacity = crossOpacity;
    const again = composePicture();
    const dCross = pixelDifference(base, noCross, axialRect);
    expect(dCross > 20 && pixelDifference(base, again) === 0, `[new in 1.1] crosshair in the picture: ${dCross} axial pixels change when it is off; the same state gives the same picture (${pixelDifference(base, again)} pixels differ)`);
    // orientation letters
    const lettersWere = state.showOrientLetters;
    state.showOrientLetters = false;
    const noLetters = composePicture();
    state.showOrientLetters = lettersWere;
    const dLetters = pixelDifference(base, noLetters, axialRect);
    expect(dLetters > 20, `[new in 1.1] orientation letters in the picture: ${dLetters} axial pixels change when they are off`);
    // label maps
    const labelLayers = layers.filter((L) => L.kind === "labels" && L.visible);
    for (const L of labelLayers) L.visible = false;
    markViewsDirty();
    const noLabels = composePicture();
    for (const L of labelLayers) L.visible = true;
    markViewsDirty();
    const dLabels = pixelDifference(base, noLabels, axialRect);
    expect(labelLayers.length > 0 && dLabels > 200, `[new in 1.1] label maps in the picture: ${dLabels} axial pixels change when the ${labelLayers.length} label maps are hidden`);
    // colour bar: a band of PICTURE_BAR_HEIGHT under the views, with many colours for viridis
    const bar = { x: 0, y: Math.round(rr.height * scale), w: base.width, h: base.height - Math.round(rr.height * scale) };
    const barColours = colourCount(base, bar, 200);
    const noBar = composePicture({ colourBar: false });
    expect(barColours > 50 && noBar.height === Math.round(rr.height * scale), `[new in 1.1] colour bar in the picture: ${barColours} colours in the band (${layerDisp(anchorLayer).lutName}); without it the picture is ${noBar.height} px high`);
    // the download
    let downloaded = null;
    const realDownload = window.downloadBlob;
    window.downloadBlob = (blob, name) => (downloaded = { blob, name });
    await savePictureFile();
    window.downloadBlob = realDownload;
    let pngOk = false;
    if (downloaded) {
      const head = new Uint8Array(await downloaded.blob.slice(0, 8).arrayBuffer());
      pngOk = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    }
    expect(downloaded && pngOk && /_picture\.png$/.test(downloaded.name), `[new in 1.1] Save picture downloads a PNG (${downloaded ? `${downloaded.name}, ${downloaded.blob.size} bytes` : "nothing"})`);
    // the 3D view's canvas is one of the sources when the fourth panel shows 3D
    if (state.fourthMode === "3d" && typeof threeRenderer !== "undefined" && threeRenderer) {
      expect(canvases.includes(threeRenderer.domElement), `[new in 1.1] the 3D view is copied into the picture (one of ${canvases.length} canvases)`);
    } else out(`SKIP 3D view: not shown (fourth panel ${state.fourthMode}, renderer ${typeof threeRenderer !== "undefined" && !!threeRenderer})`);
    // menus
    const menu = document.getElementById("viewStateMenu");
    const items = menu ? [...menu.querySelectorAll("button")].map((b) => b.textContent.trim()) : [];
    expect(document.getElementById("btnViewState") && items.join(" | ") === "Save picture (PNG)… | Save view… | Open view…", `[new in 1.1] top bar View menu: ${items.join(" | ")}`);
    const viewItems = viewMenuItems(2, null).filter(Boolean).map((x) => x.label || "").filter(Boolean);
    expect(["Save picture (PNG)…", "Save view…", "Open view…"].every((t) => viewItems.includes(t)), `[new in 1.1] the view menu has the same three items (${viewItems.slice(-3).join(" | ")})`);
  }

  // ---------------------------------------------------------------------------------------------
  // #v11=launcher
  // ---------------------------------------------------------------------------------------------
  async function launcherPart() {
    const key = new URLSearchParams(location.search).get("launcher") || "";
    expect(key === "dp-test-launcher-key-v11", `the page address carries the v11 launcher key (${location.search || "no query"})`);
    expect(launcherUI.ready && typeof launcherUI.ready.then === "function", "the page started asking the launcher at start-up");
    await Promise.race([launcherUI.ready, sleep(90000)]);
    expect(launcherUI.state === "on" && launcherUI.png === "v11_launcher_picture.png" && launcherUI.view === true && launcherUI.tables === 1, `[new in 1.1] /api/ping: state ${launcherUI.state}, png ${launcherUI.png}, view ${launcherUI.view}, tables ${launcherUI.tables}`);
    const roles = Object.fromEntries(launcherUI.roles.map((r) => [r.name, r.role]));
    const want = { "anat_u8.nii.gz": "volume", "parcels.nii.gz": "labels", "parcels.mnc": "labels", "rA.nii.gz": "volume", "seg_float.nii.gz": "labels", "mask_noise.nii.gz": "volume", "anat_u8.mnc": "volume" };
    const wrong = Object.keys(want).filter((n) => roles[n] !== want[n]);
    expect(!wrong.length, `[new in 1.1] roles: ${launcherUI.roles.map((r) => `${r.name} → ${r.role} (${r.reason})`).join("; ")}${wrong.length ? ` · WRONG: ${wrong.join(", ")}` : ""}`);
    const byName = (n) => layers.find((L) => L.name === n);
    const anat = byName("anat_u8.nii.gz");
    expect(anat === anchorLayer, `[new in 1.1] the first scan is the view grid (${anchorLayer ? anchorLayer.name : "none"})`);
    const parcels = byName("parcels.nii.gz");
    expect(parcels && parcels.kind === "labels" && Math.abs(parcels.opacity - 0.7) < 1e-9, `[new in 1.1] parcels.nii.gz: label map with --opacity 0.7 (${parcels ? `${parcels.kind}, ${parcels.opacity}` : "not open"})`);
    const mnc = byName("parcels.mnc");
    expect(mnc && mnc.kind === "labels" && mnc.lut && mnc.lut.map.has(8), `[new in 1.1] parcels.mnc (-l --lut parcels.lut.txt): ${mnc ? `${mnc.kind}, ${mnc.lut ? mnc.lut.map.size : 0} colours` : "not open"}`);
    const rA = byName("rA.nii.gz");
    expect(rA && layerDisp(rA).lutName === "viridis", `[new in 1.1] rA.nii.gz (-v --colormap Viridis): ${rA ? layerDisp(rA).lutName : "not open"}`);
    // --view: crosshair at (12, 14, 8) mm (nearest voxel), axial zoom 2
    const cross = m4Apply(anchorToWorld(), state.cursor);
    expect(dist(cross, [12, 14, 8]) < 1.31 && Math.abs(views[2].zoom - 2) < 1e-6, `[new in 1.1] --view applied: crosshair ${fmt3(cross)} mm (file: 12, 14, 8), axial zoom ${views[2].zoom}`);
    // the framing from the hand-written file (not made by collectViewState, so a mistake mirrored in Save view
    // and Open view cannot hide here): the middle of the axial view at (12, 14, 8) mm, within one voxel
    const axialMiddle = worldAtCentre(2);
    expect(dist(axialMiddle, [12, 14, 8]) < 1.31, `[new in 1.1] --view framing: middle of the axial view at ${fmt3(axialMiddle)} mm (file: 12, 14, 8)`);
    // --png: sent once, written by the launcher
    expect(/^sent: .*v11_launcher_picture\.png/.test(launcherUI.picture), `[new in 1.1] picture: ${launcherUI.picture}`);
    const r = await fetch("/testout/v11_launcher_picture.png", { cache: "no-store" });
    let w = 0,
      h = 0;
    if (r.ok) {
      const bitmap = await createImageBitmap(await r.blob());
      w = bitmap.width;
      h = bitmap.height;
    }
    expect(r.ok && w > 200 && h > 200, `[new in 1.1] testout/v11_launcher_picture.png was written: ${w} × ${h} px (status ${r.status})`);
    // a second POST is refused (409): the launcher writes one picture
    const second = await fetch(launcherAddress("/api/png"), { method: "POST", headers: { "Content-Type": "image/png" }, body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) });
    expect(second.status === 409, `[new in 1.1] a second picture is refused (${second.status})`);
    expect(launcherUI.keepAlive === null, `[new in 1.1] the keep-alive pings stopped after the picture`);
  }

  T.v11 = async (variant) => {
    window.confirm = () => true;
    if (variant === "launcher") return launcherPart();
    nameRulePart();
    await contentRulePart();
    await safetyNetPart();
    await optionsPart();
    await viewPart();
    await picturePart();
  };
})();
